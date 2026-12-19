/** Scene workbench slot registration on the browser Context. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {
  ISessions, SessionBinding, SessionEventLikeEntry, SessionListState, SessionReference,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { PromptContentPart } from '@deepseek-ai/dsh-api-session-controller/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { CommandBoardView, SceneExecutor, SceneExecutorView, SceneView } from '@deepseek-ai/dsh-memory-remote'
import {
  parseActiveScene, persistActiveScene, restoreActiveScene,
} from './activeScene.ts'
import { SceneStrip, WorkbenchEntry, type WorkbenchSceneFace } from './WorkbenchEntry.tsx'
import { SceneExecutorSelect } from './SceneExecutorSelect.tsx'
import { WorkbenchConversation } from './SceneViews.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type WorkbenchKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Workbench panel copy. */
    workbench: WorkbenchKey
  }

  interface SlotMap {
    /** Standard conversation content rendered inside a workbench AI panel in the scene stage. */
    'workbench.conversation': { kind: 'single'; scope: 'session' }
  }
}

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** A workbench scene chat's own conversation. */
    workbenchChat: unknown
  }
}

/** One rendered row of a scene assistant conversation. */
export interface CommandChatMessage {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly text: string
}

/** Scene assistant state shared through a snapshot store. */
export interface CommandChatState {
  readonly messages: readonly CommandChatMessage[]
  readonly running: boolean
  /** True while a submitted prompt is waiting for acceptance. */
  readonly busy: boolean
  /** True while this chat is resolving or opening its Session. */
  readonly opening: boolean
  readonly error: string
}

type CommandSessionId = Awaited<ReturnType<ISessions['create']>>

/** Reactive face of one scene's AI panel: conversation and its retained session. */
export interface SceneChatBridge {
  readonly chat: SnapshotStore<CommandChatState>
  /** Retained session reference whose conversation the panel renders, once opened. */
  readonly reference: SnapshotStore<SessionReference | undefined>
  readonly send: (text: string, images?: readonly File[]) => Promise<boolean>
}

/** Configuration of one scene chat controller. */
export interface SceneChatOptions {
  readonly storageKey: string
  /** Whether the session id persists in localStorage across page loads. */
  readonly persist: boolean
  /** Title applied to a freshly created session. */
  readonly rename?: string
  /** Agent preset a freshly created session runs; omitted uses the deployment default. */
  readonly agentPreset?: string
  /** Session to use when no stored id exists (the domain's current holder). */
  readonly preferred?: () => CommandSessionId | undefined
  /** Whether opening may create and bind a fresh Session when none is available. Defaults to true. */
  readonly createOnOpen?: boolean
  /** Session-level binding step run after a session is opened. */
  readonly bind: (binding: SessionBinding) => Promise<void>
  /** Whether to run `bind` even when an existing session was reattached. */
  readonly bindAlways?: boolean
}

/** Browser-side services a scene chat controller depends on. */
export interface SceneChatControllerDeps {
  /** Sessions service used to retain, ready, and create the chat's session. */
  readonly sessions: ISessions
  /** Called after a chat turn ends so the workbench reloads shared scene data. */
  readonly onTurnEnd: () => void
}

/** Verbs of one scene chat controller. */
export interface ChatController extends SceneChatBridge {
  readonly open: (allowCreate?: boolean) => Promise<SessionBinding | undefined>
  /** Detach the current session and clear chat state so a later open() attaches the domain's new session. */
  readonly reset: () => void
  readonly dispose: () => void
}

/** Fixed instruction sent to the old scene session before starting a fresh one. */
export const HANDOVER_PROMPT = '【交接并新开】请立刻把当前会话的进度写进本域 §〇 交接：调用 memory_handover 工具，lastHandover 写一句话结论 + 关键文件路径，next 列下一步，blockers 列卡点；只写结论和路径，不要改其它文件，写完只回复“交接完成”。不要新建会话。'

/** Default wait budget for the old session's handover turn. */
export const HANDOVER_TIMEOUT_MS = 120_000

