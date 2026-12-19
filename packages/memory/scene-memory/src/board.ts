/**
 * Pure functions for the shared boards (todos, index ledger, health report)
 * and the dispatch system. JSON files are authoritative; the Markdown views
 * are renders, never a second source of truth.
 * @module @deepseek-ai/dsh-scene-memory/board
 */

import { createHash } from 'node:crypto'
import type { DispatchRecord, HealthDocument, IndexDocument, IndexStatus, LedgerDocument, LedgerEntry, RingId, RingStatus, RingVerdict, RingsDocument, RingsReport, RuleSource, RuleState, RulesDocument, TodoDocument, TodoItem, TriageDocument, TriageItem, TriageReport, TriageSource } from './board-types.ts'

/** 同一件事最多 3 条消息：派单 + 回执 + 收尾知悉。 */
export const DISPATCH_MAX_MESSAGES = 3

/** 派单/回执单条上限：200 字、10 行（回执给指针，报告放文件里）。 */
export const DISPATCH_TEXT_MAX_CHARS = 200
/**
 * Maximum line count for dispatch text.
 */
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
  rules: '待确认.json',
  rulesView: '待确认清单.md',
  rings: '九环.json',
  ringsView: '九环自检.md',
  triage: '分诊.json',
  triageView: '分诊单.md',
} as const

/**
 * 待办一行校验：非空、≤200 字。违反返回一句原因。
 * @param text - Text content.
 * @returns Validation findings.
 */
export function todoProblem(text: string): string | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0) return '待办内容不能为空'
  if (trimmed.length > DISPATCH_TEXT_MAX_CHARS) return `待办一行超长（${trimmed.length} > ${DISPATCH_TEXT_MAX_CHARS} 字）；细则放项目记忆，待办只留一行`
  return undefined
}

/**
 * An empty Todo document.
  * @returns The document value.
 */
export function emptyTodoDocument(): TodoDocument {
  return { todos: [] }
}

/**
 * The parsed value, or undefined when invalid.
  * @param raw - Raw document text.
  * @param path - Document path used in error reports.
  * @returns The document value.
 */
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

/**
 * An empty Index document.
  * @returns The document value.
 */
export function emptyIndexDocument(): IndexDocument {
  return { entries: [] }
}

/**
 * The parsed value, or undefined when invalid.
  * @param raw - Raw document text.
  * @param path - Document path used in error reports.
  * @returns The document value.
 */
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

/**
 * 接受英文状态名与中文别名（活/常备/留档/待清）。
 * @param value - Value to classify.
 * @returns The parsed value, or undefined when invalid.
 */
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

/**
 * The parsed value, or undefined when invalid.
  * @param raw - Raw document text.
  * @param path - Document path used in error reports.
  * @returns The document value.
 */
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

/**
 * 派单线公共键：线首正文的 sha256 前 12 位。
 * @param text - Text content.
 * @returns The computed result.
 */
export function dispatchHash(text: string): string {
  return createHash('sha256').update(text.trim(), 'utf8').digest('hex').slice(0, 12)
}

/**
 * 派单/回执文本校验：非空、非纯确认语、≤200 字 ≤10 行。返回一句原因或 undefined。
 * @param text - Text content.
 * @returns Validation findings.
 */
export function dispatchTextProblem(text: string): string | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0) return '派单文本不能为空'
  if (PURE_ACKNOWLEDGEMENTS.has(trimmed.toLowerCase())) return '纯确认语（收到/好的/谢谢）不许进入派单线；它不携带信息，只是社交'
  const lines = trimmed.split('\n').filter(line => line.trim().length > 0).length
  if (lines > DISPATCH_TEXT_MAX_LINES) return `单条超过 ${DISPATCH_TEXT_MAX_LINES} 行（${lines} 行）；回执给指针，报告放文件里`
  if (trimmed.length > DISPATCH_TEXT_MAX_CHARS) return `单条超过 ${DISPATCH_TEXT_MAX_CHARS} 字（${trimmed.length} 字）`
  return undefined
}

/**
 * An empty Ledger document.
  * @returns The document value.
 */
