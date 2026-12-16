/** Host RPC behavior of the scene-memory workbench service. */

import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import type { BindingRow } from '@deepseek-ai/dsh-scene-memory/src/types.ts'
import { MemoryRemoteService } from '../src/index.ts'

const HANDOFF_FRESH_WINDOW_MS = 2 * 60 * 60 * 1000

interface StoreStub {
  domains: string[]
  bindings: Map<string, BindingRow>
  titles: Map<string, string | undefined>
  ages: Map<string, number | undefined>
  notices: string | undefined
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
      readNotices: async () => stub.notices,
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
    notices: undefined,
  }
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
})
