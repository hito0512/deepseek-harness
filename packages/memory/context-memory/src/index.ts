/**
 * Injection-layer section for scene memory: a short, bounded §〇 handoff
 * summary of the domain bound to this assembly's session.
 * @module @deepseek-ai/dsh-context-memory
 */

import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-scene-memory'
import type { Context } from '@deepseek-ai/cordis'
import { renderSectionText, SECTION_NAME } from './render.ts'

export const name = 'context-memory'
export const inject = ['sceneMemory', 'systemPrompt']

/** 从本次组装所属会话的同步投影取注入文本；没有会话时该段为空。 */
function sectionText(ctx: Context, assembly: AssembleContext): string {
  if (assembly.session === undefined) return ''
  const summary = ctx.sceneMemory.summaryFor(assembly.session.id)
  if (summary === undefined) return ''
  return renderSectionText(summary)
}

/** 注册注入段。每次组装按会话 id 读取各自的摘要投影。 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: ctx.systemPrompt.getSectionOrder('FILE_REFERENCE'),
    interpolate: false,
    text: assembly => sectionText(ctx, assembly),
  }))
}