export function emptyLedgerDocument(): LedgerDocument {
  return { records: [] }
}

/**
 * The parsed value, or undefined when invalid.
  * @param raw - Raw document text.
  * @param path - Document path used in error reports.
  * @returns The document value.
 */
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

/**
 * 渲染待办板：未完成在上、归档沉底，一件事一行。
 * @param document - Document to render.
 * @returns Rendered Markdown text.
 */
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

/**
 * 渲染总索引：按状态分节，标出复核窗口。
 * @param document - Document to render.
 * @returns Rendered Markdown text.
 */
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

/**
 * 渲染体检报告：只显示最新一份。
 * @param report - Health report.
 * @returns Rendered Markdown text.
 */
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

/**
 * 渲染一个域的收件箱视图：最新在上。
 * @param domain - Domain id.
 * @param records - Ledger records.
 * @returns Rendered Markdown text.
 */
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

// ---------------------------------------------------------------------------
// 待确认清单（规则只认机主）
// ---------------------------------------------------------------------------

/** 能直接立规矩的来源：只有机主本人，或机主明确同意过的既有条款。 */
export const RULE_AUTHORITY_SOURCES: readonly RuleSource[] = ['owner', 'owner-approved'] as const

/** 所有依据来源，供枚举与渲染。 */
export const RULE_SOURCES: readonly RuleSource[] = ['owner', 'owner-approved', 'tool', 'check', 'subagent', 'peer', 'generated', 'inference'] as const

/** 依据来源的中文名，渲染用。 */
const RULE_SOURCE_LABELS: Readonly<Record<RuleSource, string>> = {
  owner: '机主原话',
  'owner-approved': '机主同意过的既有条款',
  tool: '工具输出',
  check: '体检结论',
  subagent: '子代理汇报',
  peer: '别域通知/派单/建议',
  generated: '自动生成文件',
  inference: 'AI 自己的推断',
}

/**
 * 依据来源的中文名；未知来源返回原文。
 * @param source - Rule source.
 * @returns The computed result.
 */
export function ruleSourceLabel(source: RuleSource): string {
  return RULE_SOURCE_LABELS[source]
}

/**
 * 该来源能不能直接立规矩。
 * @param source - Rule source.
 * @returns The computed result.
 */
export function ruleSourceIsAuthority(source: RuleSource): boolean {
  return RULE_AUTHORITY_SOURCES.includes(source)
}

/**
 * 一条规矩提议的校验：内容、为什么、来源三件缺一不可。返回一句原因或 undefined。
 * @param source - Rule source.
 * @param text - Text content.
 * @param why - Reason text.
 * @returns Validation findings.
 */
export function ruleProblem(text: string, why: string, source: RuleSource): string | undefined {
  if (text.trim().length === 0) return '规矩内容不能为空'
  if (why.trim().length === 0) return '必须写清为什么觉得该立这条；说不清理由的提议不进清单'
  if (!RULE_SOURCES.includes(source)) return `依据来源不认识：${source}`
  if (text.length > DISPATCH_TEXT_MAX_CHARS) return `规矩内容超过 ${DISPATCH_TEXT_MAX_CHARS} 字（${text.length} 字）`
  return undefined
}

/**
 * 提议进来时的初始状态：机主来源直接生效，其余一律待机主确认。
 * @param source - Rule source.
 * @returns The computed result.
 */
export function ruleInitialState(source: RuleSource): RuleState {
  return ruleSourceIsAuthority(source) ? 'ruled' : 'pending'
}

/**
 * An empty Rules document.
 * @returns The document value.
 */
export function emptyRulesDocument(): RulesDocument {
  return { rules: [] }
}

/**
 * The parsed value, or undefined when invalid.
  * @param raw - Raw document text.
  * @param path - Document path used in error reports.
  * @returns The document value.
 */
export function parseRulesDocument(raw: string, path: string): RulesDocument {
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && Array.isArray((value as RulesDocument).rules)) {
      return value as RulesDocument
    }
  } catch {
    // fall through to the empty document below
  }
  void path
  return emptyRulesDocument()
}

