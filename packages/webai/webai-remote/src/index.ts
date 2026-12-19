/**
 * Host RPC over the web AI bridge: enumerate registered sites and open the
 * headed login window or clear one site's local session. The browser flow
 * itself stays in `dsh-webai-core`; this service only exposes UI operations.
 * @module @deepseek-ai/dsh-webai-remote
 */

import { Remote, RemoteError, TypertRemoteService, principalOf } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-webai-core'
import type { WebAiLoginResult, WebAiLogoutResult, WebAiSiteView } from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host RPC surface of the web AI bridge. */
    webaiRemote: WebAiRemoteService
  }
}

/** Host service behind `ctx.remote.webai`. */
export class WebAiRemoteService extends TypertRemoteService {
  /** The bridge service owns all browser state. */
  static inject = ['webai']

  /**
   * @param ctx - Host Context carrying `ctx.webai`.
   */
  constructor(ctx: import('@deepseek-ai/cordis').Context) {
    super(ctx, 'webaiRemote', { namespace: 'webai' })
  }

  /**
   * Registered sites for the model menu, in registration order. The login flag
   * is `null` when the session has not checked the site's profile yet; the
   * client refreshes it per row through `loginState()`.
   * @returns site id, display name, description, and cached login state.
   */
  @Remote
  sites(): WebAiSiteView[] {
    return this.ctx.webai.siteIds().map((id) => {
      const site = this.ctx.webai.site(id)
      return { id: site.id, name: site.name, description: site.description, loggedIn: null }
    })
  }

  /**
   * Whether one site's stored profile still passes the logged-in predicate.
   * The first call per session opens a headless browser on the profile; later
   * calls read the cached result until a login or a NOT_LOGGED_IN ask updates it.
   * @param siteId - id from `sites()`.
   * @returns the login state after any first-time check.
   */
  @Remote
  async loginState(siteId: string): Promise<boolean> {
    return await this.ctx.webai.checkLogin(siteId)
  }

  /**
   * Open the site's headed login window. Scan-code and captcha are completed by
   * the human in that window; the returned promise settles when the descriptor's
   * logged-in predicate passes or the configured login timeout expires.
   * @param siteId - id from `sites()`.
   * @returns whether login completed, elapsed time, and an error message on failure.
   */
  @Remote
  async login(siteId: string): Promise<WebAiLoginResult> {
    try {
      const { ok, elapsedMs } = await this.ctx.webai.login(siteId)
      return { ok, elapsedMs, error: ok ? '' : '登录等待超时；请在打开的窗口里完成后重试' }
    } catch (error) {
      return { ok: false, elapsedMs: 0, error: error instanceof Error ? error.message : String(error) }
    }
  }

  /**
   * Owner-only sign-out: clear one site's browser profile, cookies, and cached
   * login state in the bridge. Other sites and all product/report files stay
   * untouched.
   * @param siteId - id from `sites()`.
   * @returns whether the cleanup completed and an error message on failure.
   * @throws {RemoteError} `webai/owner-only` when the caller is not the owner.
   */
  @Remote
  async logout(siteId: string): Promise<WebAiLogoutResult> {
    if (principalOf(this.ctx.invocation) !== undefined) {
      throw new RemoteError('webai/owner-only', 'only the owner may sign web AI sites out', {})
    }
    try {
      await this.ctx.webai.logout(siteId)
      return { ok: true, error: '' }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
}

export default WebAiRemoteService