/** Dependencies of the “handover and start a fresh session” flow. */
export interface SceneHandoverDeps {
  /** Chat controller of the active domain; kept across the switch to the new session. */
  readonly controller: ChatController
  /** Sessions service used to create and retain the fresh session. */
  readonly sessions: ISessions
  /** Bind the fresh session to the same domain; rejects when the Host binding fails. */
  readonly bindDomain: (sessionId: CommandSessionId, domain: string) => Promise<void>
  /** Reload shared scenes so the controller's preferred() resolves the fresh session. */
  readonly reloadScenes: () => Promise<void>
  /** Scene title used to rename the fresh session; omitted skips renaming. */
  readonly sessionTitle?: string | undefined
  /** Handover turn wait budget; defaults to HANDOVER_TIMEOUT_MS. */
  readonly timeoutMs?: number | undefined
  /** Prompt sent to the old session; defaults to HANDOVER_PROMPT. */
  readonly prompt?: string | undefined
}

/** Wait for the handover turn to finish on the old session; resolves false on timeout. */
function waitForHandoverTurn(
  chat: SnapshotStore<CommandChatState>,
  reference: SessionReference,
  timeoutMs: number,
): { done: Promise<boolean>; cancel: () => void } {
  let finished = false
  let sawRunning = false
  let resolveDone: ((ok: boolean) => void) | undefined
  function finish(ok: boolean): void {
    if (finished) return
    finished = true
    clearTimeout(timer)
    stopChat()
    stopEvents()
    resolveDone?.(ok)
  }
  const done = new Promise<boolean>((resolve) => { resolveDone = resolve })
  const checkRunning = (): void => {
    if (chat.getSnapshot().running) sawRunning = true
    else if (sawRunning) finish(true)
  }
  const stopChat = chat.subscribe(checkRunning)
  const stopEvents = reference.binding.eventSource.subscribe(() => {
    const change = reference.binding.eventSource.getSnapshot().change
    if (change.kind === 'append' && change.entries.some(entry => entry.event.type === 'turn/end')) finish(true)
  })
  const timer = setTimeout(() => { finish(false) }, timeoutMs)
  checkRunning()
  return { done, cancel: () => { finish(false) } }
}

/**
 * Ask the old bound session to write its §〇 handoff, then create a fresh
 * session, bind it to the same domain, and swap the controller onto it.
 * A failed or timed-out handover aborts before any session is created.
 * @param domain - Active memory domain id.
 * @param deps - Controller, session service, binding, and reload callbacks.
 * @returns Resolves after the controller is attached to the fresh session.
 */
export async function handoverAndReopen(domain: string, deps: SceneHandoverDeps): Promise<void> {
  if (domain === '') throw new Error('workbench: 没有当前场景，无法交接并新开')
  const controller = deps.controller
  const timeoutMs = deps.timeoutMs ?? HANDOVER_TIMEOUT_MS

  const opened = await controller.open()
  const oldReference = controller.reference.getSnapshot()
  if (opened !== undefined && oldReference !== undefined) {
    const turn = waitForHandoverTurn(controller.chat, oldReference, timeoutMs)
    try {
      const result = await oldReference.binding.session.prompt(
        [{ type: 'text', text: deps.prompt ?? HANDOVER_PROMPT }],
        'queue',
      )
      if (!result.ok) throw new Error(`交接指令发送失败：${result.error.message}`)
      const completed = await turn.done
      if (!completed) throw new Error('交接超时：旧会话没有在限定时间内完成交接')
    } catch (error: unknown) {
      turn.cancel()
      throw error instanceof Error ? error : new Error(String(error))
    }
  }

  const createdId = await deps.sessions.create({})
  const fresh = deps.sessions.retain(createdId, { source: 'workbenchChat', facets: { conversation: true } })
  try {
    await fresh.ready
    await deps.bindDomain(createdId, domain)
    if (deps.sessionTitle !== undefined && deps.sessionTitle !== '') {
      try {
        await fresh.binding.session.rename(`${deps.sessionTitle} · 交接后`)
      } catch (error: unknown) {
        console.warn('workbench: renaming the fresh scene session failed', error)
      }
    }
    await deps.reloadScenes()
    controller.reset()
    const reopened = await controller.open()
    if (reopened === undefined) throw new Error('workbench: 新会话未能挂载到场景')
  } finally {
    fresh.release()
  }
}

