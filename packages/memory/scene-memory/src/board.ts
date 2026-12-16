/**
 * Pure functions for the shared boards (todos, index ledger, health report)
 * and the dispatch system. JSON files are authoritative; the Markdown views
 * are renders, never a second source of truth.
 * @module @deepseek-ai/dsh-scene-memory/board
 */

import { createHash } from 'node:crypto'
import type { DispatchRecord, HealthDocument, IndexDocument, IndexStatus, LedgerDocument, LedgerEntry, TodoDocument } from './board-types.ts'

/** 同一件事最多 3 条消息：派单 + 回执 + 收尾知悉。 */
export const DISPATCH_MAX_MESSAGES = 3

/** 派单/回执单条上限：200 字、10 行（回执给指针，报告放文件里）。 */
export const DISPATCH_TEXT_MAX_CHARS = 200
export const DISPATCH_TEXT_MAX_LINES = 10

/** 派出后超过 24 小时没有回执，台账按「未回执」标注。 */
export const DISPATCH_UNACK_WINDOW_MS = 24 * 60 * 60 * 1000

/** 总索引的常备复核窗口（天）。 */
export const INDEX_STANDING_DAYS = 180

/** 待清状态的保留窗口（天）。 */
export const INDEX_SWEEP_DAYS = 7

/** 纯确认语：不携带信息，禁止进入派单/回执。 */
const PURE_ACKNOWLEDGEMENTS = new Set(['收到', '好的', '好', '谢谢', 'ok', 'okay', '嗯', '了解', '好的好的'])

/** 板文件的文件名，落在 `_shared/`。 */
export const BOARD_FILES = {
  todos: '待办.json',
  todosView: '待办.md',
  index: '总索引.json',
  indexView: '总索引.md',
  health: '体检.json',
  healthView: '体检报告.md',
  dispatchDir: 'dispatch',
  ledger: 'dispatch/台账.json',
  inbox: (domain: string): string => `dispatch/收件箱-${domain}.md`,
} as const

/** 待办一行校验：非空、≤200 字。违反返回一句原因。 */
export function todoProblem(text: string): string | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0) return '待办内容不能为空'
  if (trimmed.length > DISPATCH_TEXT_MAX_CHARS) return `待办一行超长（${trimmed.length} > ${DISPATCH_TEXT_MAX_CHARS} 字）；细则放项目记忆，待办只留一行`
  return undefined
}

export function emptyTodoDocument(): TodoDocument {
  return { todos: [] }
}

export function parseTodoDocument(raw: string, path: string): TodoDocument {
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && Array.isArray((value as TodoDocument).todos)) {
      return value as TodoDocument
    }
  } catch {
    // fall through to the structural error below
  }
  throw new TypeError(`待办板损坏，无法解析：${path}`)
}

export function emptyIndexDocument(): IndexDocument {
  return { entries: [] }
}

export function parseIndexDocument(raw: string, path: string): IndexDocument {
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && Array.isArray((value as IndexDocument).entries)) {
      return value as IndexDocument
    }
  } catch {
    // fall through to the structural error below
  }
  throw new TypeError(`总索引损坏，无法解析：${path}`)
}

/** 接受英文状态名与中文别名（活/常备/留档/待清）。 */
export function parseIndexStatus(value: string): IndexStatus | undefined {
  switch (value.trim().toLowerCase()) {
    case 'active':
    case '活':
      return 'active'
    case 'standing':
    case '常备':
      return 'standing'
    case 'archived':
    case '留档':
      return 'archived'
    case 'sweep':
    case '待清':
      return 'sweep'
    default:
      return undefined
  }
}

export function parseHealthDocument(raw: string, path: string): HealthDocument | undefined {
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const record = value as Record<string, unknown>
      if (typeof record.at === 'string' && typeof record.ok === 'boolean' && Array.isArray(record.problems) && Array.isArray(record.warnings)) {
        return value as HealthDocument
      }
    }
  } catch {
    // fall through to undefined below
  }
  void path
  return undefined
}

/** 派单线公共键：线首正文的 sha256 前 12 位。 */
export function dispatchHash(text: string): string {
  return createHash('sha256').update(text.trim(), 'utf8').digest('hex').slice(0, 12)
}

/** 派单/回执文本校验：非空、非纯确认语、≤200 字 ≤10 行。返回一句原因或 undefined。 */
export function dispatchTextProblem(text: string): string | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0) return '派单文本不能为空'
  if (PURE_ACKNOWLEDGEMENTS.has(trimmed.toLowerCase())) return '纯确认语（收到/好的/谢谢）不许进入派单线；它不携带信息，只是社交'
  const lines = trimmed.split('\n').filter(line => line.trim().length > 0).length
  if (lines > DISPATCH_TEXT_MAX_LINES) return `单条超过 ${DISPATCH_TEXT_MAX_LINES} 行（${lines} 行）；回执给指针，报告放文件里`
  if (trimmed.length > DISPATCH_TEXT_MAX_CHARS) return `单条超过 ${DISPATCH_TEXT_MAX_CHARS} 字（${trimmed.length} 字）`
  return undefined
}

