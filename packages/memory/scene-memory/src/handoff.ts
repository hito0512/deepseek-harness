/**
 * Pure functions over §〇 handoff: validation, rendering, and summary.
 * No filesystem access lives here; the store owns I/O.
 * @module @deepseek-ai/dsh-scene-memory/handoff
 */

import {
  HANDOFF_MAX_BYTES,
  HANDOFF_WRITE_MAX_BYTES,
  HANDOFF_WRITE_MAX_LINES,
  MIN_CORE_DUTIES,
} from './types.ts'
import type {
  CheckFinding,
  Handoff,
  HandoffSummary,
  Identity,
  IndexState,
} from './types.ts'

/**
 * Byte length of a string under UTF-8, matching the structural budgets.
 * @param text - Text content.
 * @returns The computed result.
 */
export function byteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8')
}

/**
 * Whether a value is one of the four index lifecycle states.
 * @param value - Value to classify.
 * @returns The evaluated result.
 */
export function isIndexState(value: unknown): value is IndexState {
  return value === 'active' || value === 'standing' || value === 'archived' || value === 'pending-cleanup'
}

/**
 * Structural findings for a handoff document; an empty array means it fits.
 * @param handoff - Handoff document.
 * @param path - Document path.
 * @returns Validation findings.
 */
export function validateHandoffBytes(handoff: Handoff, path: string): CheckFinding[] {
  const rendered = renderHandoff(handoff)
  const size = byteLength(rendered)
  if (size <= HANDOFF_MAX_BYTES) return []
  return [{
    code: 'HANDOFF_TOO_LARGE',
    path,
    message: `handoff is ${size} bytes, budget is ${HANDOFF_MAX_BYTES}`,
    severity: 'problem',
  }]
}

/**
 * Structural findings for a write-back payload, covering both line and byte budgets.
 * @param path - Document path.
 * @param text - Text content.
 * @returns Validation findings.
 */
export function validateWriteBack(text: string, path: string): CheckFinding[] {
  const lines = text.split('\n').filter(line => line.trim().length > 0).length
  const size = byteLength(text)
  if (lines <= HANDOFF_WRITE_MAX_LINES && size <= HANDOFF_WRITE_MAX_BYTES) return []
  return [{
    code: 'WRITEBACK_TOO_LARGE',
    path,
    message: `write-back is ${lines} lines / ${size} bytes, budget is ${HANDOFF_WRITE_MAX_LINES} lines / ${HANDOFF_WRITE_MAX_BYTES} bytes`,
    severity: 'problem',
  }]
}

/**
 * Warn-level finding when a durable log grows past its red line.
 * @param actual - Observed byte count.
 * @param budget - Allowed byte count.
 * @param code - Finding code.
 * @param path - Document path.
 * @returns The computed result.
 */
export function oversizeWarn(path: string, actual: number, budget: number, code: string): CheckFinding {
  return {
    code,
    path,
    message: `${path} is ${actual} bytes, red line is ${budget}; move old content into the archive and keep a pointer`,
    severity: 'warn',
  }
}

/**
 * Render §〇 as Markdown. The JSON handoff stays authoritative.
 * @param handoff - Handoff document.
 * @param overview - Overview text.
 * @returns Rendered Markdown text.
 */
