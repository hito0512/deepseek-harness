// @vitest-environment jsdom
/** "Handover and new": old session writes §〇 first, then a fresh session is bound to the same domain. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ISessions, SessionBinding, SessionListState, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import {
  HANDOVER_PROMPT, createSceneChatController, handoverAndReopen, type ChatController,
} from '../src/client/mount.ts'

interface PromptCall {
  readonly text: string
  readonly mode: string
}

type FakeEventEntry = { readonly type: 'event'; readonly event: { readonly type: string; readonly seq: number } }
type FakeEventChange =
  | { readonly kind: 'replace'; readonly entries: readonly FakeEventEntry[] }
  | { readonly kind: 'append'; readonly entries: readonly FakeEventEntry[] }
interface FakeEventWindow {
  readonly entries: readonly FakeEventEntry[]
  readonly hasMore: boolean
  readonly revision: number
  readonly change: FakeEventChange
}

interface FakeSessionHandle {
  readonly sessionId: string
  readonly prompts: PromptCall[]
  readonly renames: string[]
  readonly binding: SessionBinding
  readonly promptResult: { ok: boolean; error?: { message: string } }
  setRunning: (running: boolean) => void
  appendTurnEnd: () => void
}

/** Build a fake scene chat harness over an in-memory sessions service. */
function harness(initial: { preferred?: string } = {}) {
  const sessions = new Map<string, FakeSessionHandle>()
  const state = {
    preferred: initial.preferred,
    lastBound: undefined as string | undefined,
    createCalls: 0,
    created: 0,
    bindCalls: [] as [string, string][],
    reloadCalls: 0,
    released: [] as string[],
  }

  const addSession = (sessionId: string): FakeSessionHandle => {
    const running = createSnapshotStore({ running: false })
    const eventSource = createSnapshotStore<FakeEventWindow>({
      entries: [],
      hasMore: false,
      revision: 0,
      change: { kind: 'replace', entries: [] },
    })
    const prompts: PromptCall[] = []
    const renames: string[] = []
    const promptResult: { ok: boolean; error?: { message: string } } = { ok: true }
    const session = {
      sessionId,
      getSnapshot: () => running.getSnapshot(),
      subscribe: (fn: () => void) => running.subscribe(fn),
      prompt: async (content: readonly { type: string; text?: string }[], mode: string) => {
        prompts.push({ text: content.map(part => part.text ?? '').join(''), mode })
        if (promptResult.ok) return { ok: true, value: { accepted: true } }
        return { ok: false, error: { code: 'E', message: promptResult.error?.message ?? 'failed' } }
      },
      rename: async (title: string) => {
        renames.push(title)
        return { ok: true, value: { title, seq: 1 } }
      },
    }
    const binding = {
      sessionId,
      session,
      eventSource: {
        getSnapshot: () => eventSource.getSnapshot(),
        subscribe: (fn: () => void) => eventSource.subscribe(fn),
      },
      ctx: {},
    } as unknown as SessionBinding
    const handle: FakeSessionHandle = {
      sessionId,
      prompts,
      renames,
      binding,
      promptResult,
      setRunning: (value: boolean) => { running.set({ running: value }) },
      appendTurnEnd: () => {
        const prev = eventSource.getSnapshot()
        const entry = { type: 'event' as const, event: { type: 'turn/end', seq: prev.revision + 1 } }
        eventSource.set({
          entries: [...prev.entries, entry],
          hasMore: false,
          revision: prev.revision + 1,
          change: { kind: 'append', entries: [entry] },
        })
      },
    }
    sessions.set(sessionId, handle)
    return handle
  }

  const list = createSnapshotStore<SessionListState>({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} })
  const service = {
    list,
    retain: (target: unknown): SessionReference => {
      const sessionId = String(target)
      const handle = sessions.get(sessionId)
      if (handle === undefined) throw new Error('unknown session')
      return {
        sessionId,
        binding: handle.binding,
        ready: Promise.resolve(handle.binding),
        release: () => { state.released.push(sessionId) },
      } as unknown as SessionReference
    },
    refresh: async (): Promise<void> => {},
    create: async (): Promise<string> => {
      state.createCalls += 1
      state.created += 1
      const id = `session-new-${state.created}`
      addSession(id)
      return id
    },
  } as unknown as ISessions
  const controller: ChatController = createSceneChatController({ sessions: service, onTurnEnd: () => {} }, {
    storageKey: 'test.scene-handover',
    persist: false,
    createOnOpen: false,
    preferred: () => state.preferred as never,
    bind: async () => {},
  })
  const bindDomain = async (sessionId: string, domain: string): Promise<void> => {
    state.bindCalls.push([sessionId, domain])
    state.lastBound = sessionId
  }
  const reloadScenes = async (): Promise<void> => {
    state.reloadCalls += 1
    state.preferred = state.lastBound
  }
  return { state, sessions, service, controller, addSession, bindDomain, reloadScenes }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('handoverAndReopen', () => {
  it('hands over through the old session, then attaches a fresh session in the same domain', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-old' })
    const old = h.addSession('session-old')
    await h.controller.open()
    const oldReference = h.controller.reference.getSnapshot()
    expect(oldReference?.sessionId).toBe('session-old')

    const run = handoverAndReopen('枢密院', {
      controller: h.controller,
      sessions: h.service,
      bindDomain: h.bindDomain,
      reloadScenes: h.reloadScenes,
      sessionTitle: '枢密院',
      timeoutMs: 60_000,
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(old.prompts).toEqual([{ text: HANDOVER_PROMPT, mode: 'queue' }])
    expect(h.state.createCalls).toBe(0)

    old.setRunning(true)
    old.setRunning(false)
    await run

    expect(h.state.createCalls).toBe(1)
    expect(h.state.bindCalls).toEqual([['session-new-1', '枢密院']])
    expect(h.state.reloadCalls).toBe(1)
    expect(h.state.released).toContain('session-old')
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-new-1')
    expect(h.controller.reference.getSnapshot()).not.toBe(oldReference)
    expect(h.sessions.get('session-new-1')?.renames).toEqual(['枢密院 · 交接后'])
    expect(h.controller.chat.getSnapshot()).toMatchObject({ messages: [], running: false, error: '' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('also completes when the old turn signals turn/end on the event feed', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-old' })
    const old = h.addSession('session-old')
    await h.controller.open()
    const run = handoverAndReopen('项目', {
      controller: h.controller,
      sessions: h.service,
      bindDomain: h.bindDomain,
      reloadScenes: h.reloadScenes,
    })
    await vi.advanceTimersByTimeAsync(0)
    old.appendTurnEnd()
    await run
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-new-1')
    expect(h.state.bindCalls).toEqual([['session-new-1', '项目']])
  })

  it('times out without creating a session and keeps the old reference attached', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-old' })
    const old = h.addSession('session-old')
    await h.controller.open()
    const run = handoverAndReopen('枢密院', {
      controller: h.controller,
      sessions: h.service,
      bindDomain: h.bindDomain,
      reloadScenes: h.reloadScenes,
      timeoutMs: 100,
    })
    const expectation = expect(run).rejects.toThrow('交接超时')
    await vi.advanceTimersByTimeAsync(0)
    expect(old.prompts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(100)
    await expectation
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toEqual([])
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-old')
    expect(h.state.released).not.toContain('session-old')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('aborts without creating a session when the handover prompt is rejected', async () => {
    vi.useFakeTimers()
    const h = harness({ preferred: 'session-old' })
    const old = h.addSession('session-old')
    old.promptResult.ok = false
    old.promptResult.error = { message: 'busy' }
    await h.controller.open()
    const run = handoverAndReopen('枢密院', {
      controller: h.controller,
      sessions: h.service,
      bindDomain: h.bindDomain,
      reloadScenes: h.reloadScenes,
    })
    const expectation = expect(run).rejects.toThrow('交接指令发送失败：busy')
    await vi.advanceTimersByTimeAsync(0)
    await expectation
    expect(h.state.createCalls).toBe(0)
    expect(h.state.bindCalls).toEqual([])
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-old')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('skips the handover step when no old session is attached and still opens a fresh one', async () => {
    vi.useFakeTimers()
    const h = harness()
    const run = handoverAndReopen('项目', {
      controller: h.controller,
      sessions: h.service,
      bindDomain: h.bindDomain,
      reloadScenes: h.reloadScenes,
    })
    await vi.advanceTimersByTimeAsync(0)
    await run
    expect(h.state.createCalls).toBe(1)
    expect(h.state.bindCalls).toEqual([['session-new-1', '项目']])
    expect(h.controller.reference.getSnapshot()?.sessionId).toBe('session-new-1')
    expect(h.state.released).toContain('session-new-1')
  })
})