/** Total wait budget for reopening a scene chat's bound session (list hold plus retries). */
const SCENE_OPEN_TIMEOUT_MS = 12_000
/** Short delay before retrying a transient ready or catalog failure. */
const SCENE_OPEN_RETRY_DELAY_MS = 400
/** Hard cap on retain/ready attempts after the sessions list is ready. */
const SCENE_OPEN_MAX_ATTEMPTS = 5

/**
 * The scene the header strip selects and the blank-home stage renders.
 * Shared through a snapshot store so the strip (header seat) and the stage
 * (hero seat) always agree without main-panel navigation.
 */
export interface ActiveScene {
  /** Memory domain id; empty means no domain scene. */
  domain: string
}

/**
 * Remote data the header strip and the scene stage read reactively —
 * `scenes()` / `notices()` resolve after mount, so components subscribe
 * instead of taking static props.
 */
export interface SharedMemory {
  scenes: readonly SceneView[]
  notices: string
  /** Real shared-layer data for the command domain's panels. */
  board: CommandBoardView
  error: string
}

/** Required browser services: slots, locale, layout, sessions, and workspace navigation; the typed remotes are injected in scope below. */
export const inject = ['slots', 'locale', 'layout', 'sessions', 'uiWorkspace']

/** Join the text blocks of one model-facing content array. */
function textOf(content: readonly { readonly type: string; readonly text?: unknown }[]): string {
  const parts: string[] = []
  for (const block of content) {
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
  }
  return parts.join('\n')
}

/** Reduce a Session event window to the assistant conversation's user and assistant rows. */
function chatMessagesFrom(entries: readonly SessionEventLikeEntry[]): readonly CommandChatMessage[] {
  const rows: CommandChatMessage[] = []
  for (const entry of entries) {
    const event = entry.event
    if (event.type === 'user/message') {
      if (event.data.source.kind !== 'user') continue
      const text = textOf(event.data.content)
      const images = event.data.content.filter(block => block.type === 'image').length
      const shown = images === 0 ? text : text === '' ? `[图片 ×${images}]` : `${text}\n[图片 ×${images}]`
      if (shown !== '') rows.push({ id: `user-${event.seq}`, role: 'user', text: shown })
      continue
    }
    if (event.type === 'assistant/message') {
      const text = textOf(event.data.message.content)
      if (text !== '') rows.push({ id: `assistant-${event.seq}`, role: 'assistant', text })
    }
  }
  return rows
}

/** Image MIME types the workbench composer accepts for pasted scene-chat images. */
export type SceneImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'

/**
 * Narrow a browser-declared MIME to an image type the Host attachment store accepts.
 * @param value - Value to classify.
 * @returns The computed result.
 */
export function sceneImageMediaType(value: string): SceneImageMediaType | undefined {
  switch (value) {
    case 'image/png':
    case 'image/jpeg':
    case 'image/webp':
    case 'image/gif':
      return value
    default:
      return undefined
  }
}

/** Native canonical base64 of one browser image (FileReader data-URL encode). */
function base64ImageOf(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = reader.result as string
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.onerror = () => {
      reject(reader.error ?? new Error('workbench: image read failed'))
    }
    reader.readAsDataURL(file)
  })
}

/**
 * Build one scene chat controller: its conversation store, its model
 * store, and the session-open / prompt / select verbs behind them.
 * @param deps - Sessions service and turn-end callback the controller drives.
 * @param options - Per-chat configuration.
 * @returns the controller.
 */
