import { mkdtemp, mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { HANDOFF_FRESH_WINDOW_MS, NOTICE_BOARD_MAX_BYTES } from '../src/types.ts'
import { SceneMemoryError, SceneMemoryStore, identityFingerprint, isDomainId } from '../src/store.ts'
import { byteLength, emptyHandoff, renderSummaryText } from '../src/handoff.ts'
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

  it('returns the bound domain idempotently on a second claim by the same session', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())

    const first = await service.claimBySession('session-cmd')
    expect(first?.claimed).toBe(true)
    const second = await service.claimBySession('session-cmd')
    expect(second?.domain).toBe('cmd')
    expect(second?.claimed).toBe(false)
    expect(await service.claimBySession('other-session')).toBeUndefined()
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

  it('normalizes a multi-line notice into one entry line', async () => {
    const service = store()
    await service.postNotice('cmd', '第一行\n\n第二行')
    const board = (await service.readNotices()) ?? ''
    expect(board).toContain('第一行 第二行')
    expect(board.split('\n').filter(line => line.startsWith('- '))).toHaveLength(1)
  })

  it('rotates the oldest notices into the archive when the board exceeds its red line', async () => {
    const service = store()
    await service.postNotice('cmd', 'z'.repeat(1500))
    const accepted: string[] = []
    for (let index = 0; index < 12; index += 1) {
      const text = `第${index}条-${'y'.repeat(1500)}`
      accepted.push(text)
      await service.postNotice('cmd', text)
    }
    const board = (await service.readNotices()) ?? ''
    expect(byteLength(board)).toBeLessThanOrEqual(NOTICE_BOARD_MAX_BYTES)
    expect(board).toContain('_shared/archive')
    const archiveDir = join(home, 'data', 'memory', '_shared', 'archive')
    const files = await readdir(archiveDir)
    expect(files.length).toBeGreaterThan(0)
    const archived = (await Promise.all(files.map(file => readFile(join(archiveDir, file), 'utf8')))).join('\n')
    const combined = `${board}\n${archived}`
    expect(combined).toContain('z'.repeat(1500))
    for (const text of accepted) expect(combined).toContain(text)
    const audit = await readFile(join(home, 'data', 'memory', '_audit', '写入日志.jsonl'), 'utf8')
    expect(audit).toContain('notice-archive')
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

describe('SceneMemoryStore 会话级绑定表', () => {
  const tablePath = (): string => join(home, 'data', 'memory', '_shared', 'session-bindings.json')

  it('bindSession 写表、bindingFor 读回，unbindSession 只删本会话行', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.initialize('b站')
    await service.bindSession('s1', 'cmd')
    await service.bindSession('s2', 'b站')

    expect(await service.bindingFor('s1')).toBe('cmd')
    expect(await service.bindingFor('s2')).toBe('b站')
    const table = JSON.parse(await readFile(tablePath(), 'utf8')) as {
      bindings: Record<string, { domain: string; fingerprint: string }>
    }
    expect(Object.keys(table.bindings).sort()).toEqual(['s1', 's2'])
    expect(table.bindings.s1?.domain).toBe('cmd')
    expect(table.bindings.s1?.fingerprint.length).toBe(12)

    await service.unbindSession('s1')
    expect(await service.bindingFor('s1')).toBeUndefined()
    expect(await service.bindingFor('s2')).toBe('b站')
    const after = JSON.parse(await readFile(tablePath(), 'utf8')) as { bindings: Record<string, unknown> }
    expect(Object.keys(after.bindings)).toEqual(['s2'])
  })

  it('并发绑定不同域不丢行', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.initialize('b站')
    await service.initialize('oa')
    await Promise.all([
      service.bindSession('s1', 'cmd'),
      service.bindSession('s2', 'b站'),
      service.bindSession('s3', 'oa'),
    ])
    expect(await service.bindingFor('s1')).toBe('cmd')
    expect(await service.bindingFor('s2')).toBe('b站')
    expect(await service.bindingFor('s3')).toBe('oa')
  })

  it('表缺失时从 current-domain 迁移，标记文件原样保留', async () => {
    const service = store()
    await service.initialize('cmd')
    const marker = join(home, 'state', 'scene-memory', 'current-domain')
    await mkdir(join(home, 'state', 'scene-memory'), { recursive: true })
    await writeFile(marker, 'cmd\n', 'utf8')
    const before = await readFile(marker, 'utf8')

    expect(await service.bindingFor('session-x')).toBe('cmd')
    const table = JSON.parse(await readFile(tablePath(), 'utf8')) as {
      bindings: Record<string, { domain: string }>
    }
    expect(table.bindings['session-x']?.domain).toBe('cmd')
    expect(await readFile(marker, 'utf8')).toBe(before)
  })

  it('抢占同域旧会话：替换绑定行、旧会话一次性提示、身份卡回写并留审计', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())
    await service.writeHandoff('cmd', handoffWith('接着干'))
    await service.bindSession('old-session', 'cmd')
    const before = await service.readIdentity('cmd')

    const result = await service.bindSession('new-session', 'cmd')
    expect(result.takeover).toBe(true)
    expect(result.previousSessionId).toBe('old-session')
    expect(await service.bindingFor('old-session')).toBeUndefined()
    expect(await service.bindingFor('new-session')).toBe('cmd')

    const first = service.summaryFor('old-session')
    expect(first?.notice).toContain('接管')
    expect(service.summaryFor('old-session')).toBeUndefined()

    const after = await service.readIdentity('cmd')
    expect(after?.sessionId).toBe('new-session')
    expect(after?.fingerprint).not.toBe(before?.fingerprint)
    const audit = await readFile(join(home, 'data', 'memory', '_audit', '写入日志.jsonl'), 'utf8')
    expect(audit).toContain('claim-takeover')
  })

  it('身份卡匹配而绑定表落在别的会话手里时，claimBySession 接管', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())
    await service.bindSession('holder', 'cmd')
    await service.stamp('cmd', identity())

    const claimed = await service.claimBySession('session-cmd')
    expect(claimed?.claimed).toBe(true)
    expect(claimed?.takeover).toBe(true)
    expect(claimed?.previousSessionId).toBe('holder')
    expect(claimed?.fingerprint?.length).toBe(12)
    expect(claimed?.boundSession).toBe('session-cmd')
  })

  it('两个会话各自读到自己的摘要投影与指纹', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.initialize('b站')
    await service.writeHandoff('cmd', handoffWith('写命令测试'))
    await service.writeHandoff('b站', handoffWith('看视频'))
    await service.bindSession('s1', 'cmd')
    await service.bindSession('s2', 'b站')

    const a = await service.refreshSummaryFor('s1')
    const b = await service.refreshSummaryFor('s2')
    expect(a?.domain).toBe('cmd')
    expect(a?.next).toEqual(['写命令测试'])
    expect(a?.fingerprint?.length).toBe(12)
    expect(a?.handoffAgeMs).toBeLessThan(HANDOFF_FRESH_WINDOW_MS)
    expect(b?.domain).toBe('b站')
    expect(b?.next).toEqual(['看视频'])
  })
})

