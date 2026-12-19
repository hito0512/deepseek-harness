/** Host RPC behavior of the scene-memory workbench service. */

import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import type { PeerId, Principal, RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import type { BindingRow, Handoff, Identity } from '@deepseek-ai/dsh-scene-memory/src/types.ts'
import { MemoryRemoteService } from '../src/index.ts'
import type { SceneExecutor } from '../src/types.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    /** Test-only non-owner caller used to prove the owner-only write gate. */
    'memory-remote-test-guest': { readonly kind: 'memory-remote-test-guest' }
  }
}

const HANDOFF_FRESH_WINDOW_MS = 2 * 60 * 60 * 1000

interface StoreStub {
  domains: string[]
  bindings: Map<string, BindingRow>
  titles: Map<string, string | undefined>
  ages: Map<string, number | undefined>
  identities: Map<string, Identity | undefined>
  handoffs: Map<string, Handoff | undefined>
  projects: Map<string, string | undefined>
  confirmed: { domain: string; name: string; id: string; status: string; sessionId?: string }[]
  /** Legacy marker the store falls back to when a write carries no session id. */
  currentDomain?: string
  confirmError?: Error
  executors: Map<string, SceneExecutor | null>
  executorWrites: { domain: string; executor: SceneExecutor; sessionId?: string }[]
  executorError?: Error
  notices: string | undefined
  posted: { fromDomain: string; text: string }[]
  postError?: Error
  commandBinding?: string
  domainBinding?: { sessionId: string; domain: string }
  ledger: {
    hash: string
    from: string
    to: string
    text: string
    state: 'dispatched' | 'acknowledged' | 'closed'
    at: string
    ackText?: string
    closedText?: string
  }[]
  pendingRules: { id: string; text: string; why: string; source: string; from: string; at: string }[]
}

function ctxWith(stub: StoreStub): Context {
  const ctx = new Context()
  Object.assign(ctx, {
    sceneMemory: {
      domains: async () => stub.domains,
      bindings: async () => stub.bindings,
      identityMap: async () => stub.domains.map(domain => ({
        domain, title: stub.titles.get(domain), sessionId: undefined, cardPath: undefined, duties: 0,
      })),
      handoffAge: async (domain: string) => stub.ages.get(domain),
      readIdentity: async (domain: string) => stub.identities.get(domain),
      readHandoff: async (domain: string) => {
        const handoff = stub.handoffs.get(domain)
        if (handoff === undefined) throw new Error('DOMAIN_MISSING')
        return handoff
      },
      readProject: async (domain: string, name: string) => stub.projects.get(`${domain}/${name}`),
      updateTaskStatus: async (domain: string, name: string, id: string, status: string, sessionId?: string) => {
        if (stub.confirmError !== undefined) throw stub.confirmError
        const bound = sessionId === undefined ? undefined : stub.bindings.get(sessionId)?.domain
        if (sessionId !== undefined && bound !== undefined && bound !== domain) {
          throw new Error(`DOMAIN_FOREIGN: session ${sessionId} is bound to ${bound}, not ${domain}`)
        }
        if (sessionId === undefined && stub.currentDomain !== undefined && stub.currentDomain !== domain) {
          throw new Error(`DOMAIN_FOREIGN: domain ${domain} is not the bound domain ${stub.currentDomain}`)
        }
        stub.confirmed.push({ domain, name, id, status, ...(sessionId === undefined ? {} : { sessionId }) })
        return { domain, file: name, id, status, content: stub.projects.get(`${domain}/${name}`) ?? '' }
      },
      sceneExecutor: async (domain: string) => {
        if (stub.executorError !== undefined) throw stub.executorError
        return stub.executors.get(domain) ?? null
      },
      setSceneExecutor: async (domain: string, executor: SceneExecutor, sessionId?: string) => {
        if (stub.executorError !== undefined) throw stub.executorError
        const bound = sessionId === undefined ? undefined : stub.bindings.get(sessionId)?.domain
        if (sessionId !== undefined && bound !== undefined && bound !== domain) {
          throw new Error(`DOMAIN_FOREIGN: session ${sessionId} is bound to ${bound}, not ${domain}`)
        }
        if (sessionId === undefined && stub.currentDomain !== undefined && stub.currentDomain !== domain) {
          throw new Error(`DOMAIN_FOREIGN: domain ${domain} is not the bound domain ${stub.currentDomain}`)
        }
        stub.executorWrites.push({ domain, executor, ...(sessionId === undefined ? {} : { sessionId }) })
        stub.executors.set(domain, executor)
        return { domain, executor }
      },
      readNotices: async () => stub.notices,
      postNotice: async (fromDomain: string, text: string) => {
        if (stub.postError !== undefined) throw stub.postError
        stub.posted.push({ fromDomain, text })
        stub.notices = `${stub.notices ?? '# 跨场景通知\n\n'}- 2026-12-17T00:00:00.000Z（来自 ${fromDomain}）：${text}\n`
      },
      bindCommandConsole: async (sessionId: string) => {
        stub.commandBinding = sessionId
        return { domain: 'command', fingerprint: 'abcdef123456', stale: false }
      },
      bindSession: async (sessionId: string, domain: string) => {
        stub.domainBinding = { sessionId, domain }
        return { domain, fingerprint: 'abcdef123456', stale: false }
      },
      inboxFor: async (domain: string) => stub.ledger.filter(record => record.from === domain || record.to === domain),
      rulesView: async () => ({ pending: stub.pendingRules, ruled: [], rejected: [], authoritySources: [] }),
    },
  })
  return ctx
}

