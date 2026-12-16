import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { HANDOFF_FRESH_WINDOW_MS } from '../src/types.ts'
import { SceneMemoryError, SceneMemoryStore, identityFingerprint, isDomainId } from '../src/store.ts'
import { emptyHandoff } from '../src/handoff.ts'
import type { Handoff, Identity } from '../src/types.ts'

let home: string
let previousHome: string | undefined

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-scene-memory-'))
  previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
})

afterEach(async () => {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(home, { recursive: true, force: true })
})

function store(): SceneMemoryStore {
  return new SceneMemoryStore(new Context())
}

function identity(): Omit<Identity, 'fingerprint'> {
  return { id: 'cmd', title: '命令场景', duties: ['跑命令', '看日志', '查状态'], boundaries: '只管命令', sessionId: 'session-cmd' }
}

function handoffWith(text: string): Handoff {
  return { ...emptyHandoff(), lastHandover: '2026-12-16', next: [{ text }] }
}

describe('isDomainId', () => {
  it('rejects path traversal and empty ids', () => {
    expect(isDomainId('cmd')).toBe(true)
    expect(isDomainId('my_domain-1')).toBe(true)
    expect(isDomainId('')).toBe(false)
    expect(isDomainId('..')).toBe(false)
    expect(isDomainId('a/b')).toBe(false)
  })
})

describe('identityFingerprint', () => {
  it('is stable over canonical fields and changes with content', () => {
    const first = identityFingerprint(identity())
    expect(identityFingerprint(identity())).toBe(first)
    expect(identityFingerprint({ ...identity(), title: '别的场景' })).not.toBe(first)
  })
})

describe('SceneMemoryStore.initialize', () => {
  it('creates the skeleton once and never overwrites an existing handoff', async () => {
    const service = store()
    const first = await service.initialize('cmd')
    expect(first.created).toBe(true)
    const handoffPath = join(first.root, 'handoff.json')
    await writeFile(handoffPath, JSON.stringify(handoffWith('保留我')), 'utf8')

    const second = await service.initialize('cmd')
    expect(second.created).toBe(false)
    expect(JSON.parse(await readFile(handoffPath, 'utf8'))).toEqual(handoffWith('保留我'))
  })

  it('rejects an invalid domain id', async () => {
    await expect(store().initialize('../escape')).rejects.toBeInstanceOf(SceneMemoryError)
  })
})

describe('SceneMemoryStore.writeHandoff', () => {
  it('archives the previous version before replacing the current one', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    await service.writeHandoff('cmd', handoffWith('第一版'))
    const second = await service.writeHandoff('cmd', handoffWith('第二版'))

    expect(second.snapshot).toBeDefined()
    const snapshotName = second.snapshot!.split(/[\\/]/).pop()!
    const archived = JSON.parse(await readFile(join(root, 'archive', snapshotName), 'utf8')) as Handoff
    expect(archived.next[0]?.text).toBe('第一版')
    expect((await service.readHandoff('cmd')).next[0]?.text).toBe('第二版')
    expect((await service.readHandoff('cmd')).updatedAt).toBeDefined()
  })

  it('does not archive when there is no previous handoff', async () => {
    const service = store()
    await service.initialize('cmd')
    const result = await service.writeHandoff('cmd', handoffWith('首版'))
    expect(result.snapshot).toBeUndefined()
  })

  it('keeps an existing snapshot untouched across repeated writes', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    await service.writeHandoff('cmd', handoffWith('甲'))
    const second = await service.writeHandoff('cmd', handoffWith('乙'))
    const snapshotName = second.snapshot!.split(/[\\/]/).pop()!
    const before = await readFile(join(root, 'archive', snapshotName), 'utf8')
    await service.writeHandoff('cmd', handoffWith('丙'))
    const after = await readFile(join(root, 'archive', snapshotName), 'utf8')
    expect(after).toBe(before)
    const snapshots = await readdir(join(root, 'archive'))
    expect(snapshots.length).toBe(2)
  })

  it('rejects a handoff over the byte budget', async () => {
    const service = store()
    await service.initialize('cmd')
    const big = { ...emptyHandoff(), next: Array.from({ length: 200 }, (_, i) => ({ text: `步骤${i}`.repeat(6) })) }
    await expect(service.writeHandoff('cmd', big)).rejects.toMatchObject({ code: 'HANDOFF_INVALID' })
  })
})

describe('SceneMemoryStore.appendDecision', () => {
  it('appends without removing earlier decisions', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    await service.appendDecision('cmd', '第一条决策')
    await service.appendDecision('cmd', '第二条决策')
    const content = await readFile(join(root, 'decisions.md'), 'utf8')
    expect(content).toContain('第一条决策')
    expect(content).toContain('第二条决策')
    expect(content.indexOf('第一条决策')).toBeLessThan(content.indexOf('第二条决策'))
  })

  it('rejects a payload over the write-back budget', async () => {
    const service = store()
    await service.initialize('cmd')
    await expect(service.appendDecision('cmd', 'x'.repeat(3000))).rejects.toMatchObject({ code: 'WRITEBACK_INVALID' })
  })
})