export function createSceneChatController(deps: SceneChatControllerDeps, options: SceneChatOptions): ChatController {
  const chat = createSnapshotStore<CommandChatState>({ messages: [], running: false, busy: false, opening: false, error: '' })
  const referenceStore = createSnapshotStore<SessionReference | undefined>(undefined)
  let reference: SessionReference | undefined
  let binding: SessionBinding | undefined
  let openingPromise: Promise<SessionBinding | undefined> | undefined
  let stopChat: (() => void) | undefined
  let disposed = false
  let cancelWait: (() => void) | undefined

  /** Whether dispose has run; read through a call so async continuations see the latest state. */
  const isDisposed = (): boolean => disposed

  /** Subscribe the chat store to the retained session's event feed and lifecycle. */
  const attachChat = (ref: SessionReference, bound: SessionBinding): void => {
    reference = ref
    binding = bound
    referenceStore.set(ref)
    const sync = (): void => {
      chat.set({
        ...chat.getSnapshot(),
        messages: chatMessagesFrom(bound.eventSource.getSnapshot().entries),
        running: bound.session.getSnapshot().running,
      })
    }
    const stopEvents = bound.eventSource.subscribe(() => {
      const change = bound.eventSource.getSnapshot().change
      sync()
      if (change.kind === 'append' && change.entries.some(entry => entry.event.type === 'turn/end')) deps.onTurnEnd()
    })
    const stopSession = bound.session.subscribe(sync)
    stopChat = (): void => {
      stopEvents()
      stopSession()
    }
    sync()
  }

  /** Resolve once the sessions list reports phase `ready`; false on timeout or disposal. */
  const waitForListReady = (timeoutMs: number): Promise<boolean> => new Promise((resolve) => {
    if (isDisposed()) { resolve(false); return }
    const list = deps.sessions.list
    if (list.getSnapshot().phase === 'ready') { resolve(true); return }
    let finished = false
    function finish(ready: boolean): void {
      if (finished) return
      finished = true
      clearTimeout(timer)
      unsubscribe()
      cancelWait = undefined
      resolve(ready)
    }
    const unsubscribe = list.subscribe(() => {
      if (list.getSnapshot().phase === 'ready') finish(true)
    })
    const timer = setTimeout(() => { finish(false) }, Math.max(0, timeoutMs))
    cancelWait = () => { finish(false) }
  })

  /** Delay one retry; resolves false when the controller is disposed mid-wait. */
  const waitDelay = (delayMs: number): Promise<boolean> => new Promise((resolve) => {
    if (isDisposed()) { resolve(false); return }
    let finished = false
    const timer = setTimeout(() => {
      if (finished) return
      finished = true
      cancelWait = undefined
      resolve(true)
    }, delayMs)
    cancelWait = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      cancelWait = undefined
      resolve(false)
    }
  })

  /** Configured session id for this chat: persisted storage first, then the live scene binding. */
  const targetSessionId = (): CommandSessionId | undefined => {
    if (options.persist) {
      try {
        const stored = globalThis.localStorage.getItem(options.storageKey)
        if (typeof stored === 'string' && stored !== '') return stored as CommandSessionId
      } catch (error: unknown) {
        // Storage is optional: without it the console still talks to a session for this page load.
        void error
      }
    }
    return options.preferred?.()
  }

  /**
   * Retain and ready one existing session. A catalog miss may refresh the
   * sessions list once; a failed `ready` releases the reference so the caller
   * can retry later.
   */
  const retainReady = async (
    sessionId: CommandSessionId,
    allowRefresh: boolean,
  ): Promise<{ ref: SessionReference | undefined; refreshed: boolean }> => {
    const retain = (): SessionReference =>
      deps.sessions.retain(sessionId, { source: 'workbenchChat', facets: { conversation: true } })
    let candidate: SessionReference | undefined
    let refreshed = false
    try {
      candidate = retain()
    } catch (error: unknown) {
      // Not catalogued yet: refresh the list once per open attempt before retrying.
      void error
      if (!allowRefresh) return { ref: undefined, refreshed }
      refreshed = true
      try {
        await deps.sessions.refresh()
        candidate = retain()
      } catch (retryError: unknown) {
        void retryError
        return { ref: undefined, refreshed }
      }
    }
    try {
      await candidate.ready
      return { ref: candidate, refreshed }
    } catch (error: unknown) {
      // A transient open failure: release this reference and let the caller retry later.
      void error
      candidate.release()
      return { ref: undefined, refreshed }
    }
  }

  /**
   * Open, retain, and subscribe this chat's session. With `allowCreate`
   * false (scene panels), wait for the sessions list to become `ready`
   * without polling, then retain the preferred Session and retry a transient
   * `ready` failure a bounded number of times within the overall timeout;
   * this path never creates or rebinds a Session. Sending a message calls
   * this with creation allowed.
   */
  const open = (allowCreate = options.createOnOpen ?? true): Promise<SessionBinding | undefined> => {
    if (binding !== undefined) return Promise.resolve(binding)
    if (openingPromise !== undefined) return openingPromise
    chat.set({ ...chat.getSnapshot(), opening: true })
    const attempt = (async (): Promise<SessionBinding | undefined> => {
      let ref: SessionReference | undefined
      if (allowCreate) {
        const sessionId = targetSessionId()
        if (sessionId !== undefined) ref = (await retainReady(sessionId, true)).ref
      } else {
        const deadline = Date.now() + SCENE_OPEN_TIMEOUT_MS
        if (deps.sessions.list.getSnapshot().phase !== 'ready') {
          const ready = await waitForListReady(deadline - Date.now())
          if (!ready || isDisposed()) return undefined
        }
        let refreshed = false
        for (let attempt = 0; attempt < SCENE_OPEN_MAX_ATTEMPTS; attempt += 1) {
          if (isDisposed()) return undefined
          // Re-read each attempt: shared.scenes() may arrive slightly after the list becomes ready.
          const sessionId = targetSessionId()
          if (sessionId === undefined) break
          const outcome = await retainReady(sessionId, !refreshed)
          refreshed = refreshed || outcome.refreshed
          if (outcome.ref !== undefined) {
            if (isDisposed()) { outcome.ref.release(); return undefined }
            ref = outcome.ref
            break
          }
          if (attempt + 1 >= SCENE_OPEN_MAX_ATTEMPTS) break
          const remaining = deadline - Date.now()
          if (remaining <= 0) break
          const proceed = await waitDelay(Math.min(SCENE_OPEN_RETRY_DELAY_MS, remaining))
          if (!proceed) return undefined
        }
      }
      let created = false
      if (ref === undefined) {
        if (!allowCreate) return undefined
        const createdId = await deps.sessions.create(
          options.agentPreset === undefined ? {} : { agentPreset: options.agentPreset },
        )
        const fresh = deps.sessions.retain(createdId, { source: 'workbenchChat', facets: { conversation: true } })
        try {
          await fresh.ready
        } catch (error: unknown) {
          fresh.release()
          throw error
        }
        ref = fresh
        created = true
        if (options.rename !== undefined) {
          try {
            await ref.binding.session.rename(options.rename)
          } catch (error: unknown) {
            console.warn('workbench: renaming the scene session failed', error)
          }
        }
      }
      if (isDisposed()) { ref.release(); return undefined }
      const bound = ref.binding
      if (created || options.bindAlways === true) {
        try {
          await options.bind(bound)
        } catch (error: unknown) {
          console.warn('workbench: binding the scene domain failed', error)
        }
      }
      if (options.persist) {
        try {
          globalThis.localStorage.setItem(options.storageKey, bound.sessionId)
        } catch (error: unknown) {
          // Session persistence is best effort; a reload without storage opens a new session.
          void error
        }
      }
      attachChat(ref, bound)
      return bound
    })()
    openingPromise = attempt
    const settle = (): void => {
      if (openingPromise === attempt) openingPromise = undefined
      chat.set({ ...chat.getSnapshot(), opening: false })
    }
    attempt.then(settle, settle)
    return attempt
  }

  /** Send one message (text and optional pasted images) to this chat's session. */
  const send = async (text: string, images?: readonly File[]): Promise<boolean> => {
    const contentText = text.trim()
    const imageFiles = images ?? []
    if (contentText === '' && imageFiles.length === 0) return false
    chat.set({ ...chat.getSnapshot(), error: '', busy: true })
    try {
      const bound = await open(true)
      if (bound === undefined) throw new Error('workbench: scene session unavailable')
      const content: PromptContentPart[] = []
      if (contentText !== '') content.push({ type: 'text', text: contentText })
      for (const file of imageFiles) {
        const mediaType = sceneImageMediaType(file.type)
        if (mediaType === undefined) throw new Error(`unsupported image media type: ${file.type || '(empty)'}`)
        content.push({
          type: 'image',
          mediaType,
          data: await base64ImageOf(file),
          ...(file.name === '' ? {} : { name: file.name }),
        })
      }
      const result = await bound.session.prompt(content, 'queue')
      if (!result.ok) {
        chat.set({ ...chat.getSnapshot(), error: result.error.message })
        return false
      }
      return true
    } catch (error: unknown) {
      chat.set({
        ...chat.getSnapshot(),
        error: error instanceof Error ? error.message : String(error),
      })
      return false
    } finally {
      chat.set({ ...chat.getSnapshot(), busy: false })
    }
  }

  /** Detach the current session and clear conversation state so open() attaches a fresh session. */
  const reset = (): void => {
    cancelWait?.()
    cancelWait = undefined
    stopChat?.()
    stopChat = undefined
    referenceStore.set(undefined)
    reference?.release()
    reference = undefined
    binding = undefined
    openingPromise = undefined
    chat.set({ messages: [], running: false, busy: false, opening: false, error: '' })
  }

  /** Release this chat's session reference, subscriptions, and any pending retry wait. */
  const dispose = (): void => {
    disposed = true
    cancelWait?.()
    cancelWait = undefined
    stopChat?.()
    stopChat = undefined
    referenceStore.set(undefined)
    reference?.release()
    reference = undefined
    binding = undefined
    openingPromise = undefined
  }

  return { chat, reference: referenceStore, open, send, reset, dispose }
}