export function emptyLedgerDocument(): LedgerDocument {
  return { records: [] }
}

export function parseLedgerDocument(raw: string, path: string): LedgerDocument {
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && Array.isArray((value as LedgerDocument).records)) {
      return value as LedgerDocument
    }
  } catch {
    // fall through to the structural error below
  }
  throw new TypeError(`派单台账损坏，无法解析：${path}`)
}

/** 渲染待办板：未完成在上、归档沉底，一件事一行。 */
export function renderTodos(document: TodoDocument): string {
  const open = document.todos.filter(todo => todo.doneAt === undefined && todo.archived !== true)
  const done = document.todos.filter(todo => todo.doneAt !== undefined)
  const archived = document.todos.filter(todo => todo.archived === true)
  const lines: string[] = ['# 待办板', '', '> 全机唯一落点：一件事一行，做完删行（留档由工具自动沉底）。', '']
  lines.push('## 待办', '')
  lines.push(...(open.length === 0 ? ['（空）'] : open.map(todo => `- [ ] [${todo.id}] ${todo.text}（${todo.from} · ${todo.at}）`)))
  lines.push('', '## 已完成（留档）', '')
  lines.push(...(done.length === 0 ? ['（空）'] : done.map(todo => `- [x] [${todo.id}] ${todo.text}（${todo.from} → ${todo.doneAt}）`)))
  if (archived.length > 0) {
    lines.push('', '## 挂起归档', '')
    lines.push(...archived.map(todo => `- [${todo.id}] ${todo.text}（${todo.from} · ${todo.at}）`))
  }
  return `${lines.join('\n')}\n`
}

/** 渲染总索引：按状态分节，标出复核窗口。 */
export function renderIndex(document: IndexDocument): string {
  const byStatus = (status: IndexStatus): readonly LedgerEntry[] =>
    document.entries.filter(entry => entry.status === status)
  const lines: string[] = ['# 总索引 / 文档台账', '', '> 新建或移动时就登记；四状态：活 / 常备（180 天）/ 留档 / 待清（7 天）。', '']
  const sections: readonly [string, IndexStatus][] = [
    ['活', 'active'],
    ['常备（180 天复核）', 'standing'],
    ['留档', 'archived'],
    ['待清（7 天内处理）', 'sweep'],
  ]
  for (const [label, status] of sections) {
    const entries = byStatus(status)
    lines.push(`## ${label}`, '')
    lines.push(...(entries.length === 0
      ? ['（空）']
      : entries.map(entry => `- ${entry.path}（${entry.owner ?? '无归属'} · ${entry.at}${entry.note === undefined ? '' : ` · ${entry.note}`}）`)))
    lines.push('')
  }
  return `${lines.join('\n')}\n`
}

/** 渲染体检报告：只显示最新一份。 */
export function renderHealth(report: HealthDocument): string {
  const lines: string[] = [
    '# 体检结果',
    '',
    `- 时间：${report.at}`,
    `- 执行者：${report.from}`,
    `- 结论：${report.ok ? '✅ 通过' : '⛔ 有问题'}`,
    '',
    '## 问题', '',
    ...(report.problems.length === 0 ? ['（无）'] : report.problems.map(problem => `- ⛔ ${problem}`)),
    '',
    '## 警告', '',
    ...(report.warnings.length === 0 ? ['（无）'] : report.warnings.map(warning => `- ⚠ ${warning}`)),
  ]
  return `${lines.join('\n')}\n`
}

/** 渲染一个域的收件箱视图：最新在上。 */
export function renderInbox(domain: string, records: readonly DispatchRecord[]): string {
  const lines: string[] = [`# 收件箱：${domain}`, '', '> 派单与回执都投到这里；台账是唯一真相，本视图最新在上。', '']
  const relevant = records
    .filter(record => record.to === domain || record.from === domain)
    .flatMap((record) => {
      const entries: string[] = []
      if (record.to === domain) entries.push(`- [派单 ${record.hash}] 来自 ${record.from} · ${record.at}\n  ${record.text.replaceAll('\n', '\n  ')}`)
      if (record.from === domain && record.ackText !== undefined) entries.push(`- [回执 ${record.hash}] 来自 ${record.to} · ${record.ackAt}\n  ${record.ackText.replaceAll('\n', '\n  ')}`)
      if (record.to === domain && record.closedText !== undefined) entries.push(`- [知悉 ${record.hash}] 来自 ${record.from} · ${record.closedAt}\n  ${record.closedText.replaceAll('\n', '\n  ')}`)
      return entries
    })
  lines.push(...(relevant.length === 0 ? ['（空）'] : relevant))
  return `${lines.join('\n')}\n`
}
