/**
 * Registers the built-in site descriptors into the web AI bridge. Adding a site
 * = adding one descriptor file and one line here; the flow lives once in
 * webai-core.
 * @module @deepseek-ai/dsh-webai-sites
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-webai-core'
import { chatglm } from './chatglm.ts'
import { deepseek } from './deepseek.ts'
import { doubao } from './doubao.ts'
import { kimi } from './kimi.ts'
import { tongyi } from './tongyi.ts'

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

/** Every built-in site, in registration order. */
export const BUILTIN_SITES = [deepseek, doubao, tongyi, chatglm, kimi]

/**
 * Register every built-in site descriptor on the bridge service, then mark the
 * registry ready so downstream tool plugins can enumerate the sites.
 * @param ctx - context carrying the web AI bridge service.
 */
export function apply(ctx: Context): void {
  for (const site of BUILTIN_SITES) ctx.webai.registerSite(site)
  ctx.provide('webaiSites', true)
}