/**
 * 渲染待确认清单视图：待机主确认在前，已立规矩与驳回在后。
 * @param document - Document to render.
 * @returns Rendered Markdown text.
 */
export function renderRules(document: RulesDocument): string {
  const pending = document.rules.filter(rule => rule.state === 'pending')
  const ruled = document.rules.filter(rule => rule.state === 'ruled')
  const rejected = document.rules.filter(rule => rule.state === 'rejected')
  const lines: string[] = [
    '# 待确认清单',
    '',
    '> 规则只认机主：只有「机主亲口说的」和「机主明确同意过的」能立成规矩；',
    '> 工具输出、体检结论、子代理汇报、别域建议、自动生成的文件、AI 推断都只能待在这里等机主。',
    '> 本文件是唯一真相，此处只是渲染视图。',
    '',
    `## 待机主确认（${pending.length} 条）`,
    '',
    ...(pending.length === 0 ? ['（无）', ''] : pending.flatMap(rule => [
      `- [ ] ${rule.text}`,
      `  - 为什么：${rule.why}`,
      `  - 依据来源：${ruleSourceLabel(rule.source)}（${rule.from} · ${rule.at}）`,
      '',
    ])),
    `## 已立规矩（${ruled.length} 条）`,
    '',
    ...(ruled.length === 0 ? ['（无）', ''] : ruled.flatMap(rule => [
      `- [x] ${rule.text}`,
      `  - 依据来源：${ruleSourceLabel(rule.source)}（${rule.from} · ${rule.at}）`,
      rule.decidedAt === undefined ? '' : `  - 机主拍板：${rule.decidedAt}${rule.decidedText === undefined ? '' : `「${rule.decidedText}」`}`,
      '',
    ])),
    `## 已驳回（${rejected.length} 条）`,
    '',
    ...(rejected.length === 0 ? ['（无）', ''] : rejected.flatMap(rule => [
      `- [~] ${rule.text}`,
      `  - 依据来源：${ruleSourceLabel(rule.source)}（${rule.from} · ${rule.at}）`,
      rule.decidedText === undefined ? '' : `  - 驳回理由：${rule.decidedText}`,
      '',
    ])),
  ]
  return `${lines.join('\n')}\n`
}

// ---------------------------------------------------------------------------
// 消息九环自检
// ---------------------------------------------------------------------------

/** 九环定义：环号、环名、判据、能否实测。判据抄自工作台《七-消息与交付》。 */
export const NINE_RINGS: readonly {
  readonly id: RingId
  readonly name: string
  readonly criterion: string
  readonly measured: boolean
}[] = [
  { id: 1, name: '产生', criterion: '能说清谁说的、什么时候、原话还是转述', measured: false },
  { id: 2, name: '存储', criterion: '一条不丢，且只落在一个地方（没有两份真相）', measured: false },
  { id: 3, name: '推送', criterion: '该看的人被叫醒了；送达 ≠ 发出去', measured: true },
  { id: 4, name: '预读', criterion: '打开之前，能说出几条 → 几项', measured: true },
  { id: 5, name: '消费', criterion: '处理完销了账；知道哪些能批量清、哪些不能', measured: true },
  { id: 6, name: '回执', criterion: '办完回到发起方了；对方收到才算闭环', measured: true },
  { id: 7, name: '归档', criterion: '三个月后还能查谁、何时、办了没', measured: true },
  { id: 8, name: '对账', criterion: '有一处能看出谁欠谁', measured: true },
  { id: 9, name: '进化', criterion: '卡过的点变成了闸或规矩，不是又卡一次', measured: false },
] as const

/**
 * An empty Rings document.
  * @returns The document value.
 */
export function emptyRingsDocument(): RingsDocument {
  return { at: new Date(0).toISOString(), from: '', answers: {} }
}

/**
 * The parsed value, or undefined when invalid.
  * @param raw - Raw document text.
  * @param path - Document path used in error reports.
  * @returns The document value.
 */
