/**
 * Inline rendering of the scene-memory injection section.
 * @module @deepseek-ai/dsh-context-memory/render
 */

import type { HandoffSummary } from '@deepseek-ai/dsh-scene-memory'

/** Stable section name for the scene-memory injection. */
export const SECTION_NAME = 'context:scene-memory'

/** Render the injection-layer section text from a summary. */
export function renderSectionText(summary: HandoffSummary): string {
  const lines: string[] = [`场景记忆域 ${summary.domain}：`]
  for (const step of summary.next) lines.push(`下一步：${step}`)
  for (const blocker of summary.blockers) lines.push(`卡点：${blocker}`)
  if (summary.next.length === 0 && summary.blockers.length === 0) lines.push('交接尚未填写。')
  if (summary.truncated) lines.push('（摘要已截断，完整交接用 /memory 查看。）')
  return lines.join('\n')
}