describe('SceneMemoryStore 换会话', () => {
  it('迁移绑定行并回写身份卡的会话 id', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())
    await service.bindSession('old', 'cmd')

    const rotated = await service.rotateSession('old', 'new', false)
    expect(rotated.ok).toBe(true)
    expect(rotated.domain).toBe('cmd')
    expect(rotated.fingerprint?.length).toBe(12)
    expect(await service.bindingFor('old')).toBeUndefined()
    expect(await service.bindingFor('new')).toBe('cmd')
    expect((await service.readIdentity('cmd'))?.sessionId).toBe('new')
    const audit = await readFile(join(home, 'data', 'memory', '_audit', '写入日志.jsonl'), 'utf8')
    expect(audit).toContain('rotate')
  })

  it('§〇 过新鲜窗时拒绝，force 放行', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())
    await service.writeHandoff('cmd', handoffWith('旧交接'))
    const handoffPath = join(service.domainRoot('cmd'), 'handoff.json')
    const old = new Date(Date.now() - HANDOFF_FRESH_WINDOW_MS - 60_000)
    await utimes(handoffPath, old, old)
    await service.bindSession('old', 'cmd')

    const refused = await service.rotateSession('old', 'new', false)
    expect(refused.ok).toBe(false)
    expect(refused.reason).toContain('新鲜窗口')
    expect(await service.bindingFor('old')).toBe('cmd')

    const forced = await service.rotateSession('old', 'new', true)
    expect(forced.ok).toBe(true)
    expect(await service.bindingFor('new')).toBe('cmd')
  })
})

