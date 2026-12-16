/**
 * Registers the built-in site descriptors into the web AI bridge. Adding a site
 * = adding one descriptor file and one line here; the flow lives once in
 * webai-core.
 * @module @deepseek-ai/dsh-webai-sites
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-webai-core'
import { BUILTIN_SITES } from './builtin.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Availability marker: every built-in site is registered on `ctx.webai`. */
    webaiSites: true
  }
}

/** Cordis plugin name used by loader diagnostics. */
export const name = 'webai-sites'

/** Services required to register descriptors. */
export const inject = ['webai']

/**
 * Register every built-in site descriptor on the bridge service, then mark the
 * registry ready so downstream tool plugins can enumerate the sites.
 * @param ctx - context carrying the web AI bridge service.
 */
export function apply(ctx: Context): void {
  for (const site of BUILTIN_SITES) ctx.webai.registerSite(site)
  ctx.provide('webaiSites', true)
}
