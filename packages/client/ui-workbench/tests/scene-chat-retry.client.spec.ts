// @vitest-environment jsdom
/** Scene chat controller retries a temporarily unavailable bound session without creating one. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ISessions, SessionBinding, SessionListState, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import { createSceneChatController, type ChatController } from '../src/client/mount.ts'

interface FakeState {
  preferred: string | undefined
  retainFailures: number
  readyFailures: number
  createCalls: number
  refreshCalls: number
  retainCalls: number
  bindCalls: number
  released: string[]
}

/** Build a fake SessionBinding with inert event and session subscriptions. */
function fakeBinding(sessionId: string): SessionBinding {
  return {
    sessionId,
    session: {
      getSnapshot: () => ({ running: false }),
      subscribe: () => () => {},
      rename: async () => {},
      prompt: async () => ({ ok: true }),
    },
    eventSource: {
      getSnapshot: () => ({ entries: [] }),
      subscribe: () => () => {},
    },
    ctx: {},
  } as unknown as SessionBinding
}

/** Build a scene chat controller over fake sessions with configurable transient failures. */
function harness(initial: { preferred?: string; retainFailures?: number; readyFailures?: number } = {}) {
  const state: FakeState = {
    preferred: initial.preferred,
    retainFailures: initial.retainFailures ?? 0,
    readyFailures: initial.readyFailures ?? 0,
    createCalls: 0,
    refreshCalls: 0,
    retainCalls: 0,
    bindCalls: 0,
    released: [],
  }
  const list = createSnapshotStore<SessionListState>({ ids: [], byId: {}, phase: 'pending', projectionsBySession: {} })
  const sessions = {
    list,
    retain: (target: unknown): SessionReference => {
      state.retainCalls += 1
      if (state.retainFailures > 0) {
        state.retainFailures -= 1
        throw new Error('unknown session')
      }
      const sessionId = String(target)
      const binding = fakeBinding(sessionId)
      const failReady = state.readyFailures > 0
      if (failReady) state.readyFailures -= 1
      return {
        sessionId,
        binding,
        ready: failReady ? Promise.reject(new Error('open failed')) : Promise.resolve(binding),
        release: () => { state.released.push(sessionId) },
      } as unknown as SessionReference
    },
    refresh: async (): Promise<void> => {
      state.refreshCalls += 1
      list.set({ ...list.getSnapshot(), phase: 'ready' })
    },
    create: async (): Promise<string> => {
      state.createCalls += 1
      return 'created-session'
    },
  } as unknown as ISessions
  const controller: ChatController = createSceneChatController({ sessions, onTurnEnd: () => {} }, {
    storageKey: 'test.scene-chat',
    persist: false,
    createOnOpen: false,
    preferred: () => state.preferred as never,
    bind: async () => { state.bindCalls += 1 },
  })
  return { state, controller, list }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('scene chat controller reopen retry', () => {
  it('retries after retain fails because the sessions list is still loading', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-a', retainFailures: 2 })

    const opening = h.controller.open()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.state.retainCalls).toBe(2)
    expect(h.state.refreshCalls).toBe(1)
    expect(h.controller.reference.getSnapshot()).toBeUndefined()

    await vi.advanceTimersByTimeAsync(500)
    const bound = await opening
    expect(bound?.sessionId).toBe('session-a')
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-a')
    expect(h.state.retainCalls).toBe(3)
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toBe(0)
  })

  it('releases the reference and retries when ready fails transiently', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-b', readyFailures: 1 })

    const opening = h.controller.open()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.state.released).toEqual(['session-b'])
    expect(h.controller.reference.getSnapshot()).toBeUndefined()

    await vi.advanceTimersByTimeAsync(500)
    const bound = await opening
    expect(bound?.sessionId).toBe('session-b')
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-b')
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toBe(0)
  })

  it('times out without creating a session, and a later open can still succeed', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-c', retainFailures: Number.MAX_SAFE_INTEGER })

    const first = h.controller.open()
    const second = h.controller.open()
    expect(second).toBe(first)

    for (let step = 0; step < 30; step += 1) await vi.advanceTimersByTimeAsync(500)
    await expect(first).resolves.toBeUndefined()
    expect(h.controller.reference.getSnapshot()).toBeUndefined()
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toBe(0)
    expect(h.state.retainCalls).toBeLessThanOrEqual(50)
    expect(h.state.refreshCalls).toBeLessThanOrEqual(25)
    expect(vi.getTimerCount()).toBe(0)

    h.state.retainFailures = 0
    const bound = await h.controller.open()
    expect(bound?.sessionId).toBe('session-c')
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-c')
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toBe(0)
  })

  it('dispose cancels a pending retry wait without leaking timers', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-d', retainFailures: Number.MAX_SAFE_INTEGER })

    const opening = h.controller.open()
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBe(1)
    h.controller.dispose()
    expect(vi.getTimerCount()).toBe(0)
    await expect(opening).resolves.toBeUndefined()
    expect(h.controller.reference.getSnapshot()).toBeUndefined()
  })
})