export function renderHandoff(handoff: Handoff, overview?: readonly string[]): string {
  const lines: string[] = [
    '# 交接',
    '',
    `上次交接：${handoff.lastHandover}`,
    '',
  ]
  if (handoff.updatedAt !== undefined) {
    lines.push(`交接署名：${handoff.updatedAt}`, '')
  }
  if (handoff.projects.length > 0) {
    lines.push('## 项目', '')
    for (const project of handoff.projects) {
      lines.push(`- ${project.title}（${project.id}，${project.state}）`)
    }
    lines.push('')
  }
  if (handoff.changes.length > 0) {
    lines.push('## 变更', '')
    for (const change of handoff.changes) lines.push(`- ${change.text}`)
    lines.push('')
  }
  if (handoff.next.length > 0) {
    lines.push('## 下一步', '')
    for (const step of handoff.next) lines.push(`- ${step.text}`)
    lines.push('')
  }
  if (handoff.blockers.length > 0) {
    lines.push('## 卡点', '')
    for (const blocker of handoff.blockers) lines.push(`- ${blocker.text}`)
    lines.push('')
  }
  if (overview !== undefined && overview.length > 0) {
    lines.push('## 全貌（工具生成，别手改）', '')
    for (const line of overview) lines.push(`- ${line}`)
    lines.push('')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

/**
 * Render an empty handoff template for `init`.
 * @returns An empty document.
 */
export function emptyHandoff(): Handoff {
  return { lastHandover: '', projects: [], changes: [], next: [], blockers: [] }
}

/**
 * Findings for an identity card, including the minimum-duties rule.
 * @param identity - Identity document.
 * @param path - Document path.
 * @returns Validation findings.
 */
export function validateIdentity(identity: Identity, path: string): CheckFinding[] {
  const findings: CheckFinding[] = []
  if (identity.duties.length < MIN_CORE_DUTIES) {
    findings.push({
      code: 'IDENTITY_TOO_FEW_DUTIES',
      path,
      message: `identity has ${identity.duties.length} duties, minimum is ${MIN_CORE_DUTIES}`,
      severity: 'problem',
    })
  }
  if (identity.boundaries.trim().length === 0) {
    findings.push({ code: 'IDENTITY_NO_BOUNDARIES', path, message: 'identity has no boundaries', severity: 'problem' })
  }
  if (identity.sessionId === undefined || identity.sessionId.trim().length === 0) {
    findings.push({ code: 'IDENTITY_NO_SESSION', path, message: 'identity declares no bound session id', severity: 'warn' })
  }
  return findings
}

/**
 * Build the short injection text from §〇 next steps and blockers.
 * The result is bounded by `maxBytes` and never grows with handoff history.
 * @param domain - Domain id.
 * @param handoff - Handoff document.
 * @param maxBytes - Byte budget.
 * @returns The computed result.
 */
export function summarizeHandoff(domain: string, handoff: Handoff, maxBytes: number): HandoffSummary {
  const parts: string[] = []
  for (const step of handoff.next) parts.push(`下一步：${step.text}`)
  for (const blocker of handoff.blockers) parts.push(`卡点：${blocker.text}`)
  const full = parts.join('\n')
  if (byteLength(full) <= maxBytes) {
    return { domain, next: handoff.next.map(s => s.text), blockers: handoff.blockers.map(b => b.text), truncated: false }
  }
  const kept: string[] = []
  let used = 0
  for (const part of parts) {
    const cost = byteLength(part) + (kept.length === 0 ? 0 : 1)
    if (used + cost > maxBytes) break
    kept.push(part)
    used += cost
  }
  return {
    domain,
    next: kept.filter(part => part.startsWith('下一步：')).map(part => part.slice('下一步：'.length)),
    blockers: kept.filter(part => part.startsWith('卡点：')).map(part => part.slice('卡点：'.length)),
    truncated: true,
  }
}

/**
 * Pull the §一 and §二 bodies out of a 定位卡, bounded to `maxBytes`.
 * @param card - raw 定位卡.md text.
 * @param maxBytes - byte bound for the excerpt.
 * @returns the compact excerpt, or undefined when neither section is present.
 */
export function positioningExcerpt(card: string, maxBytes = 200): string | undefined {
  const parts: string[] = []
  for (const marker of ['§一', '§二']) {
    const start = card.indexOf(`## ${marker}`)
    if (start < 0) continue
    const after = card.slice(start)
    const next = after.indexOf('\n## ', 3)
    parts.push((next < 0 ? after : after.slice(0, next)).trim())
  }
  const text = parts.join(' ').replace(/\s+/gu, ' ').trim()
  if (text === '') return undefined
  let out = text
  while (out.length > 0 && byteLength(out) > maxBytes) out = out.slice(0, -1)
  return out === text ? out : `${out}…`
}

/** 把毫秒年龄压成简短的分钟数，供注入段展示新鲜度。 */
function renderAge(ageMs: number): string {
  return `${Math.max(0, Math.round(ageMs / 60_000))} 分钟前`
}

/**
 * 渲染注入段：首行固定带域名、域指纹与 §〇 新鲜度，形成可核验的绑定指纹。
 * @param summary - Handoff summary.
 * @returns Rendered Markdown text.
 */
export function renderSummaryText(summary: HandoffSummary): string {
  if (summary.notice !== undefined) return summary.notice
  const marks = [`域 ${summary.domain}`]
  if (summary.fingerprint !== undefined) marks.push(`指纹 ${summary.fingerprint}`)
  if (summary.handoffAgeMs !== undefined) marks.push(`§〇 ${renderAge(summary.handoffAgeMs)}`)
  const lines: string[] = [`场景记忆${marks.join(' · ')}：`]
  if (summary.positioning !== undefined && summary.positioning !== '') lines.push(`定位：${summary.positioning}`)
  for (const step of summary.next) lines.push(`下一步：${step}`)
  for (const blocker of summary.blockers) lines.push(`卡点：${blocker}`)
  if (summary.next.length === 0 && summary.blockers.length === 0) lines.push('交接尚未填写。')
  if (summary.truncated) lines.push('（摘要已截断，完整交接用 /memory 查看。）')
  return lines.join('\n')
}