/**
 * Whether a scene has no usable bound session and should provision a fresh
 * one for its chat panel: the scene declares no session id, or the session
 * list is ready and that id is absent from the catalog. A pending list or a
 * live-but-unopenable session returns false so a transient failure never
 * steals an existing binding.
 * @param scenes - Live scene snapshots from `memory.scenes()`.
 * @param domain - Domain being opened.
 * @param list - Current sessions catalog snapshot.
 * @returns True when a fresh bound session should be created for the scene.
 */
export function needsSceneSession(scenes: readonly SceneView[], domain: string, list: SessionListState): boolean {
  if (list.phase !== 'ready') return false
  const scene = scenes.find(item => item.domain === domain)
  const sessionId = scene?.sessionId ?? ''
  if (sessionId === '') return true
  return !Object.hasOwn(list.byId, sessionId)
}

/**
 * Register the scene workbench: the header scene strip in the conversation
 * header's leading seat and the scene stage in the hero seat. Every domain —
 * including command, 项目, and memory — is a Host `memory.scenes()` domain;
 * data comes from the Host remote, never from local files.
 * @param ctx - Client Context carrying slots, locale, and remotes.
 */
export function registerWorkbenchUi(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'client-ui-workbench: dictionaries')

  ctx.inject(['remote', 'remote.memory', 'sessions'], (scope) => {
    /** Scene selection shared by the header strip and the stage. */
    const active = createSnapshotStore<ActiveScene>({ domain: '' })
    /** Whether the hero seat currently wraps the blank standalone home. */
    const heroFlag = createSnapshotStore(false)
    /** Empty command board until the Host RPC resolves. */
    const emptyBoard: CommandBoardView = { dispatches: [], inbox: [], pending: [] }
    /** Remote data the strip and stages read reactively. */
    const shared = createSnapshotStore<SharedMemory>({ scenes: [], notices: '', board: emptyBoard, error: '' })
    /** Restore the persisted scene exactly once, after the first successful scenes load. */
    let restoredActive = false
    const tryRestoreActive = (): void => {
      if (restoredActive) return
      restoredActive = true
      let raw: string | null = null
      try {
        raw = globalThis.localStorage.getItem('dsh.client.workbench.active-scene')
      } catch {
        return
      }
      const domains = shared.getSnapshot().scenes.map(scene => scene.domain)
      const saved = parseActiveScene(raw)
      const target = restoreActiveScene(saved, domains)
      if (target.domain !== '') openScene(target.domain)
      else if (saved.domain !== '') persistActiveScene({ domain: '' })
    }
    const load = (): Promise<void> => Promise.all([
      scope.remote.memory.scenes(),
      scope.remote.memory.notices(),
      scope.remote.memory.commandBoard(),
    ]).then(
      ([scenes, notices, board]) => {
        if (!scenes.ok) {
          shared.set({ scenes: [], notices: '', board: emptyBoard, error: scenes.error.message })
          return
        }
        if (!notices.ok) {
          shared.set({ scenes: scenes.value, notices: '', board: emptyBoard, error: notices.error.message })
          tryRestoreActive()
          return
        }
        if (!board.ok) {
          shared.set({ scenes: scenes.value, notices: notices.value.text, board: emptyBoard, error: board.error.message })
          tryRestoreActive()
          return
        }
        shared.set({ scenes: scenes.value, notices: notices.value.text, board: board.value, error: '' })
        tryRestoreActive()
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        shared.set({ scenes: [], notices: '', board: emptyBoard, error: message })
      },
    )

    /** Confirm one duty-card task through the owner-only Host RPC, then reload scenes. */
    const confirmTask = async (domain: string, id: string): Promise<boolean> => {
      try {
        const result = await scope.remote.memory.confirmTask(domain, id)
        if (!result.ok) {
          shared.set({ ...shared.getSnapshot(), error: result.error.message })
          return false
        }
        void load()
        return true
      } catch (error: unknown) {
        shared.set({
          ...shared.getSnapshot(),
          error: error instanceof Error ? error.message : String(error),
        })
        return false
      }
    }

    /** Read a scene's executor choice through the owner-only Host RPC. */
    const readSceneExecutor = async (domain: string): Promise<SceneExecutorView> => {
      const result = await scope.remote.memory.sceneExecutor(domain)
      if (!result.ok) throw new Error(result.error.message)
      return result.value
    }

    /** Persist a scene's executor choice through the owner-only Host RPC. */
    const writeSceneExecutor = async (domain: string, executor: SceneExecutor): Promise<SceneExecutorView> => {
      const result = await scope.remote.memory.setSceneExecutor(domain, executor)
      if (!result.ok) throw new Error(result.error.message)
      return result.value
    }

    /** One chat controller per memory-domain scene, created on first open. */
    const sceneChats = new Map<string, ChatController>()
    const ensureSceneChat = (domain: string): ChatController => {
      let controller = sceneChats.get(domain)
      if (controller === undefined) {
        controller = createSceneChatController({
          sessions: scope.sessions,
          onTurnEnd: () => { void load() },
        }, {
          storageKey: `dsh.client.workbench.scene-chat.${domain}`,
          persist: false,
          createOnOpen: false,
          preferred: () => {
            const scene = shared.getSnapshot().scenes.find(item => item.domain === domain)
            const id = scene?.sessionId
            return id !== undefined && id !== '' ? id as CommandSessionId : undefined
          },
          bind: async (sessionBinding) => {
            try {
              const bound = await scope.remote.memory.bindDomain(sessionBinding.sessionId, domain)
              if (!bound.ok) console.warn('workbench: binding the scene domain failed', bound.error.message)
              else void load()
            } catch (error: unknown) {
              console.warn('workbench: binding the scene domain failed', error)
            }
          },
        })
        sceneChats.set(domain, controller)
      }
      return controller
    }

    /** Bridge for the stage to read one scene chat's stores and verbs. */
    const sceneChat = (domain: string): SceneChatBridge | undefined => {
      const controller = sceneChats.get(domain)
      if (controller === undefined) return undefined
      return {
        chat: controller.chat,
        reference: controller.reference,
        send: controller.send,
      }
    }

    /**
     * Open a scene: the stage switches in place and its AI chat opens lazily.
     * When no usable bound session exists (an empty or dead binding), create
     * and bind a fresh one so the panel always uses the shared conversation
     * composer like every other scene.
     */
    const openScene = (domain: string): void => {
      active.set({ domain })
      persistActiveScene({ domain })
      const controller = ensureSceneChat(domain)
      void (async () => {
        const opened = await controller.open()
        if (opened !== undefined) return
        if (!needsSceneSession(shared.getSnapshot().scenes, domain, scope.sessions.list.getSnapshot())) return
        await controller.open(true)
      })().catch((error: unknown) => {
        controller.chat.set({
          ...controller.chat.getSnapshot(),
          error: error instanceof Error ? error.message : String(error),
        })
      })
    }

    /** Leave an open Session for the blank home where the scene stage renders. */
    const showHome = (): void => {
      if (!heroFlag.getSnapshot()) scope.uiWorkspace.startSession()
    }

    /** Back to the Home scene: reset the strip and return to the conversation. */
    const goHome = (): void => {
      active.set({ domain: '' })
      persistActiveScene({ domain: '' })
      showHome()
    }

    /** Scene strip click inside an open Session: show the stage on the blank home. */
    const showScene = (domain: string): void => {
      openScene(domain)
      showHome()
    }

    /** Serializes the header strip's handover-and-new action. */
    let handoverPending = false
    /**
     * Ask the old session to write its §〇 handover, then bind a fresh session
     * to the same domain and show it in the scene chat. Errors land in the
     * shared infobar without creating a session.
     */
    const handoverAndNew = async (): Promise<void> => {
      const domain = active.getSnapshot().domain
      if (domain === '' || handoverPending) return
      handoverPending = true
      const controller = ensureSceneChat(domain)
      try {
        const scene = shared.getSnapshot().scenes.find(item => item.domain === domain)
        await handoverAndReopen(domain, {
          controller,
          sessions: scope.sessions,
          bindDomain: async (sessionId, target) => {
            const bound = await scope.remote.memory.bindDomain(sessionId, target)
            if (!bound.ok) throw new Error(bound.error.message)
          },
          reloadScenes: load,
          sessionTitle: scene?.title,
        })
        shared.set({ ...shared.getSnapshot(), error: '' })
      } catch (error: unknown) {
        shared.set({
          ...shared.getSnapshot(),
          error: error instanceof Error ? error.message : String(error),
        })
      } finally {
        handoverPending = false
      }
    }

    /** Face shared by the header strip and the stage. */
    const face = (): WorkbenchSceneFace => ({
      shared,
      active,
      heroFlag,
      sceneChat,
      onHome: goHome,
      onOpenScene: showScene,
      confirmTask,
      handoverAndNew,
    })

    scope.slots.inject('conversation.header.leading', () => scope.slots.register({
      name: 'conversation.header.leading',
      locale: NS,
      inject: face,
    }, SceneStrip))

    scope.slots.inject('conversation.hero.frame', () => scope.slots.register({
      name: 'conversation.hero.frame',
      id: 'workbench-scene-stage',
      locale: NS,
      inject: face,
      children: { 'workbench.conversation': { kind: 'single', scope: 'session' } },
    }, WorkbenchEntry))
    scope.slots.inject('workbench.conversation', () => scope.slots.register({
      name: 'workbench.conversation',
    }, WorkbenchConversation))

    scope.slots.inject('conversation.input.right', () => scope.slots.register({
      name: 'conversation.input.right',
      id: 'workbench-scene-executor',
      locale: NS,
      inject: () => ({ shared, readSceneExecutor, writeSceneExecutor }),
    }, SceneExecutorSelect))

    scope.effect(() => () => {
      for (const controller of sceneChats.values()) controller.dispose()
      sceneChats.clear()
    }, 'client-ui-workbench: scene chat sessions')

    void load()
  })
}
