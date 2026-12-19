/** Web AI login slot registration on the browser Context. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { WebAiLoginResult, WebAiLogoutResult, WebAiSiteView } from '@deepseek-ai/dsh-webai-remote'
import { WebAiHeader, type WebAiHeaderInjected } from './WebAiHeader.tsx'
import { de, en, es, fr, ja, NS, pt, ru, zh } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Web AI header icon copy. */
    webai: import('./locales.ts').WebAiKey
  }
  interface SlotMap {
    /** The always-visible trailing header seat declared by ui-conversation. */
    'conversation.header.trailing': {
      kind: 'single'
      scope: 'root'
      owner: { children?: never }
    }
  }
}

/** Required browser services: slots, locale, and the typed Host remotes. */
export const inject = ['slots', 'locale']

/**
 * Register the per-site web AI icons in the always-visible header seat.
 * @param ctx - Client Context carrying slots, locale, and remotes.
 */
export function registerWebAiUi(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'client-ui-webai: dictionaries')

  ctx.inject(['remote', 'remote.webai'], (scope) => {
    const loadSites = async (): Promise<{ rows: WebAiSiteView[]; error: string }> => {
      const result = await scope.remote.webai.sites()
      if (!result.ok) return { rows: [], error: result.error.message }
      return { rows: [...result.value], error: '' }
    }
    const loginState = async (siteId: string): Promise<boolean> => {
      const result = await scope.remote.webai.loginState(siteId)
      if (!result.ok) throw new Error(result.error.message)
      return result.value
    }
    const login = async (siteId: string): Promise<WebAiLoginResult> => {
      const result = await scope.remote.webai.login(siteId)
      return result.ok ? result.value : {
        ok: false, elapsedMs: 0, error: result.error.message,
      }
    }
    const logout = async (siteId: string): Promise<WebAiLogoutResult> => {
      const result = await scope.remote.webai.logout(siteId)
      return result.ok ? result.value : { ok: false, error: result.error.message }
    }
    scope.slots.inject('conversation.header.trailing', () => scope.slots.register({
      name: 'conversation.header.trailing',
      locale: NS,
      inject: (): WebAiHeaderInjected => ({ loadSites, loginState, login, logout }),
    }, WebAiHeader))
  })
}