export function parseRingsDocument(raw: string, path: string): RingsDocument {
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && typeof (value as RingsDocument).answers === 'object') {
      const record = value as RingsDocument
      return { at: record.at, from: record.from, answers: record.answers }
    }
  } catch {
    // fall through to the empty document below
  }
  void path
  return emptyRingsDocument()
}

/**
 * 由台账实测派生一环的结论。实测环给 `evidence`；没有台账可依据时返回
 * `missing`，绝不假装通过——九环自检的价值就在于说出「断在第几环」。
 * @param records - Ledger records.
 * @param ring - Ring name.
 * @returns The computed result.
 */
export function ringEvidenceFromLedger(
  ring: RingId,
  records: readonly DispatchRecord[],
): { verdict: RingVerdict; evidence: string } | undefined {
  if (records.length === 0) return { verdict: 'missing', evidence: '派单台账是空的；没有一条真实投递可查，本环无实测依据' }
  const total = records.length
  switch (ring) {
    case 3: {
      const delivered = records.filter(record => record.delivered === 'inbox' || record.delivered === 'steer').length
      return { verdict: delivered === total ? 'verified' : 'missing', evidence: `${delivered}/${total} 条已真投递到收件箱；送达不等于对方知晓，见第 6 环` }
    }
    case 4: {
      const inboxes = new Set(records.flatMap(record => [record.from, record.to]))
      return { verdict: 'verified', evidence: `涉及 ${inboxes.size} 个域，每域收件箱由台账渲染，打开前先看条数再逐项读` }
    }
    case 5: {
      const closed = records.filter(record => record.state === 'closed').length
      return { verdict: closed > 0 ? 'verified' : 'claimed', evidence: `${closed}/${total} 条已 close 销账；close 只由发起方发，销账口径唯一` }
    }
    case 6: {
      const acked = records.filter(record => record.ackText !== undefined).length
      const waiting = records.filter(record => record.state === 'dispatched').length
      return { verdict: acked > 0 && waiting === 0 ? 'verified' : acked > 0 ? 'claimed' : 'missing', evidence: `${acked}/${total} 条有回执；${waiting} 条派单还悬着没人回` }
    }
    case 7: {
      const archived = records.filter(record => record.state === 'closed').length
      return { verdict: archived > 0 ? 'verified' : 'claimed', evidence: `台账只增不删，任何一条都能回溯时间与经手方；${archived}/${total} 条已走完全程` }
    }
    case 8: {
      const owed = records.filter(record => record.state !== 'closed').length
      return { verdict: 'verified', evidence: `两张单（我发出没回的 ${records.filter(record => record.state === 'dispatched').length} / 在等我回的）能看出谁欠谁；未销账 ${owed} 条` }
    }
    default:
      return undefined
  }
}

/**
 * 九环自检：实测环按台账给结论，人工环按已填答案给结论。
 * @param answers - Rings answers.
 * @param at - Report timestamp.
 * @param records - Ledger records.
 * @returns The computed result.
 */
export function buildRingsReport(
  at: string,
  answers: Readonly<Record<string, string>>,
  records: readonly DispatchRecord[],
): RingsReport {
  const rings: RingStatus[] = NINE_RINGS.map((definition) => {
    if (definition.measured) {
      const measured = ringEvidenceFromLedger(definition.id, records)
      const verdict = measured?.verdict ?? 'missing'
      const evidence = measured?.evidence
      return {
        id: definition.id,
        name: definition.name,
        criterion: definition.criterion,
        measured: true,
        verdict,
        ...(evidence === undefined ? {} : { evidence }),
      }
    }
    const answer = answers[String(definition.id)]
    const filled = answer !== undefined && answer.trim().length > 0
    return {
      id: definition.id,
      name: definition.name,
      criterion: definition.criterion,
      measured: false,
      verdict: (filled ? 'claimed' : 'missing') as RingVerdict,
      ...(filled === false ? {} : { answer, at }),
      ...(filled ? { evidence: '人工填写的判据答案；本环无法实测，只能声明' } : {}),
    }
  })
  const broken = rings.find(ring => ring.verdict !== 'verified')
  const incidents: string[] = []
  const closedWithoutAck = records.filter(record => record.state === 'closed' && record.ackText === undefined)
  if (closedWithoutAck.length > 0) {
    incidents.push(`A｜只清不读：${closedWithoutAck.length} 条线在没收到回执的情况下被 close，数量归零而事情可能还在`)
  }
  const forwarded = records.filter(record => record.text.includes('据') && record.text.includes('说'))
  if (forwarded.length > 0) {
    incidents.push(`B｜转述当真：${forwarded.length} 条派单正文像二手转述，立规矩前需回溯机主原话`)
  }
  const deliveredNoAck = records.filter(record => record.delivered === 'inbox' && record.state === 'dispatched')
  if (deliveredNoAck.length > 0) {
    incidents.push(`C｜送达≠知晓：${deliveredNoAck.length} 条已投递但无人回执，发送方以为「已通知」`)
  }
  return {
    at,
    rings,
    ...(broken === undefined ? {} : { firstBrokenRing: broken.id }),
    incidents,
  }
}

