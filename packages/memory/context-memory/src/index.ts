/**
 * Injection-layer section for scene memory: a short, bounded §〇 handoff
 * summary of the currently bound domain. Full handoffs stay behind `/memory`.
 * @module @deepseek-ai/dsh-context-memory
 */

import type {} from '@deepseek-ai/dsh-system-prompt'
import type { Context } from '@deepseek-ai/cordis'
import { renderSectionText, SECTION_NAME } from './render.ts'

export const name = 'context-memory'
export const inject = ['sceneMemory', 'systemPrompt']

/** Resolve the section text from the store's synchronous projection. */
function sectionText(ctx: Context): string {
  const summary = ctx.sceneMemory.currentSummary()
  if (summary === undefined) return ''
  return renderSectionText(summary)
}

/** Register the injection section. Text is read each assembly from the store's summary projection. */
export function apply(ctx: Context): void {
  void ctx.sceneMemory.refreshSummary()
  ctx.effect(() => ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: ctx.systemPrompt.getSectionOrder('FILE_REFERENCE'),
    interpolate: false,
    text: () => sectionText(ctx),
  }))
}
