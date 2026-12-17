/** Scene workbench slot registration on the browser Context. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import { WorkbenchPage } from './WorkbenchPage.tsx'
import { WorkbenchPanelIcon } from './WorkbenchPanelIcon.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type WorkbenchKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Workbench panel copy. */
    workbench: WorkbenchKey
  }
}

/** Main-panel id that owns the workbench view. */
const PANEL_ID = 'workbench'

/** Required browser services: slots, locale, and the layout face; the typed remote is injected in scope below. */
export const inject = ['slots', 'locale', 'layout']

/**
 * Register the scene workbench: a main panel rendering memory domains with
 * live binding diagnostics, plus its sidebar entry. Data comes from the Host
 * `memory` remote, never from local files.
 * @param ctx - Client Context carrying slots, locale, and remotes.
 */
export function registerWorkbenchUi(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'client-ui-workbench: dictionaries')
  const t = ctx.locale.bind(NS)

  ctx.inject(['remote', 'remote.memory'], (scope) => {
    const data = createSnapshotStore<{ scenes: readonly SceneView[]; notices: string; error: string }>({
      scenes: [], notices: '', error: '',
    })
    const load = (): void => {
      void Promise.all([scope.remote.memory.scenes(), scope.remote.memory.notices()]).then(
        ([scenes, notices]) => {
          if (!scenes.ok) {
            data.set({ scenes: [], notices: '', error: scenes.error.message })
            return
          }
          if (!notices.ok) {
            data.set({ scenes: [], notices: '', error: notices.error.message })
            return
          }
          data.set({ scenes: scenes.value, notices: notices.value.text, error: '' })
        },
        (error: unknown) => {
          data.set({ scenes: [], notices: '', error: error instanceof Error ? error.message : String(error) })
        },
      )
    }

    scope.slots.inject('main', () => scope.slots.register({
      name: 'main',
      key: PANEL_ID,
      locale: NS,
      inject: () => ({
        ...data.getSnapshot(),
        refresh: load,
        layout: scope.layout,
      }),
    }, WorkbenchPage))

    scope.slots.inject('sidebar.panellist', () => scope.slots.register({
      name: 'sidebar.panellist',
      id: PANEL_ID,
      order: 10,
      label: () => t('panel'),
      locale: NS,
    }, WorkbenchPanelIcon))

    load()
  })
}