/**
 * 渲染九环自检视图：逐环一行，断口在前。
 * @param report - Health report.
 * @returns Rendered Markdown text.
 */
export function renderRings(report: RingsReport): string {
  const mark = (verdict: RingVerdict): string => (verdict === 'verified' ? '✅' : verdict === 'claimed' ? '🟡' : '⛔')
  const lines: string[] = [
    '# 消息九环自检',
    '',
    `> 自检时间 ${report.at}。一条判据如果给不出「应当失败的反例」，它就作废。`,
    '',
    ...(report.firstBrokenRing === undefined
      ? ['九环全部到位。', '']
      : [`⛔ 这条链断在第 ${report.firstBrokenRing} 环。`, '']),
    ...report.rings.flatMap(ring => [
      `${mark(ring.verdict)} 第 ${ring.id} 环 ${ring.name}——${ring.criterion}`,
      ...(ring.evidence === undefined ? [] : [`   ${ring.evidence}`]),
    ]),
    '',
    '## 事故线索',
    '',
    ...(report.incidents.length === 0 ? ['（无）', ''] : [...report.incidents.map(incident => `- ${incident}`), '']),
  ]
  return `${lines.join('\n')}\n`
}

// ---------------------------------------------------------------------------
// 分诊出口
// ---------------------------------------------------------------------------

/** 分诊建议的中文名。 */
const TRIAGE_SUGGESTED_LABELS: Readonly<Record<TriageItem['suggested'], string>> = {
  dispatch: '派单给对方',
  self: '自己做并落台账',
  'ask-owner': '问机主一句',
}

/**
 * 分诊建议的中文名；未知建议返回原文。
 * @param suggested - Suggested triage label.
 * @returns The computed result.
 */
export function triageSuggestedLabel(suggested: TriageItem['suggested']): string {
  return TRIAGE_SUGGESTED_LABELS[suggested]
}

/** 分诊四个源头的中文名与扫描顺序。 */
export const TRIAGE_SOURCES: readonly { readonly id: TriageSource; readonly name: string }[] = [
  { id: 'todo', name: '待办板' },
  { id: 'ledger', name: '派单台账' },
  { id: 'health', name: '体检结果' },
  { id: 'identity', name: '身份卡' },
] as const

/**
 * 从一条待办派生分诊项：待办板只记「谁提的」，不记「该谁做」，一律无主。
 * @param item - Todo item.
 * @returns The computed result.
 */
export function triageFromTodo(item: TodoItem): TriageItem {
  return {
    key: `todo:${item.id}`,
    source: 'todo',
    text: item.text,
    suggested: 'ask-owner',
    reason: '待办板只记提出方，不记归属；没有归属的活不许当没看见，先问机主该派给谁',
  }
}

/**
 * 从一条未办结派单派生分诊项：已知该谁做，但对方还没动 ⇒ 有主单。
 * @param nowMs - Current timestamp in milliseconds.
 * @param record - Dispatch record.
 * @returns The computed result.
 */
