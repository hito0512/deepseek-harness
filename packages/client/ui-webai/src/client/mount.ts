/** Web AI login slot registration on the browser Context. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { WebAiSiteView } from '@deepseek-ai/dsh-webai-remote'
import { WebAiPane, type WebAiPaneInjected } from './WebAiPane.tsx'
import { WebAiToggle } from './WebAiToggle.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh, type WebAiKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Web AI login menu copy. */
    webai: WebAiKey
  }
}

/** Required browser services: slots, locale, and the typed Host remotes. */
export const inject = ['slots', 'locale']

/**
 * Register the Web AI login entry in the model menu and its site-list pane.
 * @param ctx - Client Context carrying slots, locale, and remotes.
 */
export function registerWebAiUi(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'client-ui-webai: dictionaries')

  ctx.inject(['remote', 'remote.webai'], (scope) => {
    scope.slots.inject('conversation.input.model.options', () => scope.slots.register({
      name: 'conversation.input.model.options',
      id: 'webai',
      locale: NS,
    }, WebAiToggle))
    scope.slots.inject('conversation.input.model.pane', () => {
      const sites = createSnapshotStore<{ rows: WebAiSiteView[]; error: string }>({ rows: [], error: '' })
      void scope.remote.webai.sites().then((result) => {
        if (!result.ok) {
          sites.set({ rows: [], error: result.error.message })
          return
        }
        const rows = result.value
        sites.set({ rows, error: '' })
        for (const row of rows) {
          void scope.remote.webai.loginState(row.id).then((state) => {
            if (!state.ok) return
            const current = sites.getSnapshot()
            if (current.error !== '') return
            sites.set({ rows: current.rows.map(r => r.id === row.id ? { ...r, loggedIn: state.value } : r), error: '' })
          }, () => undefined)
        }
      }, (error: unknown) => {
        sites.set({ rows: [], error: error instanceof Error ? error.message : String(error) })
      })
      return scope.slots.register({
        name: 'conversation.input.model.pane', key: 'webai', locale: NS,
        inject: (): WebAiPaneInjected => ({
          sites: sites.getSnapshot(),
          loginSite: async (siteId) => {
            const result = await scope.remote.webai.login(siteId)
            if (!result.ok) return { ok: false, elapsedMs: 0, error: result.error.message }
            const current = sites.getSnapshot()
            sites.set({ rows: current.rows.map(r => r.id === siteId ? { ...r, loggedIn: true } : r), error: current.error })
            return result.value
          },
        }),
      }, WebAiPane)
    })
  })
}
