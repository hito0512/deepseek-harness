/** Scene workbench slot registration on the browser Context. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {
  ISessions, SessionBinding, SessionEventLikeEntry, SessionReference,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { PromptContentPart } from '@deepseek-ai/dsh-api-session-controller/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { CommandBoardView, SceneExecutor, SceneExecutorView, SceneView } from '@deepseek-ai/dsh-memory-remote'
import { WorkbenchPage, type WorkbenchInjected } from './WorkbenchPage.tsx'
import { SceneStrip, WorkbenchEntry, type WorkbenchSceneFace } from './WorkbenchEntry.tsx'
import { SceneExecutorSelect } from './SceneExecutorSelect.tsx'
import { WorkbenchConversation, WorkbenchPageConversation } from './SceneViews.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type WorkbenchKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Workbench panel copy. */
    workbench: WorkbenchKey
  }

  interface SlotMap {
    /** Standard conversation content rendered inside a workbench AI panel in the scene stage. */
    'workbench.conversation': { kind: 'single'; scope: 'session' }
    /** Standard conversation content rendered inside the full-window workbench command view. */
    'workbench.page.conversation': { kind: 'single'; scope: 'session' }
  }
}

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    /** A workbench scene chat's own conversation. */
    workbenchChat: unknown
  }
}

/** Main-panel id that owns the workbench view. */
const PANEL_ID = 'workbench' as MainPanelId

/** Persisted id of the command console's own PTC-mode assistant session. */
const COMMAND_SESSION_KEY = 'dsh.client.workbench.command-chat.ptc'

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
  readonly error: string
}

/** One provider's models offered for a scene assistant session. */
export interface CommandModelGroup {
  readonly id: string
  readonly name: string
  readonly models: readonly { readonly id: string; readonly name: string }[]
}

/** Model catalog and current selection for a scene assistant session. */
export interface CommandModelState {
  readonly groups: readonly CommandModelGroup[]
  readonly current: { readonly provider: string; readonly model: string } | null
  readonly status: 'idle' | 'loading' | 'ready' | 'selecting' | 'error'
  readonly error: string
}

type CommandSessionId = Awaited<ReturnType<ISessions['create']>>

/** Reactive face of one scene's AI panel: conversation, models, and its two verbs. */
export interface SceneChatBridge {
  readonly chat: SnapshotStore<CommandChatState>
  readonly models: SnapshotStore<CommandModelState>
  /** Retained session reference whose conversation the panel renders, once opened. */
  readonly reference: SnapshotStore<SessionReference | undefined>
  readonly send: (text: string, images?: readonly File[]) => Promise<boolean>
  readonly selectModel: (provider: string, model: string) => Promise<boolean>
}

interface ChatOptions {
  readonly storageKey: string
  /** Whether the session id persists in localStorage across page loads. */
  readonly persist: boolean
  /** Title applied to a freshly created session. */
  readonly rename?: string
  /** Agent preset a freshly created session runs; omitted uses the deployment default. */
  readonly agentPreset?: string
  /** Session to use when no stored id exists (the domain's current holder). */
  readonly preferred?: () => CommandSessionId | undefined
  /** Session-level binding step run after a session is opened. */
  readonly bind: (binding: SessionBinding) => Promise<void>
  /** Whether to run `bind` even when an existing session was reattached. */
  readonly bindAlways?: boolean
}

interface ChatController extends SceneChatBridge {
  readonly open: () => Promise<SessionBinding>
  readonly dispose: () => void
}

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
 * Register the scene workbench: the header scene strip in the conversation
 * header's leading seat, the stage in the hero seat, and the full-window main
 * panel. Data comes from the Host `memory` remote, never from local files.
 * @param ctx - Client Context carrying slots, locale, and remotes.
 */
