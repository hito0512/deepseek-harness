/** Host RPC behavior of the Web AI sign-in service. */

import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import type { PeerId, Principal, RemoteInvocation } from '@deepseek-ai/dsh-typert-protocol'
import type { SiteDescriptor } from '@deepseek-ai/dsh-webai-core/src/types.ts'
import { WebAiRemoteService } from '../src/index.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface PrincipalMap {
    /** Test-only non-owner caller used to prove the owner-only logout gate. */
    'webai-remote-test-guest': { readonly kind: 'webai-remote-test-guest' }
  }
}

const site = (id: string): SiteDescriptor => ({
  id,
  name: `站 ${id}`,
  url: `https://example.com/${id}/`,
  description: '测试站点',
  loggedIn: async () => true,
  inputSel: 'textarea',
  send: async () => {},
  answerSel: '[data-answer]',
  wait: { firstTokenMs: 100, stableMs: 50, hardTimeoutMs: 1000 },
})

interface BridgeStub {
  ids: string[]
  descriptors: Map<string, SiteDescriptor>
  login: (id: string) => Promise<{ ok: boolean; elapsedMs: number }>
  checkLogin: (id: string) => Promise<boolean>
  logout: (id: string) => Promise<void>
  calls: string[]
  logouts: string[]
}

function ctxWith(stub: BridgeStub): Context {
  const ctx = new Context()
  Object.assign(ctx, {
    webai: {
      siteIds: () => stub.ids,
      site: (id: string) => {
        const found = stub.descriptors.get(id)
        if (found === undefined) throw new Error(`没有这个站点：${id}`)
        return found
      },
      login: (id: string) => {
        stub.calls.push(id)
        if (!stub.descriptors.has(id)) return Promise.reject(new Error(`没有这个站点：${id}`))
        return stub.login(id)
      },
      checkLogin: (id: string) => {
        if (!stub.descriptors.has(id)) return Promise.reject(new Error(`没有这个站点：${id}`))
        return stub.checkLogin(id)
      },
      logout: (id: string) => {
        stub.logouts.push(id)
        if (!stub.descriptors.has(id)) return Promise.reject(new Error(`没有这个站点：${id}`))
        return stub.logout(id)
      },
    },
  })
  return ctx
}

function stub(): BridgeStub {
  const descriptors = new Map([[site('deepseek').id, site('deepseek')], [site('kimi').id, site('kimi')]])
  return {
    ids: [...descriptors.keys()],
    descriptors,
    login: async () => ({ ok: true, elapsedMs: 4200 }),
    checkLogin: async () => true,
    logout: async () => {},
    calls: [],
    logouts: [],
  }
}

/** A service whose `ctx.invocation` carries the given caller principal. */
function serviceAs(stub: BridgeStub, principal: Principal): WebAiRemoteService {
  const ctx = ctxWith(stub)
  const signal = new AbortController().signal
  const invocation = {
    request: { namespace: 'webai', method: 'logout', args: {} },
    service: 'webaiRemote',
    peer: { id: 'webai-remote-peer' as PeerId, ctx, principal, interactions: 'answer', signal, dispose: async () => {} },
    signal,
    uplink: <In>(): AsyncIterable<In> => ({
      [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true as const, value: undefined }) }),
    }),
  } satisfies RemoteInvocation
  return new WebAiRemoteService(ctx.extend({ invocation }))
}

describe('webai-remote — Host RPC', () => {
  it('列站点返回登录态占位（未检测时为 null），不漏站点', () => {
    const service = new WebAiRemoteService(ctxWith(stub()))
    expect(service.sites()).toEqual([
      { id: 'deepseek', name: '站 deepseek', description: '测试站点', loggedIn: null },
      { id: 'kimi', name: '站 kimi', description: '测试站点', loggedIn: null },
    ])
  })

  it('loginState 转发桥的 checkLogin', async () => {
    const bridge = stub()
    bridge.checkLogin = async (id: string) => id === 'deepseek'
    const service = new WebAiRemoteService(ctxWith(bridge))
    expect(await service.loginState('deepseek')).toBe(true)
    expect(await service.loginState('kimi')).toBe(false)
  })

  it('loginState 的未知站点抛出结构化错误', async () => {
    const service = new WebAiRemoteService(ctxWith(stub()))
    await expect(service.loginState('nope')).rejects.toThrow('没有这个站点：nope')
  })

  it('登录成功返回耗时，错误字段为空', async () => {
    const bridge = stub()
    const service = new WebAiRemoteService(ctxWith(bridge))
    expect(await service.login('kimi')).toEqual({ ok: true, elapsedMs: 4200, error: '' })
    expect(bridge.calls).toEqual(['kimi'])
  })

  it('登录超时返回失败原因', async () => {
    const bridge = stub()
    bridge.login = async () => ({ ok: false, elapsedMs: 300_000 })
    const service = new WebAiRemoteService(ctxWith(bridge))
    expect(await service.login('deepseek')).toEqual({
      ok: false, elapsedMs: 300_000, error: '登录等待超时；请在打开的窗口里完成后重试',
    })
  })

  it('未知站点与浏览器异常都变成结构化失败', async () => {
    const bridge = stub()
    bridge.login = async () => { throw new Error('浏览器启动失败') }
    const service = new WebAiRemoteService(ctxWith(bridge))
    expect(await service.login('nope')).toEqual({ ok: false, elapsedMs: 0, error: '没有这个站点：nope' })
    expect(await service.login('kimi')).toEqual({ ok: false, elapsedMs: 0, error: '浏览器启动失败' })
  })

  it('logout 只清指定站点，成功返回 ok', async () => {
    const bridge = stub()
    const service = serviceAs(bridge, { kind: 'owner' })
    expect(await service.logout('kimi')).toEqual({ ok: true, error: '' })
    expect(bridge.logouts).toEqual(['kimi'])
  })

  it('logout 的未知站点与桥异常都变成结构化失败', async () => {
    const bridge = stub()
    bridge.logout = async () => { throw new Error('profile 被占用') }
    const service = serviceAs(bridge, { kind: 'owner' })
    expect(await service.logout('nope')).toEqual({ ok: false, error: '没有这个站点：nope' })
    expect(await service.logout('deepseek')).toEqual({ ok: false, error: 'profile 被占用' })
  })

  it('logout 拒绝非 owner，且不触碰站点 profile', async () => {
    const bridge = stub()
    const service = serviceAs(bridge, { kind: 'webai-remote-test-guest' })
    await expect(service.logout('deepseek')).rejects.toMatchObject({ code: 'webai/owner-only' })
    expect(bridge.logouts).toEqual([])
  })
})