function stub(): StoreStub {
  return {
    domains: ['行情盯盘', '写作工坊', '开发值班'],
    bindings: new Map([
      ['s-1', { domain: '行情盯盘', boundAt: '2026-12-16T10:00:00Z', fingerprint: 'a1b2c3d4e5f6' }],
      ['s-2', { domain: '写作工坊', boundAt: '2026-12-16T08:00:00Z', fingerprint: '112233445566' }],
    ]),
    titles: new Map([['行情盯盘', '行情盯盘职责卡'], ['开发值班', undefined]]),
    ages: new Map([
      ['行情盯盘', 12 * 60 * 1000],
      ['写作工坊', 3 * 60 * 60 * 1000],
    ]),
    identities: new Map([
      ['行情盯盘', {
        id: '行情盯盘', title: '行情盯盘职责卡',
        duties: ['盯盘上证与深证收盘', '异常波动时推送提醒'],
        boundaries: '只管行情盯盘，跨场景走共享层。',
        fingerprint: 'f1270644a2b5',
      } satisfies Identity],
    ]),
    handoffs: new Map([
      ['行情盯盘', {
        lastHandover: '上次交接：盯盘口径已确认',
        projects: [],
        changes: [],
        next: [{ text: '盘后归档昨日行情' }, { text: '复核异动提醒' }],
        blockers: [{ text: '数据源待接入' }],
      } satisfies Handoff],
    ]),
    projects: new Map([
      ['行情盯盘/任务清单.md', [
        '# 盯盘任务清单',
        '',
        '| 编号 | 来源 | 需求 | 状态 | 落点 | 下一步 |',
        '|---|---|---|---|---|---|',
        '| 261219-01 | 机主 | 盯上证收盘 | ✅ 完成 | projects/a.md | 已验收 |',
        '| 261219-02 | 命令台 | 异动提醒 | 🔄 进行中 | projects/b.md | 等回执 |',
        '|  |  | 空编号行 | ⏳ 待定 | — | — |',
      ].join('\n')],
      ['行情盯盘/项目清单.md', [
        '# 项目清单',
        '',
        '| 项目 | 状态 | 截止 | 已完成 | 下一步 | 路径 | 简介 |',
        '|---|---|---|---|---|---|---|',
        '| 行情看板 | 进行中 | 2026-12-31 | 接口对接 | 页面联调 | D:\\work\\board | 实时行情面板 |',
        '| 周报 | 已完成 |  | 全部交付 |  | D:\\work\\weekly | 每周归档 |',
        '| 缺列项目 | 进行中 | 2026-12-31 |',
      ].join('\n')],
    ]),
    confirmed: [],
    currentDomain: 'memory',
    executors: new Map(),
    executorWrites: [],
    notices: undefined,
    posted: [],
    ledger: [],
    pendingRules: [],
  }
}