export function registerWorkbenchUi(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'client-ui-workbench: dictionaries')

  ctx.inject(['remote', 'remote.memory', 'sessions', 'modelDirectories'], (scope) => {
    const data = createSnapshotStore<WorkbenchState>({
      scenes: [], notices: '', error: '', selectedDomain: '', view: '',
    })
    /** Scene selection shared by the header strip and the stage. */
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

    /** Confirm one duty-card task through the owner-only Host RPC, then reload scenes. */
    const confirmTask = async (domain: string, id: string): Promise<boolean> => {
      try {
        const result = await scope.remote.memory.confirmTask(domain, id)
        if (!result.ok) {
          shared.set({ ...shared.getSnapshot(), error: result.error.message })
          return false
        }
        load()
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

    /**
     * Build one scene chat controller: its conversation store, its model
     * store, and the session-open / prompt / select verbs behind them.
     */
    const createChatController = (options: ChatOptions): ChatController => {
      const chat = createSnapshotStore<CommandChatState>({ messages: [], running: false, busy: false, error: '' })
      const models = createSnapshotStore<CommandModelState>({ groups: [], current: null, status: 'idle', error: '' })
      const referenceStore = createSnapshotStore<SessionReference | undefined>(undefined)
      let reference: SessionReference | undefined
      let binding: SessionBinding | undefined
      let opening: Promise<SessionBinding> | undefined
      let stopChat: (() => void) | undefined
      let modelDirectory: ReturnType<typeof scope.modelDirectories.directoryFor> | undefined
      let stopModels: (() => void) | undefined

      /** Attach the shared per-session model directory for this chat. */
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

      /** Switch this chat's session model through the shared directory. */
      const selectModel = async (provider: string, model: string): Promise<boolean> => {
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
          if (change.kind === 'append' && change.entries.some(entry => entry.event.type === 'turn/end')) load()
        })
        const stopSession = bound.session.subscribe(sync)
        stopChat = (): void => {
          stopEvents()
          stopSession()
        }
        sync()
      }

      /** Open, retain, and subscribe this chat's session. */
      const open = (): Promise<SessionBinding> => {
        if (binding !== undefined) return Promise.resolve(binding)
        if (opening !== undefined) return opening
        const attempt = (async (): Promise<SessionBinding> => {
          let sessionId: CommandSessionId | undefined
          if (options.persist) {
            try {
              const stored = globalThis.localStorage.getItem(options.storageKey)
              if (typeof stored === 'string' && stored !== '') sessionId = stored as CommandSessionId
            } catch (error: unknown) {
              // Storage is optional: without it the console still talks to a session for this page load.
              void error
            }
          }
          if (sessionId === undefined) sessionId = options.preferred?.()
          let ref: SessionReference | undefined
          if (sessionId !== undefined) {
            const retain = (): SessionReference =>
              scope.sessions.retain(sessionId, { source: 'workbenchChat', facets: { conversation: true } })
            let candidate: SessionReference | undefined
            try {
              candidate = retain()
            } catch (error: unknown) {
              // The list may still be loading right after a page load; refresh once before dropping the stored id.
              try {
                await scope.sessions.refresh()
                candidate = retain()
              } catch {
                void error
              }
            }
            if (candidate !== undefined) {
              try {
                await candidate.ready
                ref = candidate
              } catch (error: unknown) {
                // The remembered session may be gone; fall back to a fresh one below.
                void error
                candidate.release()
              }
            }
          }
          let created = false
          if (ref === undefined) {
            const createdId = await scope.sessions.create(
              options.agentPreset === undefined ? {} : { agentPreset: options.agentPreset },
            )
            const fresh = scope.sessions.retain(createdId, { source: 'workbenchChat', facets: { conversation: true } })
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
          attachModelDirectory(bound.sessionId)
          return bound
        })()
        opening = attempt
        attempt.then(
          () => { if (opening === attempt) opening = undefined },
          () => { if (opening === attempt) opening = undefined },
        )
        return attempt
      }

      /** Send one message (text and optional pasted images) to this chat's session. */
      const send = async (text: string, images?: readonly File[]): Promise<boolean> => {
        const contentText = text.trim()
        const imageFiles = images ?? []
        if (contentText === '' && imageFiles.length === 0) return false
        chat.set({ ...chat.getSnapshot(), error: '', busy: true })
        try {
          const bound = await open()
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

      /** Release this chat's session reference and subscriptions. */
      const dispose = (): void => {
        stopModels?.()
        stopModels = undefined
        modelDirectory = undefined
        stopChat?.()
        stopChat = undefined
        referenceStore.set(undefined)
        reference?.release()
        reference = undefined
        binding = undefined
        opening = undefined
      }

      return { chat, models, reference: referenceStore, open, send, selectModel, dispose }
    }

    /** Command console's assistant chat. */
    const commandChat = createChatController({
      storageKey: COMMAND_SESSION_KEY,
      persist: true,
      rename: '命令台',
      agentPreset: 'ptc',
      bindAlways: true,
      bind: async (sessionBinding) => {
        try {
          const bound = await scope.remote.memory.bindCommand(sessionBinding.sessionId)
          if (!bound.ok) console.warn('workbench: binding the command domain failed', bound.error.message)
          else load()
        } catch (error: unknown) {
          console.warn('workbench: binding the command domain failed', error)
        }
      },
    })
    /** One chat controller per memory-domain scene, created on first open. */
    const sceneChats = new Map<string, ChatController>()
    const ensureSceneChat = (domain: string): ChatController => {
      let controller = sceneChats.get(domain)
      if (controller === undefined) {
        controller = createChatController({
          storageKey: `dsh.client.workbench.scene-chat.${domain}`,
          persist: false,
          preferred: () => {
            const scene = shared.getSnapshot().scenes.find(item => item.domain === domain)
            const id = scene?.sessionId
            return id !== undefined && id !== '' ? id as CommandSessionId : undefined
          },
          bind: async (sessionBinding) => {
            try {
              const bound = await scope.remote.memory.bindDomain(sessionBinding.sessionId, domain)
              if (!bound.ok) console.warn('workbench: binding the scene domain failed', bound.error.message)
              else load()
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
        models: controller.models,
        reference: controller.reference,
        send: controller.send,
        selectModel: controller.selectModel,
      }
    }

    /** One chat controller per built-in view other than the command console. */
    const viewChats = new Map<string, ChatController>()
    const ensureViewChat = (view: BuiltinView): ChatController => {
      let controller = viewChats.get(view)
      if (controller === undefined) {
        const label = view === 'planning' ? zh['nav.planning'] : view === 'memory' ? zh['nav.memory'] : zh['nav.command']
        controller = createChatController({
          storageKey: `dsh.client.workbench.view-chat.${view}`,
          persist: true,
          rename: label,
          bindAlways: true,
          bind: async (sessionBinding) => {
            try {
              const scenes = await scope.remote.memory.scenes()
              if (scenes.ok && scenes.value.some(scene => scene.domain === view
                && scene.sessionId === sessionBinding.sessionId)) return
              const res = await sessionBinding.session.command(`/memory use ${view}`)
              if (!res.ok) console.warn('workbench: binding the view domain failed', res.error.message)
              else load()
            } catch (error: unknown) {
              console.warn('workbench: binding the view domain failed', error)
            }
          },
        })
        viewChats.set(view, controller)
      }
      return controller
    }

    /** Bridge for the stage to read one built-in view's AI chat. */
    const viewChat = (view: BuiltinView): SceneChatBridge | undefined => {
      if (view === 'command') return commandChat
      const controller = viewChats.get(view)
      if (controller === undefined) return undefined
      return {
        chat: controller.chat,
        models: controller.models,
        reference: controller.reference,
        send: controller.send,
        selectModel: controller.selectModel,
      }
    }

    /** Open a scene: the stage switches in place and its AI chat opens lazily. */
    const openScene = (domain: string): void => {
      data.set({ ...data.getSnapshot(), selectedDomain: domain, view: '' })
      active.set({ domain, view: '' })
      const controller = ensureSceneChat(domain)
      void controller.open().catch((error: unknown) => {
        controller.chat.set({
          ...controller.chat.getSnapshot(),
          error: error instanceof Error ? error.message : String(error),
        })
      })
    }

    /** Open a built-in view (command / planning / memory); same in-place stage as `openScene`. */
    const openView = (view: BuiltinView): void => {
      data.set({ ...data.getSnapshot(), selectedDomain: '', view })
      active.set({ domain: '', view })
      if (view === 'command') return
      const controller = ensureViewChat(view)
      void controller.open().catch((error: unknown) => {
        controller.chat.set({
          ...controller.chat.getSnapshot(),
          error: error instanceof Error ? error.message : String(error),
        })
      })
    }

    /** Back to the Home scene: reset the strip and return to the conversation. */
    const goHome = (): void => {
      data.set({ ...data.getSnapshot(), selectedDomain: '', view: '' })
      active.set({ domain: '', view: '' })
      if (!heroFlag.getSnapshot()) scope.layout.selectPanel(null)
    }

    /** Face shared by the header strip and the stage. */
    const face = (): WorkbenchSceneFace => ({
      shared,
      active,
      heroFlag,
      commandChat,
      sceneChat,
      viewChat,
      onHome: goHome,
      onOpenScene: openScene,
      onOpenView: openView,
      confirmTask,
    })

    /** Open the remembered command conversation when the command view is selected. */
    const stopCommandWatch = active.subscribe(() => {
      if (active.getSnapshot().view !== 'command') return
      void commandChat.open().catch((error: unknown) => {
        commandChat.chat.set({
          ...commandChat.chat.getSnapshot(),
          error: error instanceof Error ? error.message : String(error),
        })
      })
    })

    scope.slots.inject('main', () => scope.slots.register({
      name: 'main',
      key: PANEL_ID,
      locale: NS,
      children: { 'workbench.page.conversation': { kind: 'single', scope: 'session' } },
      inject: (): WorkbenchInjected => ({
        ...data.getSnapshot(),
        shared,
        commandChat,
        viewChat,
        refresh: load,
        layout: scope.layout,
        onSelectDomain: openScene,
        onSelectView: openView,
      }),
    }, WorkbenchPage))
    scope.slots.inject('workbench.page.conversation', () => scope.slots.register({
      name: 'workbench.page.conversation',
    }, WorkbenchPageConversation))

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
      stopCommandWatch()
      commandChat.dispose()
      for (const controller of sceneChats.values()) controller.dispose()
      sceneChats.clear()
      for (const controller of viewChats.values()) controller.dispose()
      viewChats.clear()
    }, 'client-ui-workbench: scene chat sessions')

    load()
  })
}
