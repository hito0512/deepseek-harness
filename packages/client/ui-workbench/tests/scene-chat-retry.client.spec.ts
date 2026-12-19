// @vitest-environment jsdom
/** Scene chat waits for the sessions list event-driven, then opens the bound session without creating one. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ISessions, SessionBinding, SessionListState, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import { createSceneChatController, needsSceneSession, type ChatController } from '../src/client/mount.ts'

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
function harness(initial: {
  preferred?: string
  phase?: 'pending' | 'ready'
  retainFailures?: number
  readyFailures?: number
} = {}) {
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
  const list = createSnapshotStore<SessionListState>({
    ids: [], byId: {}, phase: initial.phase ?? 'pending', projectionsBySession: {},
  })
  let subscribers = 0
  const trackedList: ObservableSnapshot<SessionListState> = {
    getSnapshot: () => list.getSnapshot(),
    subscribe: (fn: () => void) => {
      subscribers += 1
      const unsubscribe = list.subscribe(fn)
      let active = true
      return () => {
        if (!active) return
        active = false
        subscribers -= 1
        unsubscribe()
      }
    },
  }
  const sessions = {
    list: trackedList,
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
  return { state, controller, list, activeSubscribers: () => subscribers }
}

afterEach(() => {
  vi.useRealTimers()
})

/** Minimal scene row carrying the binding field needsSceneSession reads. */
function sceneRow(domain: string, sessionId: string): SceneView {
  return {
    domain, title: domain, state: 'ok', sessionId, fingerprint: '', handoffAgeMs: null,
    duties: [], boundaries: '', handoff: null, tasks: [], projects: [], inbox: [],
  }
}

function listState(phase: 'pending' | 'ready', ids: string[]): SessionListState {
  const byId = Object.fromEntries(ids.map(id => [id, {}]))
  return { ids: ids as never, byId: byId as never, phase, projectionsBySession: {} }
}

describe('needsSceneSession', () => {
  it('requests a fresh bound session for an unbound or missing-binding scene once the list is ready', () => {
    expect(needsSceneSession([sceneRow('项目', '')], '项目', listState('ready', []))).toBe(true)
    expect(needsSceneSession([sceneRow('command', 'session-gone')], 'command', listState('ready', ['session-other']))).toBe(true)
    expect(needsSceneSession([sceneRow('command', 'session-live')], 'command', listState('ready', ['session-live']))).toBe(false)
    expect(needsSceneSession([sceneRow('项目', '')], '项目', listState('pending', []))).toBe(false)
  })
})

describe('scene chat controller reopen', () => {
  it('attaches immediately when the sessions list moves from pending to ready', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-a', phase: 'pending' })

    const opening = h.controller.open()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.controller.chat.getSnapshot().opening).toBe(true)
    expect(h.state.retainCalls).toBe(0)
    expect(h.state.refreshCalls).toBe(0)
    expect(h.activeSubscribers()).toBe(1)

    h.list.set({ ...h.list.getSnapshot(), phase: 'ready', ids: ['session-a' as never] })
    const bound = await opening
    expect(bound?.sessionId).toBe('session-a')
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-a')
    expect(h.controller.chat.getSnapshot().opening).toBe(false)
    expect(h.state.retainCalls).toBe(1)
    expect(h.state.refreshCalls).toBe(0)
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toBe(0)
    expect(h.activeSubscribers()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases the reference and retries after a short delay when ready fails transiently', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-b', phase: 'ready', readyFailures: 1 })

    const opening = h.controller.open()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.state.released).toEqual(['session-b'])
    expect(h.state.retainCalls).toBe(1)
    expect(h.controller.reference.getSnapshot()).toBeUndefined()
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(400)
    const bound = await opening
    expect(bound?.sessionId).toBe('session-b')
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-b')
    expect(h.state.retainCalls).toBe(2)
    expect(h.state.refreshCalls).toBe(0)
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('refreshes the sessions list at most once while retrying a missing catalog row', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-e', phase: 'ready', retainFailures: Number.MAX_SAFE_INTEGER })

    const opening = h.controller.open()
    for (let step = 0; step < 10; step += 1) await vi.advanceTimersByTimeAsync(400)
    await expect(opening).resolves.toBeUndefined()
    expect(h.state.refreshCalls).toBe(1)
    expect(h.state.retainCalls).toBe(6)
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toBe(0)
    expect(h.controller.reference.getSnapshot()).toBeUndefined()
    expect(h.controller.chat.getSnapshot().opening).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('times out to undefined without creating a session, and a later open can still succeed', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-c', phase: 'pending' })

    const first = h.controller.open()
    const second = h.controller.open()
    expect(second).toBe(first)
    expect(h.controller.chat.getSnapshot().opening).toBe(true)

    await vi.advanceTimersByTimeAsync(12_000)
    await expect(first).resolves.toBeUndefined()
    expect(h.controller.reference.getSnapshot()).toBeUndefined()
    expect(h.controller.chat.getSnapshot().opening).toBe(false)
    expect(h.state.retainCalls).toBe(0)
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toBe(0)
    expect(h.activeSubscribers()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)

    h.list.set({ ...h.list.getSnapshot(), phase: 'ready', ids: ['session-c' as never] })
    const bound = await h.controller.open()
    expect(bound?.sessionId).toBe('session-c')
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-c')
    expect(h.state.retainCalls).toBe(1)
    expect(h.state.refreshCalls).toBe(0)
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toBe(0)
  })

  it('dispose cancels the list subscription and timeout without leaking', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-d', phase: 'pending' })

    const opening = h.controller.open()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.activeSubscribers()).toBe(1)
    expect(vi.getTimerCount()).toBe(1)
    h.controller.dispose()
    expect(h.activeSubscribers()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    await expect(opening).resolves.toBeUndefined()
    expect(h.controller.reference.getSnapshot()).toBeUndefined()
  })
})