describe('SceneMemoryStore 定位卡与候选写回', () => {
  it('initialize 创建 定位卡.md，缺 §一/§二 时 check 报 problem', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    await service.stamp('cmd', identity())
    const before = await service.check('cmd')
    expect(before[0]?.findings.some(finding => finding.code === 'POSITION_CARD_INVALID')).toBe(false)
    await writeFile(join(root, '定位卡.md'), '# 定位卡\n\n## §一 管什么\n\n- 管：命令\n', 'utf8')
    const after = await service.check('cmd')
    expect(after[0]?.findings.some(finding => finding.code === 'POSITION_CARD_INVALID' && finding.severity === 'problem')).toBe(true)
  })

  it('注入摘要带上定位卡 §一/§二 摘录', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    await service.stamp('cmd', identity())
    await writeFile(join(root, '定位卡.md'), '# 定位卡\n\n## §一 管什么\n\n- 管：命令路由与日志\n\n## §二 干活入口\n\n- 交接：交接.md\n', 'utf8')
    await service.bindSession('session-cmd', 'cmd')
    const summary = await service.refreshSummaryFor('session-cmd')
    expect(summary?.positioning).toContain('命令路由与日志')
    expect(summary?.positioning).toContain('交接：交接.md')
    expect(renderSummaryText(summary!)).toContain('定位：')
  })

  it('候选写回先 pending，机主 accept 后才并入 decisions；reject 只留档', async () => {
    const service = store()
    const { root } = await service.initialize('cmd')
    await service.stamp('cmd', identity())
    await service.bindSession('session-cmd', 'cmd')
    const candidate = await service.proposeCandidate('cmd', {
      kind: 'decision', text: '每日先跑体检', evidence: '机主在对话里说每天开始先跑体检', sessionId: 'session-cmd',
    })
    expect(candidate.state).toBe('pending')
    expect(await service.candidates('cmd')).toHaveLength(1)
    await service.acceptCandidate('cmd', candidate.id, '同意', 'session-cmd')
    expect(await readFile(join(root, 'decisions.md'), 'utf8')).toContain('每日先跑体检')
    expect((await service.candidates('cmd'))[0]?.state).toBe('accepted')
    const rejected = await service.proposeCandidate('cmd', {
      text: '随口一句', evidence: '对话里的寒暄', sessionId: 'session-cmd',
    })
    await service.rejectCandidate('cmd', rejected.id, '不入', 'session-cmd')
    expect((await service.candidates('cmd')).find(item => item.id === rejected.id)?.state).toBe('rejected')
    expect(await readFile(join(root, 'decisions.md'), 'utf8')).not.toContain('随口一句')
  })
})

