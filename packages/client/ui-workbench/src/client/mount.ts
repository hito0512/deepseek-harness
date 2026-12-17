/** Scene workbench slot registration on the browser Context. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import { WorkbenchPage, type WorkbenchInjected } from './WorkbenchPage.tsx'
import { WorkbenchEntry, type WorkbenchEntryFace } from './WorkbenchEntry.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type WorkbenchKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Workbench panel copy. */
    workbench: WorkbenchKey
  }
}

/** Main-panel id that owns the workbench view. */
const PANEL_ID = 'workbench' as MainPanelId

/** Built-in view shown instead of a memory domain; empty means the domain launcher. */
export type BuiltinView = 'command' | 'planning' | 'memory'

/** Shared workbench state: remote snapshot plus the scene the toolbar last selected. */
interface WorkbenchState {
  scenes: readonly SceneView[]
  notices: string
  error: string
  selectedDomain: string
  /** Built-in view id; takes precedence over `selectedDomain` while set. */
  view: BuiltinView | ''
}

/** Required browser services: slots, locale, and the layout face; the typed remote is injected in scope below. */
export const inject = ['slots', 'locale', 'layout']

/**
 * Register the scene workbench: a full-window main panel rendering memory
 * domains with live binding diagnostics, plus the blank-home scene toolbar
 * whose whale icon selects the Home scene. Data comes from the Host `memory`
 * remote, never from local files.
 * @param ctx - Client Context carrying slots, locale, and remotes.
 */
export function registerWorkbenchUi(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'client-ui-workbench: dictionaries')

  ctx.inject(['remote', 'remote.memory'], (scope) => {
    const data = createSnapshotStore<WorkbenchState>({
      scenes: [], notices: '', error: '', selectedDomain: '', view: '',
    })
    const load = (): void => {
      void Promise.all([scope.remote.memory.scenes(), scope.remote.memory.notices()]).then(
        ([scenes, notices]) => {
          if (!scenes.ok) {
            data.set({ ...data.getSnapshot(), scenes: [], notices: '', error: scenes.error.message })
            return
          }
          if (!notices.ok) {
            data.set({ ...data.getSnapshot(), scenes: [], notices: '', error: notices.error.message })
            return
          }
          data.set({ ...data.getSnapshot(), scenes: scenes.value, notices: notices.value.text, error: '' })
        },
        (error: unknown) => {
          data.set({
            ...data.getSnapshot(),
            scenes: [], notices: '', error: error instanceof Error ? error.message : String(error),
          })
        },
      )
    }

    /** Select a scene from the toolbar: remember it, then open the workbench panel. */
    const openScene = (domain: string): void => {
      data.set({ ...data.getSnapshot(), selectedDomain: domain, view: '' })
      scope.layout.selectPanel(PANEL_ID)
    }

    /** Open a built-in view (command / planning / memory) in the workbench panel. */
    const openView = (view: BuiltinView): void => {
      data.set({ ...data.getSnapshot(), selectedDomain: '', view })
      scope.layout.selectPanel(PANEL_ID)
    }

    scope.slots.inject('main', () => scope.slots.register({
      name: 'main',
      key: PANEL_ID,
      locale: NS,
      inject: (): WorkbenchInjected => ({
        ...data.getSnapshot(),
        refresh: load,
        layout: scope.layout,
        onSelectDomain: openScene,
        onSelectView: openView,
      }),
    }, WorkbenchPage))

    scope.slots.inject('conversation.hero.frame', () => scope.slots.register({
      name: 'conversation.hero.frame',
      id: 'workbench-scene-toolbar',
      locale: NS,
      inject: (): WorkbenchEntryFace => ({
        scenes: data.getSnapshot().scenes,
        selectedDomain: data.getSnapshot().selectedDomain,
        view: data.getSnapshot().view,
        onHome: () => { data.set({ ...data.getSnapshot(), selectedDomain: '', view: '' }) },
        onOpenScene: openScene,
        onOpenView: openView,
      }),
    }, WorkbenchEntry))

    load()
  })
}