describe('SceneMemoryStore.claimBySession', () => {
  it('claims the domain whose identity card carries the session id and refreshes the summary', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())
    await service.writeHandoff('cmd', handoffWith('写测试到一半'))

    const claimed = await service.claimBySession('session-cmd')
    expect(claimed).not.toBeUndefined()
    expect(claimed?.domain).toBe('cmd')
    expect(claimed?.claimed).toBe(true)
    expect(claimed?.identity?.title).toBe('命令场景')
    expect(claimed?.handoff.next[0]?.text).toBe('写测试到一半')
    expect(service.currentSummary()?.domain).toBe('cmd')
  })

  it('returns the bound domain idempotently on a second claim', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())

    const first = await service.claimBySession('session-cmd')
    expect(first?.claimed).toBe(true)
    const second = await service.claimBySession('other-session')
    expect(second?.domain).toBe('cmd')
    expect(second?.claimed).toBe(false)
  })

  it('returns undefined when nothing is bound and no card matches', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())

    expect(await service.claimBySession('session-nobody')).toBeUndefined()
  })
})

describe('SceneMemoryStore.stamp and check', () => {
  it('stamps a valid identity and check passes', async () => {
    const service = store()
    await service.initialize('cmd')
    const stamped = await service.stamp('cmd', identity())
    expect(stamped.fingerprint).toBe(identityFingerprint(identity()))
    const reports = await service.check('cmd')
    expect(reports[0]?.ok).toBe(true)
    expect(reports[0]?.findings.every(f => f.severity === 'warn')).toBe(true)
  })

  it('detects a stale fingerprint', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    const stamped = await service.stamp('cmd', identity())
    await writeFile(join(root, 'identity.json'), JSON.stringify({ ...stamped, title: '被手工改过' }), 'utf8')
    const reports = await service.check('cmd')
    expect(reports[0]?.findings.some(f => f.code === 'IDENTITY_STALE')).toBe(true)
  })

  it('reports missing files', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    await rm(join(root, 'index.md'))
    const reports = await service.check('cmd')
    expect(reports[0]?.findings.some(f => f.code === 'FILE_MISSING' && f.path === 'index.md')).toBe(true)
  })

  it('warns on an identity without a bound session', async () => {
    const service = store()
    await service.initialize('cmd')
    const unbound = { ...identity() }
    delete unbound.sessionId
    await service.stamp('cmd', unbound)
    const reports = await service.check('cmd')
    expect(reports[0]?.findings.some(f => f.code === 'IDENTITY_NO_SESSION' && f.severity === 'warn')).toBe(true)
    expect(reports[0]?.ok).toBe(true)
  })

  it('flags a changed navigation card as stale until re-stamped', async () => {
    const service = store()
    await service.initialize('cmd')
    const card = join(home, '定位卡.md')
    await writeFile(card, '# 定位卡 v1', 'utf8')
    await service.stamp('cmd', { ...identity(), cardPath: card })
    const clean = await service.check('cmd')
    expect(clean[0]?.findings.some(f => f.code === 'CARD_STALE')).toBe(false)
    await writeFile(card, '# 定位卡 v2 改过了', 'utf8')
    const stale = await service.check('cmd')
    expect(stale[0]?.findings.some(f => f.code === 'CARD_STALE' && f.severity === 'problem')).toBe(true)
    await service.stamp('cmd', { ...identity(), cardPath: card })
    const restamped = await service.check('cmd')
    expect(restamped[0]?.findings.some(f => f.code === 'CARD_STALE')).toBe(false)
  })

  it('warns on an empty handoff skeleton and on oversized project memory', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    await service.stamp('cmd', identity())
    const reports = await service.check('cmd')
    expect(reports[0]?.findings.some(f => f.code === 'HANDOFF_EMPTY_SKELETON' && f.severity === 'warn')).toBe(true)
    await writeFile(join(root, 'projects', '大项目.md'), 'x'.repeat(9 * 1024), 'utf8')
    const after = await service.check('cmd')
    expect(after[0]?.findings.some(f => f.code === 'PROJECT_MEMORY_OVER_BUDGET' && f.severity === 'warn')).toBe(true)
  })

  it('warns when the project table is empty but project notes exist', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    await service.stamp('cmd', identity())
    await service.writeHandoff('cmd', handoffWith('交接已写'))
    await writeFile(join(root, 'projects', '甲.md'), '# 甲', 'utf8')
    const reports = await service.check('cmd')
    expect(reports[0]?.findings.some(f => f.code === 'HANDOFF_PROJECTS_STALE' && f.severity === 'warn')).toBe(true)
  })
})