describe('SceneMemoryStore 私有技能版本', () => {
  it('技能候选转 draft、激活、修订只增版本、停用保留历史', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.stamp('cmd', identity())
    await service.bindSession('session-cmd', 'cmd')
    const body = '# 体检技能\n\n## 触发\n每次交付前\n\n## 步骤\n跑 typecheck\n\n## 验证\n零类型错误\n\n## 反例\n跳过 typecheck 应被拒绝\n'
    const candidate = await service.proposeCandidate('cmd', {
      kind: 'skill', text: body, evidence: '机主说每次交付前都要体检', sessionId: 'session-cmd',
    })
    const skill = await service.acceptSkillCandidate('cmd', candidate.id, '同意', 'session-cmd')
    expect(skill.status).toBe('draft')
    expect(skill.version).toBe(1)
    await service.activateSkill('cmd', skill.id, '启用', 'session-cmd')
    expect((await service.skills('cmd'))[0]?.status).toBe('active')
    const revised = await service.reviseSkill('cmd', skill.id, `${body}补充一条\n`, '修订', 'session-cmd')
    expect(revised.version).toBe(2)
    expect(await service.readSkill('cmd', skill.id, 1)).toContain('体检技能')
    expect(await service.readSkill('cmd', skill.id, 2)).toContain('补充一条')
    await service.deprecateSkill('cmd', skill.id, '停用', 'session-cmd')
    expect((await service.skills('cmd'))[0]?.status).toBe('deprecated')
  })
})

describe('SceneMemoryStore.updateTaskStatus', () => {
  const table = [
    '# 任务清单',
    '',
    '| 编号 | 来源 | 需求 | 状态 | 落点 | 下一步 |',
    '|---|---|---|---|---|---|',
    '| 261219-01 | 机主 | 盯上证收盘 | 🔄 进行中 | projects/a.md | 已验收 |',
    '| 261219-02 | 命令台 | 异动提醒 | ⏳ 待定 | projects/b.md | 等回执 |',
    '|  |  | 空编号行 | — | — | — |',
  ].join('\n')

  async function seed(markdown = table): Promise<{ service: SceneMemoryStore; path: string }> {
    const service = store()
    const { root } = await service.initialize('cmd')
    const path = join(root, 'projects', '任务清单.md')
    await writeFile(path, markdown, 'utf8')
    return { service, path }
  }

  it('按编号只改状态列，原子写回并保留其余行', async () => {
    const { service, path } = await seed()
    const result = await service.updateTaskStatus('cmd', '任务清单.md', '261219-02', '✅ 完成')
    expect(result).toMatchObject({ domain: 'cmd', file: '任务清单.md', id: '261219-02', status: '✅ 完成' })
    const written = await readFile(path, 'utf8')
    expect(written).toContain('| 261219-02 | 命令台 | 异动提醒 | ✅ 完成 | projects/b.md | 等回执 |')
    expect(written).toContain('| 261219-01 | 机主 | 盯上证收盘 | 🔄 进行中 | projects/a.md | 已验收 |')
    expect(written).toContain('|  |  | 空编号行 | — | — | — |')
    expect(result.content).toBe(written)
  })

  it('拒绝非文件名、坏编号、缺失文件、缺失行与重复行', async () => {
    const { service } = await seed()
    await expect(service.updateTaskStatus('cmd', '../escape.md', '261219-01', '✅ 完成'))
      .rejects.toMatchObject({ code: 'IO_ERROR' })
    await expect(service.updateTaskStatus('cmd', '任务清单.md', 'a|b', '✅ 完成'))
      .rejects.toMatchObject({ code: 'BOARD_INVALID' })
    await expect(service.updateTaskStatus('cmd', '别的清单.md', '261219-01', '✅ 完成'))
      .rejects.toMatchObject({ code: 'DOMAIN_MISSING' })
    await expect(service.updateTaskStatus('cmd', '任务清单.md', '261219-99', '✅ 完成'))
      .rejects.toMatchObject({ code: 'BOARD_INVALID' })
    const duplicated = table.replace('| 261219-02 ', '| 261219-01 ')
    const second = await seed(duplicated)
    await expect(second.service.updateTaskStatus('cmd', '任务清单.md', '261219-01', '✅ 完成'))
      .rejects.toMatchObject({ code: 'BOARD_INVALID' })
  })

  it('绑定会话不能确认别的域的任务', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.initialize('other')
    await service.bindSession('session-cmd', 'cmd')
    await expect(service.updateTaskStatus('other', '任务清单.md', '261219-01', '✅ 完成', 'session-cmd'))
      .rejects.toMatchObject({ code: 'DOMAIN_FOREIGN' })
  })

  it('current-domain 指向别的域时，带绑定会话的任务确认仍可写', async () => {
    const service = store()
    const { root } = await service.initialize('GUI改造')
    await writeFile(join(root, 'projects', '任务清单.md'), table, 'utf8')
    await mkdir(join(home, 'state', 'scene-memory'), { recursive: true })
    await writeFile(join(home, 'state', 'scene-memory', 'current-domain'), 'memory\n', 'utf8')
    await service.bindSession('s-gui', 'GUI改造')
    expect(await service.currentDomain()).toBe('memory')

    await expect(service.updateTaskStatus('GUI改造', '任务清单.md', '261219-02', '✅ 完成'))
      .rejects.toMatchObject({ code: 'DOMAIN_FOREIGN' })
    await expect(service.updateTaskStatus('GUI改造', '任务清单.md', '261219-02', '✅ 完成', 's-gui'))
      .resolves.toMatchObject({ domain: 'GUI改造', id: '261219-02', status: '✅ 完成' })
  })
})