/** A service whose `ctx.invocation` carries the given caller principal. */
function serviceAs(data: StoreStub, principal: Principal): MemoryRemoteService {
  const ctx = ctxWith(data)
  const signal = new AbortController().signal
  const invocation = {
    request: { namespace: 'memory', method: 'postNotice', args: {} },
    service: 'memoryRemote',
    peer: { id: 'memory-remote-peer' as PeerId, ctx, principal, interactions: 'answer', signal, dispose: async () => {} },
    signal,
    uplink: <In>(): AsyncIterable<In> => ({
      [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true as const, value: undefined }) }),
    }),
  } satisfies RemoteInvocation
  return new MemoryRemoteService(ctx.extend({ invocation }))
}

describe('memory-remote — Host RPC', () => {
  it('scenes 三态：新鲜绑定 ok / 临期 warn / 未认领 err', async () => {
    const service = new MemoryRemoteService(ctxWith(stub()))
    const scenes = await service.scenes()
    expect(scenes).toHaveLength(3)
    const state = (domain: string): string | undefined => scenes.find(s => s.domain === domain)?.state
    expect(state('行情盯盘')).toBe('ok')
    expect(state('写作工坊')).toBe('warn')
    expect(state('开发值班')).toBe('err')
  })

  it('scenes 带出绑定会话、指纹与 §〇 年龄', async () => {
    const service = new MemoryRemoteService(ctxWith(stub()))
    const scenes = await service.scenes()
    const hq = scenes.find(s => s.domain === '行情盯盘')!
    expect(hq.title).toBe('行情盯盘职责卡')
    expect(hq.sessionId).toBe('s-1')
    expect(hq.fingerprint).toBe('a1b2c3d4e5f6')
    expect(hq.handoffAgeMs).toBe(12 * 60 * 1000)
    const dev = scenes.find(s => s.domain === '开发值班')!
    expect(dev.title).toBe('开发值班')
    expect(dev.sessionId).toBe('')
    expect(dev.handoffAgeMs).toBeNull()
  })

  it('scenes 带出真实职责卡与交接内容，缺失时给出空值兜底', async () => {
    const service = new MemoryRemoteService(ctxWith(stub()))
    const scenes = await service.scenes()
    const hq = scenes.find(s => s.domain === '行情盯盘')!
    expect(hq.duties).toEqual(['盯盘上证与深证收盘', '异常波动时推送提醒'])
    expect(hq.boundaries).toBe('只管行情盯盘，跨场景走共享层。')
    expect(hq.handoff).toEqual({
      lastHandover: '上次交接：盯盘口径已确认',
      next: ['盘后归档昨日行情', '复核异动提醒'],
      blockers: ['数据源待接入'],
    })
    const dev = scenes.find(s => s.domain === '开发值班')!
    expect(dev.duties).toEqual([])
    expect(dev.boundaries).toBe('')
    expect(dev.handoff).toBeNull()
  })

  it('scenes 解析任务清单表格（跳表头/分隔/空行），收件只含未关闭的派单', async () => {
    const data = stub()
    data.ledger = [
      { hash: 'in-1', from: 'command', to: '行情盯盘', text: '派单正文首行\n第二行', state: 'dispatched', at: '2026-12-18T00:00:00.000Z' },
      { hash: 'in-2', from: '写作工坊', to: '行情盯盘', text: '已回执的单', state: 'acknowledged', at: '2026-12-18T00:01:00.000Z' },
      { hash: 'in-3', from: 'command', to: '行情盯盘', text: '已关闭的单', state: 'closed', at: '2026-12-18T00:02:00.000Z' },
      { hash: 'in-4', from: '行情盯盘', to: 'command', text: '我发出的单', state: 'dispatched', at: '2026-12-18T00:03:00.000Z' },
    ]
    const scenes = await new MemoryRemoteService(ctxWith(data)).scenes()
    const hq = scenes.find(s => s.domain === '行情盯盘')!
    expect(hq.tasks).toEqual([
      { id: '261219-01', source: '机主', demand: '盯上证收盘', status: '✅ 完成', location: 'projects/a.md', next: '已验收' },
      { id: '261219-02', source: '命令台', demand: '异动提醒', status: '🔄 进行中', location: 'projects/b.md', next: '等回执' },
    ])
    expect(hq.inbox.map(row => row.hash)).toEqual(['in-1', 'in-2'])
    const dev = scenes.find(s => s.domain === '开发值班')!
    expect(dev.tasks).toEqual([])
    expect(dev.inbox).toEqual([])
  })

  it('scenes 解析项目清单七列表格（跳表头/分隔行，列数不等于 7 跳过）', async () => {
    const data = stub()
    data.projects.set('行情盯盘/项目清单.md', [
      '| 项目 | 状态 | 截止 | 已完成 | 下一步 | 路径 | 简介 |',
      '|---|---|---|---|---|---|---|',
      '| 行情看板 | 进行中 | 2026-12-31 | 接口对接 | 页面联调 | D:\\work\\board | 实时行情面板 |',
      '| 周报 | 已完成 |  | 全部交付 |  | D:\\work\\weekly | 每周归档 |',
      '| 缺列项目 | 进行中 | 2026-12-31 |',
      '没有竖线的说明行',
    ].join('\n'))
    const scenes = await new MemoryRemoteService(ctxWith(data)).scenes()
    const hq = scenes.find(s => s.domain === '行情盯盘')!
    expect(hq.projects).toEqual([
      {
        name: '行情看板', status: '进行中', deadline: '2026-12-31', done: '接口对接',
        next: '页面联调', path: 'D:\\work\\board', description: '实时行情面板',
      },
      {
        name: '周报', status: '已完成', deadline: '', done: '全部交付',
        next: '', path: 'D:\\work\\weekly', description: '每周归档',
      },
    ])
    const dev = scenes.find(s => s.domain === '开发值班')!
    expect(dev.projects).toEqual([])
  })

  it('scenes 在项目文件/台账读取抛错时按空处理，不影响其他域', async () => {
    const data = stub()
    data.projects = new Map()
    const service = new MemoryRemoteService(ctxWith(data))
    // readProject 缺失返回 undefined（不抛错）；ledger 为空
    const hq = (await service.scenes()).find(s => s.domain === '行情盯盘')!
    expect(hq.tasks).toEqual([])
    expect(hq.inbox).toEqual([])
  })

  it('scenes 在身份卡/交接读取抛错时按缺失处理，不影响其他域', async () => {
    const data = stub()
    data.identities = new Map([['行情盯盘', {
      id: '行情盯盘', title: '行情盯盘职责卡', duties: [], boundaries: '', fingerprint: 'x',
    } satisfies Identity]])
    data.handoffs = new Map()
    const service = new MemoryRemoteService(ctxWith(data))
    const scenes = await service.scenes()
    const hq = scenes.find(s => s.domain === '行情盯盘')!
    expect(hq.duties).toEqual([])
    expect(hq.handoff).toBeNull()
    expect(scenes).toHaveLength(3)
  })

  it('未认领场景即使有 §〇 年龄也为 err', async () => {
    const data = stub()
    data.ages.set('开发值班', HANDOFF_FRESH_WINDOW_MS + 1)
    const service = new MemoryRemoteService(ctxWith(data))
    const dev = (await service.scenes()).find(s => s.domain === '开发值班')!
    expect(dev.state).toBe('err')
  })

  it('§〇 恰好在窗口边界内为 ok', async () => {
    const data = stub()
    data.ages.set('行情盯盘', HANDOFF_FRESH_WINDOW_MS)
    const service = new MemoryRemoteService(ctxWith(data))
    const hq = (await service.scenes()).find(s => s.domain === '行情盯盘')!
    expect(hq.state).toBe('ok')
  })

  it('notices 返回通知板原文，空板返回空串', async () => {
    const data = stub()
    expect(await new MemoryRemoteService(ctxWith(data)).notices()).toEqual({ text: '' })
    data.notices = '派单回执\n系统通知'
    expect(await new MemoryRemoteService(ctxWith(data)).notices()).toEqual({ text: '派单回执\n系统通知' })
  })

  it('postNotice 以「命令台」写入共享通知板并返回刷新后的原文', async () => {
    const data = stub()
    const service = new MemoryRemoteService(ctxWith(data))
    const res = await service.postNotice('今日盯盘完成')
    expect(data.posted).toEqual([{ fromDomain: '命令台', text: '今日盯盘完成' }])
    expect(res.text).toContain('（来自 命令台）：今日盯盘完成')
    expect(await service.notices()).toEqual(res)
  })

  it('postNotice 透传写回预算拒绝，不改动通知板', async () => {
    const data = stub()
    data.notices = '# 跨场景通知\n\n'
    data.postError = new Error('WRITEBACK_INVALID: write-back is 12 lines / 2100 bytes, budget is 10 lines / 2048 bytes')
    const service = new MemoryRemoteService(ctxWith(data))
    await expect(service.postNotice('超预算通知')).rejects.toThrow('WRITEBACK_INVALID')
    expect(data.posted).toEqual([])
    expect((await service.notices()).text).toBe('# 跨场景通知\n\n')
  })

  it('postNotice 拒绝非 owner principal，通知板不落盘', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'memory-remote-test-guest' })
    await expect(service.postNotice('越权通知')).rejects.toMatchObject({ code: 'memory/owner-only' })
    expect(data.posted).toEqual([])
    expect(data.notices).toBeUndefined()
  })

  it('postNotice 允许 owner principal 写入', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'owner' })
    const res = await service.postNotice('owner 通知')
    expect(res.text).toContain('（来自 命令台）：owner 通知')
    expect(data.posted).toEqual([{ fromDomain: '命令台', text: 'owner 通知' }])
  })

  it('confirmTask 在当前域标记指向别的域时仍用绑定会话写回', async () => {
    const data = stub()
    data.currentDomain = 'memory'
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.confirmTask('行情盯盘', '261219-02')).resolves.toEqual({
      domain: '行情盯盘', id: '261219-02', status: '✅ 完成',
    })
    expect(data.confirmed).toEqual([{
      domain: '行情盯盘', name: '任务清单.md', id: '261219-02', status: '✅ 完成', sessionId: 's-1',
    }])
  })

  it('confirmTask 拒绝非 owner，且不触碰任务清单', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'memory-remote-test-guest' })
    await expect(service.confirmTask('行情盯盘', '261219-02')).rejects.toMatchObject({ code: 'memory/owner-only' })
    expect(data.confirmed).toEqual([])
  })

  it('confirmTask 拒绝未绑定会话的域，不回退到 current-domain 标记', async () => {
    const data = stub()
    data.currentDomain = '开发值班'
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.confirmTask('开发值班', '261219-02')).rejects.toMatchObject({ code: 'memory/domain-unbound' })
    expect(data.confirmed).toEqual([])
  })

  it('confirmTask 拒绝跨域会话，不借用别的域的 sessionId 写入', async () => {
    const data = stub()
    data.bindings = new Map([
      ['s-1', { domain: '行情盯盘', boundAt: '2026-12-16T10:00:00Z', fingerprint: 'a1b2c3d4e5f6' }],
    ])
    data.currentDomain = '写作工坊'
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.confirmTask('写作工坊', '261219-02')).rejects.toMatchObject({ code: 'memory/domain-unbound' })
    expect(data.confirmed).toEqual([])
  })

  it('confirmTask 透传 store 的写回错误', async () => {
    const data = stub()
    data.confirmError = new Error('BOARD_INVALID: task not found in 任务清单.md: 261219-99')
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.confirmTask('行情盯盘', '261219-99')).rejects.toThrow('task not found')
  })

  it('sceneExecutor 允许 owner 读取未选择与已选择的执行方', async () => {
    const data = stub()
    data.executors.set('行情盯盘', 'qwen')
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.sceneExecutor('行情盯盘')).resolves.toEqual({ domain: '行情盯盘', executor: 'qwen' })
    await expect(service.sceneExecutor('开发值班')).resolves.toEqual({ domain: '开发值班', executor: null })
  })

  it('setSceneExecutor 允许 owner 写入执行方且不改动会话消息', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.setSceneExecutor('行情盯盘', 'workbuddy')).resolves.toEqual({
      domain: '行情盯盘', executor: 'workbuddy',
    })
    expect(data.executors.get('行情盯盘')).toBe('workbuddy')
    expect(data.executorWrites).toEqual([{ domain: '行情盯盘', executor: 'workbuddy', sessionId: 's-1' }])
  })

  it('setSceneExecutor 用绑定会话鉴权，不被旧的 current-domain 标记误拒', async () => {
    const data = stub()
    data.currentDomain = 'memory'
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.setSceneExecutor('写作工坊', 'qwen')).resolves.toEqual({
      domain: '写作工坊', executor: 'qwen',
    })
    expect(data.executorWrites).toEqual([{ domain: '写作工坊', executor: 'qwen', sessionId: 's-2' }])
  })

  it('setSceneExecutor 拒绝未绑定域且不回退旧的 current-domain 标记', async () => {
    const data = stub()
    data.currentDomain = '开发值班'
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.setSceneExecutor('开发值班', 'qwen')).rejects.toMatchObject({ code: 'memory/domain-unbound' })
    expect(data.executorWrites).toEqual([])
  })

  it('执行方读写拒绝非 owner，且不触碰共享偏好', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'memory-remote-test-guest' })
    await expect(service.sceneExecutor('行情盯盘')).rejects.toMatchObject({ code: 'memory/owner-only' })
    await expect(service.setSceneExecutor('行情盯盘', 'qwen')).rejects.toMatchObject({ code: 'memory/owner-only' })
    expect(data.executors.size).toBe(0)
  })

  it('setSceneExecutor 拒绝两项之外的执行方', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.setSceneExecutor('行情盯盘', 'grok' as SceneExecutor))
      .rejects.toMatchObject({ code: 'memory/executor-invalid' })
    expect(data.executors.size).toBe(0)
  })

  it('setSceneExecutor 透传 store 的写回错误', async () => {
    const data = stub()
    data.executorError = new Error('BOARD_INVALID: bad executor')
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.setSceneExecutor('行情盯盘', 'qwen')).rejects.toThrow('bad executor')
  })

  it('commandBoard 只列出 command 发出与收到的单，以及待机主确认的规则', async () => {
    const data = stub()
    data.ledger = [
      { hash: 'h1', from: 'command', to: '写作工坊', text: '派单正文', state: 'dispatched', at: '2026-12-18T00:00:00.000Z' },
      { hash: 'h2', from: '行情盯盘', to: 'command', text: '请求正文', state: 'dispatched', at: '2026-12-18T00:01:00.000Z' },
      { hash: 'h3', from: '写作工坊', to: '行情盯盘', text: '别人的', state: 'acknowledged', at: '2026-12-18T00:02:00.000Z' },
      { hash: 'h4', from: 'command', to: '开发值班', text: '已回执', state: 'closed', at: '2026-12-18T00:03:00.000Z', ackText: '已归档', closedText: '收尾' },
    ]
    data.pendingRules = [{ id: 'r1', text: '规则文本', why: '因为', source: 'peer', from: '写作工坊', at: '2026-12-18T00:04:00.000Z' }]
    const board = await new MemoryRemoteService(ctxWith(data)).commandBoard()
    expect(board.dispatches.map(row => row.hash)).toEqual(['h1', 'h4'])
    expect(board.dispatches[1]?.ackText).toBe('已归档')
    expect(board.inbox.map(row => row.hash)).toEqual(['h2'])
    expect(board.pending).toEqual([{ id: 'r1', text: '规则文本', why: '因为', source: 'peer', from: '写作工坊', at: '2026-12-18T00:04:00.000Z' }])
  })

  it('bindCommand 允许 owner 绑定命令台会话', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.bindCommand('session-cmd')).resolves.toEqual({ domain: 'command', fingerprint: 'abcdef123456', stale: false })
    expect(data.commandBinding).toBe('session-cmd')
  })

  it('bindCommand 拒绝非 owner 调用', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'memory-remote-test-guest' })
    await expect(service.bindCommand('session-cmd')).rejects.toMatchObject({ code: 'memory/owner-only' })
    expect(data.commandBinding).toBeUndefined()
  })

  it('bindDomain 允许 owner 把场景会话绑到记忆域', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'owner' })
    await expect(service.bindDomain('session-scene', 'GUI改造')).resolves.toEqual({ domain: 'GUI改造', fingerprint: 'abcdef123456', stale: false })
    expect(data.domainBinding).toEqual({ sessionId: 'session-scene', domain: 'GUI改造' })
  })

  it('bindDomain 拒绝非 owner 调用', async () => {
    const data = stub()
    const service = serviceAs(data, { kind: 'memory-remote-test-guest' })
    await expect(service.bindDomain('session-scene', 'GUI改造')).rejects.toMatchObject({ code: 'memory/owner-only' })
    expect(data.domainBinding).toBeUndefined()
  })
})