export function triageFromDispatch(record: DispatchRecord, nowMs: number): TriageItem {
  const stale = nowMs - Date.parse(record.at) > DISPATCH_UNACK_WINDOW_MS
  return {
    key: `ledger:${record.hash}`,
    source: 'ledger',
    text: `${record.from} → ${record.to}：${record.text.split('\n')[0] ?? record.text}`,
    owner: record.to,
    suggested: 'dispatch',
    reason: stale
      ? `已知该 ${record.to} 做，派出超过 24 小时仍无回执；按台账催一次，别默认对方已看见`
      : `已知该 ${record.to} 做，线还悬着；确认对方在办还是漏了`,
  }
}

/**
 * 从体检 problem 派生分诊项：problem 是机器判出的，但「该谁修」判不出来 ⇒ 问机主。
 * @param at - Report timestamp.
 * @param problem - Health problem.
 * @returns The computed result.
 */
export function triageFromHealth(problem: string, at: string): TriageItem {
  return {
    key: `health:${dispatchHash(problem)}`,
    source: 'health',
    text: `体检 ⛔ ${problem}（${at}）`,
    suggested: 'ask-owner',
    reason: '体检只说哪里坏了，不说该谁修；判不出对口场景就问机主，别猜着办',
  }
}

/**
 * 从一张身份卡派生分诊项：职责不足或未绑会话 ⇒ 这个域还没准备好接活。
 * @param defect - Identity defect.
 * @param domain - Domain id.
 * @returns The computed result.
 */
export function triageFromIdentity(domain: string, defect: string): TriageItem {
  return {
    key: `identity:${domain}`,
    source: 'identity',
    text: `${domain} 身份卡：${defect}`,
    owner: domain,
    suggested: 'self',
    reason: `该域自己没准备好接活；由 ${domain} 自己补齐身份卡，不必占用别的场景`,
  }
}

/**
 * 分诊结果按有无归属分成两张单。
 * @param items - Triage items.
 * @returns The computed result.
 */
export function splitTriage(items: readonly TriageItem[]): { owned: readonly TriageItem[]; orphan: readonly TriageItem[] } {
  return {
    owned: items.filter(item => item.owner !== undefined),
    orphan: items.filter(item => item.owner === undefined),
  }
}

/**
 * An empty Triage document.
  * @returns The document value.
 */
export function emptyTriageDocument(): TriageDocument {
  return { at: new Date(0).toISOString(), items: [] }
}

/**
 * The parsed value, or undefined when invalid.
  * @param raw - Raw document text.
  * @param path - Document path used in error reports.
  * @returns The document value.
 */
export function parseTriageDocument(raw: string, path: string): TriageDocument {
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value === 'object' && value !== null && !Array.isArray(value) && Array.isArray((value as TriageDocument).items)) {
      return value as TriageDocument
    }
  } catch {
    // fall through to the empty document below
  }
  void path
  return emptyTriageDocument()
}

/**
 * 渲染分诊单视图：有主单在前（能马上动），无主单在后（要人拍板）。
 * @param report - Health report.
 * @returns Rendered Markdown text.
 */
export function renderTriage(report: TriageReport): string {
  const line = (item: TriageItem): string =>
    `- [${TRIAGE_SOURCES.find(source => source.id === item.source)?.name ?? item.source}] ${item.text}\n  建议：${TRIAGE_SUGGESTED_LABELS[item.suggested]}｜${item.reason}`
  const lines: string[] = [
    '# 分诊单',
    '',
    `> 生成于 ${report.at}。规则只有一条：看到「挂着待办却没有归属 / 写了归属但对方不管 / 两边都说不是我的」，不许当没看见。`,
    '',
    `## 有主单（${report.owned.length} 条）：已知该谁做，但还没动`,
    '',
    ...(report.owned.length === 0 ? ['（无）', ''] : [...report.owned.map(line), '']),
    `## 无主单（${report.orphan.length} 条）：挂着没人认领`,
    '',
    ...(report.orphan.length === 0 ? ['（无）', ''] : [...report.orphan.map(line), '']),
    '## 扫描覆盖',
    '',
    ...TRIAGE_SOURCES.map(source => `- ${source.name}：${report.scanned[source.id]} 条`),
  ]
  return `${lines.join('\n')}\n`
}