describe('SceneMemoryStore 场景执行方偏好', () => {
  it('按域写入共享 JSON，读取返回已选执行方，未选时为 null', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.initialize('行情盯盘')
    expect(await service.sceneExecutor('cmd')).toBeNull()

    expect(await service.setSceneExecutor('cmd', 'workbuddy')).toEqual({ domain: 'cmd', executor: 'workbuddy' })
    expect(await service.setSceneExecutor('行情盯盘', 'qwen')).toEqual({ domain: '行情盯盘', executor: 'qwen' })
    expect(await service.sceneExecutor('cmd')).toBe('workbuddy')
    expect(await service.sceneExecutor('行情盯盘')).toBe('qwen')

    const raw = await readFile(join(home, 'data', 'memory', '_shared', 'scene-executors.json'), 'utf8')
    expect(JSON.parse(raw)).toEqual({ executors: { cmd: 'workbuddy', '行情盯盘': 'qwen' } })

    await service.setSceneExecutor('cmd', 'qwen')
    expect(await service.sceneExecutor('cmd')).toBe('qwen')
    expect(await service.sceneExecutor('行情盯盘')).toBe('qwen')
  })

  it('拒绝非法域、非法执行方与越域会话', async () => {
    const service = store()
    await service.initialize('cmd')
    await service.initialize('other')
    await service.bindSession('session-cmd', 'cmd')
    await expect(service.setSceneExecutor('../escape', 'qwen')).rejects.toMatchObject({ code: 'DOMAIN_INVALID' })
    await expect(service.setSceneExecutor('cmd', 'grok' as never)).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    await expect(service.setSceneExecutor('other', 'qwen', 'session-cmd')).rejects.toMatchObject({ code: 'DOMAIN_FOREIGN' })
    await expect(service.sceneExecutor('../escape')).rejects.toMatchObject({ code: 'DOMAIN_INVALID' })
  })

  it('损坏的共享文件按未选择处理，下一次写入可恢复', async () => {
    const service = store()
    await service.initialize('cmd')
    const path = join(home, 'data', 'memory', '_shared', 'scene-executors.json')
    await mkdir(join(home, 'data', 'memory', '_shared'), { recursive: true })
    await writeFile(path, '{ not json', 'utf8')
    expect(await service.sceneExecutor('cmd')).toBeNull()
    await service.setSceneExecutor('cmd', 'workbuddy')
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ executors: { cmd: 'workbuddy' } })
  })
})
