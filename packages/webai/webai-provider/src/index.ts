/**
 * The webai llm adapter: the five web AI sites appear in the model catalog as
 * selectable models. One selected site routes the request through the web AI
 * bridge — the last user message goes to the site's own input box, the site's
 * answer streams back as the model reply. No API tokens are spent on the
 * answer itself.
 * @module @deepseek-ai/dsh-webai-provider
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-webai-core'
import { WEB_AI_PROVIDER, WebAiAdapter } from './adapter.ts'

export const name = 'webai-provider'
export const inject = ['llm', 'webai', 'webaiSites']

/** Settings of the webai provider route. */
export interface Config {
  /** Group name shown in the model catalog. Defaults to 网页版 AI. */
  readonly groupName?: string
}
export const Config: z<Config> = z.object({
  groupName: z.string().default('网页版 AI').description('模型目录里网页版 AI 分组的名称。'),
})

/**
 * Register the webai provider route for this plugin's lifetime. Registration
 * happens after sites exist (`webaiSites` is injected); the answer path reuses
 * the bridge's serial queues, secret gates, and wait policy.
 * @param ctx - plugin context providing `llm` and `webai`.
 * @param config - validated settings.
 */
export function apply(ctx: Context, config: Config): void {
  const groupName = config.groupName ?? '网页版 AI'
  const adapter = new WebAiAdapter(
    async (siteId, text) => {
      const outcome = await ctx.webai.ask(siteId, text)
      return outcome.text
    },
    () => ctx.webai.siteIds().map(id => ({ id, name: ctx.webai.site(id).name })),
    groupName,
  )
  ctx.llm.registerAdapter([WEB_AI_PROVIDER], adapter)
}
