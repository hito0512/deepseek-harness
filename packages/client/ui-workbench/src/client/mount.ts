/** Scene workbench slot registration on the browser Context. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {
  ISessions, SessionBinding, SessionEventLikeEntry, SessionReference,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { CommandBoardView, SceneView } from '@deepseek-ai/dsh-memory-remote'
import { WorkbenchPage, type WorkbenchInjected } from './WorkbenchPage.tsx'
import { SceneStrip, WorkbenchEntry, type WorkbenchSceneFace } from './WorkbenchEntry.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type WorkbenchKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Workbench panel copy. */
    workbench: WorkbenchKey
  }
}

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** The workbench command console's own conversation. */
    workbenchChat: unknown
  }
}

/** Main-panel id that owns the workbench view. */
const PANEL_ID = 'workbench' as MainPanelId

/** Persisted id of the command console's own assistant session. */
const COMMAND_SESSION_KEY = 'dsh.client.workbench.command-chat'

/** One rendered row of the command console assistant conversation. */
export interface CommandChatMessage {
  readonly id: string
  readonly role: 'user' | 'assistant'
  readonly text: string
}

/** Command console assistant state shared through a snapshot store. */
export interface CommandChatState {
  readonly messages: readonly CommandChatMessage[]
  readonly running: boolean
  /** True while a submitted prompt is waiting for acceptance. */
  readonly busy: boolean
  readonly error: string
}

/** One provider's models offered for the command console session. */
export interface CommandModelGroup {
  readonly id: string
  readonly name: string
  readonly models: readonly { readonly id: string; readonly name: string }[]
}

/** Model catalog and current selection for the command console session. */
export interface CommandModelState {
  readonly groups: readonly CommandModelGroup[]
  readonly current: { readonly provider: string; readonly model: string } | null
  readonly status: 'idle' | 'loading' | 'ready' | 'selecting' | 'error'
  readonly error: string
}

type CommandSessionId = Awaited<ReturnType<ISessions['create']>>

/** Built-in view shown instead of a memory domain; empty means the domain launcher. */
export type BuiltinView = 'command' | 'planning' | 'memory'

/**
 * The scene the header strip selects and the blank-home stage renders.
 * Shared through a snapshot store so the strip (header seat) and the stage
 * (hero seat) always agree without main-panel navigation.
 */
export interface ActiveScene {
  /** Memory domain id; empty means no domain scene. */
  domain: string
  /** Built-in view id; takes precedence over `domain` while set. */
  view: BuiltinView | ''
}

/** Shared workbench state: remote snapshot plus the scene the main panel last selected. */
interface WorkbenchState {
  scenes: readonly SceneView[]
  notices: string
  error: string
  selectedDomain: string
  /** Built-in view id; takes precedence over `selectedDomain` while set. */
  view: BuiltinView | ''
}

/**
 * Remote data the header strip and the built-in stages read reactively —
 * `scenes()` / `notices()` resolve after mount, so components subscribe
 * instead of taking static props.
 */
export interface SharedMemory {
  scenes: readonly SceneView[]
  notices: string
  /** Real shared-layer data for the command console's panels. */
  board: CommandBoardView
  error: string
}

/** Required browser services: slots, locale, layout, sessions, and model directories; the typed remotes are injected in scope below. */
export const inject = ['slots', 'locale', 'layout', 'sessions', 'modelDirectories']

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
      if (text !== '') rows.push({ id: `user-${event.seq}`, role: 'user', text })
      continue
    }
    if (event.type === 'assistant/message') {
      const text = textOf(event.data.message.content)
      if (text !== '') rows.push({ id: `assistant-${event.seq}`, role: 'assistant', text })
    }
  }
  return rows
}

/**
 * Register the scene workbench: the header scene strip in the conversation
 * header's leading seat, the blank-home stage in the hero seat, and the
 * full-window main panel for when a Session is open. Data comes from the
 * Host `memory` remote, never from local files.
 * @param ctx - Client Context carrying slots, locale, and remotes.
 */