describe('SceneMemoryStore domain binding and summary', () => {
  it('binds one domain and summarizes its handoff', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.writeHandoff('cmd', handoffWith('把交接补完'))
    await service.useDomain('cmd')

    expect(await service.currentDomain()).toBe('cmd')
    const summary = await service.summary()
    expect(summary?.domain).toBe('cmd')
    expect(summary?.next).toEqual(['把交接补完'])
  })

  it('returns no summary before a domain is bound', async () => {
    expect(await store().summary()).toBeUndefined()
  })

  it('lists all domains', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.initialize('b站')
    expect(await service.domains()).toEqual(['b站', 'cmd'])
  })
})

describe('SceneMemoryStore scene sovereignty', () => {
  it('rejects writes to a foreign domain once one is bound', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.initialize('b站')
    await service.useDomain('cmd')
    await expect(service.writeHandoff('b站', handoffWith('代写'))).rejects.toMatchObject({ code: 'DOMAIN_FOREIGN' })
    await expect(service.appendDecision('b站', '代写决策')).rejects.toMatchObject({ code: 'DOMAIN_FOREIGN' })
    await expect(service.stamp('b站', identity())).rejects.toMatchObject({ code: 'DOMAIN_FOREIGN' })
    await expect(service.readHandoff('b站')).resolves.toBeDefined()
    await expect(service.writeHandoff('cmd', handoffWith('自己的'))).resolves.toBeDefined()
  })

  it('allows writes anywhere before a domain is bound', async () => {
    const service = store()
    await service.initialize('cmd')
    await expect(service.writeHandoff('cmd', handoffWith('还没绑定'))).resolves.toBeDefined()
  })
})

describe('SceneMemoryStore shared layer', () => {
  it('keeps the notice board latest-first and never rewrites old entries', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.useDomain('cmd')
    await service.postNotice('cmd', '第一条')
    await service.postNotice('cmd', '第二条')
    const board = await service.readNotices()
    expect(board).toContain('第一条')
    expect(board).toContain('第二条')
    expect(board!.indexOf('第二条')).toBeLessThan(board!.indexOf('第一条'))
  })

  it('rejects an oversized notice', async () => {
    const service = store()
    await expect(service.postNotice('cmd', 'x'.repeat(3000))).rejects.toMatchObject({ code: 'WRITEBACK_INVALID' })
  })

  it('aggregates the identity index from the per-domain cards', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())
    const rows = await service.identityMap()
    expect(rows).toEqual([
      { domain: 'cmd', title: '命令场景', sessionId: 'session-cmd', cardPath: undefined, duties: 3 },
    ])
  })

  it('registers every handoff snapshot in the file index', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.writeHandoff('cmd', handoffWith('甲'))
    await service.writeHandoff('cmd', handoffWith('乙'))
    const index = await readFile(join(service.domainRoot('cmd'), 'index.md'), 'utf8')
    const rows = index.split('\n').filter(line => line.startsWith('- '))
    expect(rows.length).toBe(1)
    expect(rows[0]).toContain('（archived）')
  })

  it('checks exception domains declared in the shared list', async () => {
    const service = store()
    const outside = join(home, 'outside')
    await mkdir(outside, { recursive: true })
    await writeFile(join(outside, '锚点.md'), '# 锚点\n\n## §〇 当前交接\n\n- 下一步：接线\n', 'utf8')
    await mkdir(join(home, 'data', 'memory', '_shared'), { recursive: true })
    await writeFile(join(home, 'data', 'memory', '_shared', '例外.json'), JSON.stringify({
      scenes: { oa: { id: 'oa', roots: [{ path: join(outside, '锚点.md'), label: '锚点', kind: 'file' }] } },
    }), 'utf8')
    const reports = await service.check('oa')
    expect(reports[0]?.domain).toBe('oa')
    expect(reports[0]?.ok).toBe(true)
    const missing = await service.check('不存在')
    expect(missing[0]?.findings.some(f => f.code === 'DOMAIN_MISSING' && f.severity === 'problem')).toBe(true)
  })
})

describe('SceneMemoryStore handoff freshness', () => {
  it('reports the age of the current handoff', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.writeHandoff('cmd', handoffWith('刚写的'))
    const age = await service.handoffAge('cmd')
    expect(age).toBeLessThan(HANDOFF_FRESH_WINDOW_MS)
    const bound = await service.useDomain('cmd')
    expect(bound.stale).toBe(false)
    expect(bound.handoffAgeMs).toBeLessThan(HANDOFF_FRESH_WINDOW_MS)
  })
})