export function registerWorkbenchUi(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'client-ui-workbench: dictionaries')

  ctx.inject(['remote', 'remote.memory', 'sessions', 'modelDirectories'], (scope) => {
    const data = createSnapshotStore<WorkbenchState>({
      scenes: [], notices: '', error: '', selectedDomain: '', view: '',
    })
    /** Scene selection shared by the header strip and the blank-home stage. */
    const active = createSnapshotStore<ActiveScene>({ domain: '', view: '' })
    /** Whether the hero seat currently wraps the blank standalone home. */
    const heroFlag = createSnapshotStore(false)
    /** Remote scenes/notices the strip and stages read reactively. */
    const emptyBoard: CommandBoardView = { dispatches: [], inbox: [], pending: [] }
    const shared = createSnapshotStore<SharedMemory>({ scenes: [], notices: '', board: emptyBoard, error: '' })
    const load = (): void => {
      void Promise.all([
        scope.remote.memory.scenes(),
        scope.remote.memory.notices(),
        scope.remote.memory.commandBoard(),
      ]).then(
        ([scenes, notices, board]) => {
          if (!scenes.ok) {
            data.set({ ...data.getSnapshot(), scenes: [], notices: '', error: scenes.error.message })
            shared.set({ scenes: [], notices: '', board: emptyBoard, error: scenes.error.message })
            return
          }
          if (!notices.ok) {
            data.set({ ...data.getSnapshot(), scenes: [], notices: '', error: notices.error.message })
            shared.set({ scenes: scenes.value, notices: '', board: emptyBoard, error: notices.error.message })
            return
          }
          if (!board.ok) {
            data.set({ ...data.getSnapshot(), scenes: scenes.value, notices: notices.value.text, error: board.error.message })
            shared.set({ scenes: scenes.value, notices: notices.value.text, board: emptyBoard, error: board.error.message })
            return
          }
          data.set({ ...data.getSnapshot(), scenes: scenes.value, notices: notices.value.text, error: '' })
          shared.set({ scenes: scenes.value, notices: notices.value.text, board: board.value, error: '' })
        },
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error)
          data.set({ ...data.getSnapshot(), scenes: [], notices: '', error: message })
          shared.set({ scenes: [], notices: '', board: emptyBoard, error: message })
        },
      )
    }

    /** Open a scene: the home stage switches in place; inside a Session the main panel takes over. */
    const openScene = (domain: string): void => {
      data.set({ ...data.getSnapshot(), selectedDomain: domain, view: '' })
      active.set({ domain, view: '' })
      if (!heroFlag.getSnapshot()) scope.layout.selectPanel(PANEL_ID)
    }

    /** Open a built-in view (command / planning / memory); same seat rule as `openScene`. */
    const openView = (view: BuiltinView): void => {
      data.set({ ...data.getSnapshot(), selectedDomain: '', view })
      active.set({ domain: '', view })
      if (!heroFlag.getSnapshot()) scope.layout.selectPanel(PANEL_ID)
    }

    /** Back to the Home scene: reset the strip and leave the workbench panel. */
    const goHome = (): void => {
      data.set({ ...data.getSnapshot(), selectedDomain: '', view: '' })
      active.set({ domain: '', view: '' })
      if (!heroFlag.getSnapshot()) scope.layout.selectPanel(null)
    }

    /** Command console assistant conversation state. */
    const chat = createSnapshotStore<CommandChatState>({ messages: [], running: false, busy: false, error: '' })
    let chatReference: SessionReference | undefined
    let chatBinding: SessionBinding | undefined
    let chatOpening: Promise<SessionBinding> | undefined
    let stopChat: (() => void) | undefined
    const models = createSnapshotStore<CommandModelState>({ groups: [], current: null, status: 'idle', error: '' })
    let modelDirectory: ReturnType<typeof scope.modelDirectories.directoryFor> | undefined
    let stopModels: (() => void) | undefined

    /** Attach the shared per-session model directory for the command session. */
    const attachModelDirectory = (sessionId: CommandSessionId): void => {
      stopModels?.()
      const directory = scope.modelDirectories.directoryFor(sessionId)
      modelDirectory = directory
      const sync = (): void => {
        const snap = directory.store.getSnapshot()
        models.set({
          groups: snap.groups.map(group => ({
            id: group.id,
            name: group.name,
            models: group.models.map(model => ({ id: model.id, name: model.name })),
          })),
          current: snap.current === null ? null : { provider: snap.current.provider, model: snap.current.model },
          status: snap.status,
          error: snap.error ?? '',
        })
      }
      stopModels = directory.store.subscribe(sync)
      sync()
      void directory.load().catch((error: unknown) => {
        models.set({
          ...models.getSnapshot(),
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
        })
      })
    }

    /** Switch the command session's model through the same directory the chat uses. */
    const selectCommandModel = async (provider: string, model: string): Promise<boolean> => {
      const directory = modelDirectory
      if (directory === undefined) return false
      const result = await directory.select({ provider, model })
      if (!result.ok) {
        models.set({ ...models.getSnapshot(), error: `${result.error.code}: ${result.error.message}` })
        return false
      }
      return true
    }

    /** Subscribe the chat store to the retained session's event feed and lifecycle. */
    const attachChat = (reference: SessionReference, binding: SessionBinding): void => {
      chatReference = reference
      chatBinding = binding
      const sync = (): void => {
        chat.set({
          ...chat.getSnapshot(),
          messages: chatMessagesFrom(binding.eventSource.getSnapshot().entries),
          running: binding.session.getSnapshot().running,
        })
      }
      const stopEvents = binding.eventSource.subscribe(() => {
        const change = binding.eventSource.getSnapshot().change
        sync()
        if (change.kind === 'append' && change.entries.some(entry => entry.event.type === 'turn/end')) load()
      })
      const stopSession = binding.session.subscribe(sync)
      stopChat = (): void => {
        stopEvents()
        stopSession()
      }
      sync()
    }

    /** Open, retain, and subscribe the command console's assistant session. */
    const openChat = (): Promise<SessionBinding> => {
      if (chatBinding !== undefined) return Promise.resolve(chatBinding)
      if (chatOpening !== undefined) return chatOpening
      const opening = (async (): Promise<SessionBinding> => {
        let sessionId: CommandSessionId | undefined
        try {
          const stored = globalThis.localStorage.getItem(COMMAND_SESSION_KEY)
          if (typeof stored === 'string' && stored !== '') sessionId = stored as CommandSessionId
        } catch (error: unknown) {
          // Storage is optional: without it the console still talks to a session for this page load.
          void error
        }
        let reference: SessionReference | undefined
        if (sessionId !== undefined) {
          const candidate = scope.sessions.retain(sessionId, { source: 'workbenchChat', facets: { conversation: true } })
          try {
            await candidate.ready
            reference = candidate
          } catch (error: unknown) {
            // The remembered session may be gone; fall back to a fresh one below.
            void error
            candidate.release()
          }
        }
        if (reference === undefined) {
          const created = await scope.sessions.create({})
          try {
            globalThis.localStorage.setItem(COMMAND_SESSION_KEY, created)
          } catch (error: unknown) {
            // Session persistence is best effort; a reload without storage opens a new session.
            void error
          }
          const fresh = scope.sessions.retain(created, { source: 'workbenchChat', facets: { conversation: true } })
          try {
            await fresh.ready
          } catch (error: unknown) {
            fresh.release()
            throw error
          }
          reference = fresh
          try {
            await reference.binding.session.rename('命令台')
          } catch (error: unknown) {
            console.warn('workbench: renaming the command session failed', error)
          }
        }
        try {
          const bound = await scope.remote.memory.bindCommand(reference.binding.sessionId)
          if (!bound.ok) console.warn('workbench: binding the command domain failed', bound.error.message)
          else load()
        } catch (error: unknown) {
          console.warn('workbench: binding the command domain failed', error)
        }
        attachChat(reference, reference.binding)
        attachModelDirectory(reference.binding.sessionId)
        return reference.binding
      })()
      chatOpening = opening
      opening.then(
        () => { if (chatOpening === opening) chatOpening = undefined },
        () => { if (chatOpening === opening) chatOpening = undefined },
      )
      return opening
    }

    /** Send one command console message to its assistant session; true when the Host accepted it. */
    const sendChat = async (text: string): Promise<boolean> => {
      const content = text.trim()
      if (content === '') return false
      chat.set({ ...chat.getSnapshot(), error: '', busy: true })
      try {
        const binding = await openChat()
        const result = await binding.session.prompt([{ type: 'text', text: content }], 'queue')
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

    /** Face shared by the header strip and the hero stage. */
    const face = (): WorkbenchSceneFace => ({
      shared,
      active,
      heroFlag,
      chat,
      models,
      onHome: goHome,
      onOpenScene: openScene,
      onOpenView: openView,
      onSendChat: sendChat,
      onSelectModel: selectCommandModel,
    })

    /** Open the remembered command conversation when the command view is selected. */
    const stopCommandWatch = active.subscribe(() => {
      if (active.getSnapshot().view !== 'command') return
      void openChat().catch((error: unknown) => {
        chat.set({
          ...chat.getSnapshot(),
          error: error instanceof Error ? error.message : String(error),
        })
      })
    })

    scope.slots.inject('main', () => scope.slots.register({
      name: 'main',
      key: PANEL_ID,
      locale: NS,
      inject: (): WorkbenchInjected => ({
        ...data.getSnapshot(),
        shared,
        chat,
        models,
        refresh: load,
        layout: scope.layout,
        onSelectDomain: openScene,
        onSelectView: openView,
        onSendChat: sendChat,
        onSelectModel: selectCommandModel,
      }),
    }, WorkbenchPage))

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
    }, WorkbenchEntry))

    scope.effect(() => () => {
      stopCommandWatch()
      stopModels?.()
      stopModels = undefined
      modelDirectory = undefined
      stopChat?.()
      stopChat = undefined
      chatReference?.release()
      chatReference = undefined
      chatBinding = undefined
      chatOpening = undefined
    }, 'client-ui-workbench: command chat session')

    load()
  })
}
