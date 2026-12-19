/**
 * Filesystem-backed store for scene memory. All user data lives under the
 * harness home. Archive writes are additive; no path here removes a file or
 * replaces an existing archive snapshot.
 * @module @deepseek-ai/dsh-scene-memory/store
 */

import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { appendFile, copyFile, mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { dshPath } from '@deepseek-ai/dsh-home-paths'
import {
  byteLength,
  emptyHandoff,
  isIndexState,
  oversizeWarn,
  positioningExcerpt,
  renderHandoff,
  summarizeHandoff,
  validateHandoffBytes,
  validateIdentity,
  validateWriteBack,
} from './handoff.ts'
import {
  BOARD_FILES,
  DISPATCH_MAX_MESSAGES,
  DISPATCH_UNACK_WINDOW_MS,
  NINE_RINGS,
  RULE_AUTHORITY_SOURCES,
  buildRingsReport,
  dispatchHash,
  dispatchTextProblem,
  emptyIndexDocument,
  emptyLedgerDocument,
  emptyRingsDocument,
  emptyRulesDocument,
  emptyTodoDocument,
  parseHealthDocument,
  parseIndexDocument,
  parseLedgerDocument,
  parseRingsDocument,
  parseRulesDocument,
  parseTodoDocument,
  renderHealth,
  renderIndex,
  renderInbox,
  renderRings,
  renderRules,
  renderTodos,
  renderTriage,
  ruleInitialState,
  ruleProblem,
  splitTriage,
  todoProblem,
  triageFromDispatch,
  triageFromHealth,
  triageFromIdentity,
  triageFromTodo,
} from './board.ts'
import type { DispatchRecord, HealthDocument, IndexDocument, IndexStatus, LedgerDocument, LedgerEntry, LedgerView, RingId, RingsDocument, RingsReport, RuleProposal, RuleSource, RulesDocument, RulesView, TodoDocument, TodoItem, TriageDocument, TriageItem, TriageReport, TriageSource } from './board-types.ts'
import type {
  BindingRow,
  BindingStatus,
  CheckFinding,
  CheckReport,
  Decision,
  ExceptionEntry,
  Handoff,
  HandoffProjectRef,
  HandoffSummary,
  Identity,
  IndexEntry,
  IndexState,
  RotateResult,
  CandidateKind,
  CandidateRecord,
  SceneExecutor,
  SceneExecutorView,
  SkillRecord,
} from './types.ts'
import {
  HANDOFF_FILE_MAX_BYTES,
  HANDOFF_FRESH_WINDOW_MS,
  HANDOFF_MAX_BYTES,
  MIN_CORE_DUTIES,
  NOTICE_BOARD_MAX_BYTES,
  PROJECT_MEMORY_MAX_BYTES,
} from './types.ts'

/** Directory names inside one domain. */
const FILES = {
  handoff: 'handoff.json',
  handoffView: '交接.md',
  decisions: 'decisions.md',
  identity: 'identity.json',
  positionCard: '定位卡.md',
  candidates: '候选写回.json',
  skills: 'skills',
  index: 'index.md',
  projects: 'projects',
  archive: 'archive',
} as const

/** Shared-layer file names, rooted at the memory root, outside every domain. */
const SHARED = {
  dir: '_shared',
  notices: '跨场景通知.md',
  archiveDir: 'archive',
  exceptions: '例外.json',
  bindings: 'session-bindings.json',
  executors: 'scene-executors.json',
} as const

const AUDIT_DIR = '_audit'
const AUDIT_FILE = '写入日志.jsonl'

const INJECTION_MAX_BYTES = 512

/** Pointer kept in the active notice board after entries move to the archive. */
const NOTICE_ARCHIVE_POINTER = '> 更早的通知已归档到 _shared/archive/（notice-*.md）。'

/** Required sections of one scene-private skill body. */
const SKILL_SECTIONS = ['## 触发', '## 步骤', '## 验证', '## 反例'] as const

/** Validate a skill body's required structure; return a reason when invalid. */
function skillTextProblem(text: string): string | undefined {
  for (const marker of SKILL_SECTIONS) {
    const start = text.indexOf(marker)
    if (start < 0) return `技能缺少 ${marker} 小节`
    const after = text.slice(start + marker.length)
    const next = after.indexOf('\n## ')
    const body = (next < 0 ? after : after.slice(0, next)).trim()
    if (body === '') return `技能 ${marker} 小节不能为空`
  }
  return undefined
}

/** Display name of a skill body: its first level-one heading, else the fallback. */
function skillNameOf(text: string, fallback: string): string {
  for (const line of text.split('\n')) {
    if (line.startsWith('# ')) {
      const name = line.slice(2).trim()
      if (name !== '') return name
    }
  }
  return fallback
}

/** Filesystem failure with a stable code for command rendering. */
export type StoreErrorCode =
  | 'DOMAIN_INVALID'
  | 'DOMAIN_EXISTS'
  | 'DOMAIN_MISSING'
  | 'DOMAIN_FOREIGN'
  | 'HANDOFF_INVALID'
  | 'WRITEBACK_INVALID'
  | 'BOARD_INVALID'
  | 'DISPATCH_INVALID'
  | 'DISPATCH_DUPLICATE'
  | 'IO_ERROR'

/** Error raised by scene-memory store operations. */
export class SceneMemoryError extends HarnessError {
  override readonly code: StoreErrorCode

  constructor(code: StoreErrorCode, message: string) {
    super(message, code)
    this.code = code
  }
}

/** Result of `initialize`. */
export interface InitializeResult {
  readonly domain: string
  readonly created: boolean
  readonly root: string
}

/** Result of updating one task row's status cell. */
export interface TaskStatusUpdateResult {
  /** Domain whose project file was updated. */
  readonly domain: string
  /** Bare project file name that was rewritten. */
  readonly file: string
  /** Task id that was matched. */
  readonly id: string
  /** Status written into the fourth column. */
  readonly status: string
  /** Full file contents after the write. */
  readonly content: string
}

/** Result of a handoff write, including the snapshot it archived first. */
export interface HandoffWriteResult {
  readonly domain: string
  readonly snapshot: string | undefined
  readonly handoff: Handoff
}

/** Result of binding a domain, including §〇 freshness. */
export interface UseResult {
  readonly domain: string
  readonly handoffAgeMs: number | undefined
  readonly stale: boolean
  /** 绑定时记录的域指纹前 12 位。 */
  readonly fingerprint?: string
  /** true 表示这次绑定从另一个会话手里接管了域。 */
  readonly takeover?: boolean
  /** 被接管的旧会话 id，仅 takeover 时给出。 */
  readonly previousSessionId?: string
}

/** Result of claiming a domain by the current session id. */
export interface ClaimResult {
  readonly domain: string
  readonly identity: Identity | undefined
  readonly handoff: Handoff
  readonly stale: boolean
  /** true when this call performed the binding; false when the domain was already bound. */
  readonly claimed: boolean
  /** 域指纹前 12 位，供验证闭环复述。 */
  readonly fingerprint?: string
  /** 本次完成绑定的会话 id。 */
  readonly boundSession?: string
  /** true 表示本次从另一个会话手里接管了域。 */
  readonly takeover?: boolean
  /** 被接管的旧会话 id，仅 takeover 时给出。 */
  readonly previousSessionId?: string
}

/** One row of the aggregate identity index. */
export interface IdentityMapRow {
  readonly domain: string
  readonly title: string | undefined
  readonly sessionId: string | undefined
  readonly cardPath: string | undefined
  readonly duties: number
}

/** One domain row for `list`. */
export interface DomainRow {
  readonly domain: string
  readonly missing: readonly string[]
}

/**
 * Whether a domain id is a safe single path segment, allowing Unicode letters and digits.
 * @param value - Value to classify.
 * @returns The evaluated result.
 */
export function isDomainId(value: string): boolean {
  return value.length > 0 && /^[\p{L}\p{N}_-]+$/u.test(value) && value !== '.' && value !== '..'
}

/** Reject anything but a bare file name inside a domain's projects directory. */
function validateProjectFileName(name: string): void {
  if (name === '' || name === '.' || name === '..' || name.includes('..')
    || name.includes('/') || name.includes('\\')) {
    throw new SceneMemoryError('IO_ERROR', `invalid project file name: ${name}`)
  }
}

/** Reject task ids that cannot be matched safely inside a Markdown table cell. */
function validateTaskId(id: string): void {
  if (!/^[\p{L}\p{N}._-]+$/u.test(id) || id.length > 64) {
    throw new SceneMemoryError('BOARD_INVALID', `invalid task id: ${id}`)
  }
}

/** Atomic UTF-8 write: stage beside the target, then rename over it. */
async function atomicWrite(path: string, content: string): Promise<void> {
  const stage = `${path}.${process.pid}.tmp`
  await writeFile(stage, content, 'utf8')
  await rename(stage, path)
}

/** Whether a parsed JSON value is a plain object record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 解析绑定表；无效行跳过，坏文件按空表处理。 */
function parseBindings(raw: string): Map<string, BindingRow> {
  const rows = new Map<string, BindingRow>()
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return rows
  }
  if (!isRecord(value) || !isRecord(value.bindings)) return rows
  for (const [sessionId, entry] of Object.entries(value.bindings)) {
    if (sessionId.length === 0 || !isRecord(entry)) continue
    if (typeof entry.domain !== 'string' || !isDomainId(entry.domain)) continue
    if (typeof entry.boundAt !== 'string' || typeof entry.fingerprint !== 'string') continue
    rows.set(sessionId, { domain: entry.domain, boundAt: entry.boundAt, fingerprint: entry.fingerprint })
  }
  return rows
}

/** Whether serialized handoff text equals the empty template. */
function isEmptyHandoffText(raw: string): boolean {
  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value)) return false
    const record = value
    return record.lastHandover === ''
      && Array.isArray(record.projects) && record.projects.length === 0
      && Array.isArray(record.changes) && record.changes.length === 0
      && Array.isArray(record.next) && record.next.length === 0
      && Array.isArray(record.blockers) && record.blockers.length === 0
  } catch {
    return false
  }
}

/** Read a UTF-8 file, returning undefined when it does not exist. */
async function readIfPresent(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

/** List markdown files directly inside a directory; missing directory yields nothing. */
async function listMarkdown(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true })
    return entries.filter(entry => entry.isFile() && entry.name.endsWith('.md')).map(entry => join(directory, entry.name))
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

/** Split a notice board body into its preamble and single-entry blocks, newest first. */
function noticeBoardBlocks(body: string): { preamble: string; entries: string[] } {
  const preamble: string[] = []
  const entries: string[] = []
  let current: string[] | undefined
  for (const line of body.split('\n')) {
    if (line.startsWith('- ')) {
      if (current !== undefined) entries.push(current.join('\n'))
      current = [line]
    } else if (current !== undefined) {
      current.push(line)
    } else if (line.trim() !== NOTICE_ARCHIVE_POINTER) {
      preamble.push(line)
    }
  }
  if (current !== undefined) entries.push(current.join('\n'))
  return {
    preamble: preamble.join('\n').trim(),
    entries: entries.map(block => block.trimEnd()),
  }
}

/** Render the notice board: header, preamble, archive pointer, newest entry, then kept entries. */
function renderNoticeBoard(head: string, preamble: string, entry: string, kept: readonly string[]): string {
  const parts = [head.trimEnd(), '', NOTICE_ARCHIVE_POINTER]
  if (preamble !== '') parts.push('', preamble)
  parts.push('', entry.trimEnd(), ...kept)
  return `${parts.join('\n')}\n`.replace(/\n{3,}/gu, '\n\n')
}

/** UTF-8 byte size of a file; missing files count as zero. */
async function byteSize(path: string): Promise<number> {
  const info = await stat(path).catch(() => undefined)
  return info?.size ?? 0
}

/**
 * Stable sha256 fingerprint over the canonical identity fields.
 * @param identity - Identity document.
 * @returns The computed result.
 */
export function identityFingerprint(identity: Omit<Identity, 'fingerprint'>): string {
  const canonical = JSON.stringify({
    id: identity.id,
    title: identity.title,
    duties: [...identity.duties],
    boundaries: identity.boundaries,
    sessionId: identity.sessionId ?? null,
    cardPath: identity.cardPath ?? null,
  })
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

/** Parse and structurally validate a handoff document. */
function parseHandoff(raw: string, path: string): Handoff {
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw new SceneMemoryError('HANDOFF_INVALID', `handoff is not valid JSON: ${path}`)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SceneMemoryError('HANDOFF_INVALID', `handoff is not an object: ${path}`)
  }
  const record = value as Record<string, unknown>
  if (typeof record.lastHandover !== 'string') {
    throw new SceneMemoryError('HANDOFF_INVALID', `handoff.lastHandover is not a string: ${path}`)
  }
  const list = (key: string): unknown[] => {
    const found = record[key]
    return Array.isArray(found) ? found : []
  }
  const texts = (key: string): string[] => list(key)
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item))
    .map(item => item.text)
    .filter((text): text is string => typeof text === 'string')
  const projects: Handoff['projects'] = list('projects')
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null && !Array.isArray(item))
    .filter(item => typeof item.id === 'string' && typeof item.title === 'string')
    .map((item): HandoffProjectRef => {
      const state: IndexState = isIndexState(item.state) ? item.state : 'active'
      return { id: item.id as string, title: item.title as string, state }
    })
  return {
    lastHandover: record.lastHandover,
    projects,
    changes: texts('changes').map(text => ({ text })),
    next: texts('next').map(text => ({ text })),
    blockers: texts('blockers').map(text => ({ text })),
    ...(typeof record.updatedAt === 'string' ? { updatedAt: record.updatedAt } : {}),
  }
}

/**
 * Scene memory service. Owns one data set under the harness home: domains,
 * their handoffs, appended decisions, identity cards, indexes, and archives.
 */
export class SceneMemoryStore extends Service {
  /** 按会话隔离的 §〇 摘要缓存；唯一写入者是 refreshSummaryFor。 */
  private readonly summaryBySession = new Map<string, HandoffSummary>()

  /** 被抢占会话的一次性接管提示，读出即清除。 */
  private readonly takeoverNotices = new Map<string, string>()

  /** 绑定表读-改-写的串行链；失败不污染后续操作。 */
  private bindingsQueue: Promise<void> = Promise.resolve()

  /** 进程主会话：单会话进程的首次认领者，或 useDomain 绑域身份卡声明的会话。 */
  private primarySessionId = 'process-main'

  constructor(ctx: Context) {
    super(ctx, 'sceneMemory')
  }

  /**
   * Absolute root for one domain's directory.
   * @param domain - Domain id.
   * @returns The computed result.
   */
  domainRoot(domain: string): string {
    if (!isDomainId(domain)) throw new SceneMemoryError('DOMAIN_INVALID', `invalid domain id: ${domain}`)
    return dshPath('data', 'memory', domain)
  }

  /** Absolute root holding the current-domain marker. */
  private controlRoot(): string {
    return dshPath('state', 'scene-memory')
  }

  /** Choose an archive snapshot name that does not exist yet, so writes never overwrite. */
  private async nextSnapshotName(root: string): Promise<string> {
    const base = Date.now()
    const directory = join(root, FILES.archive)
    let sequence = 0
    while (true) {
      const name = sequence === 0
        ? `handoff-${base}.json`
        : `handoff-${base}-${sequence}.json`
      const info = await stat(join(directory, name)).catch(() => undefined)
      if (info === undefined) return name
      sequence += 1
    }
  }

  /**
   * List domain ids that exist on disk. Underscore-prefixed roots are shared-layer, not domains.
   * @returns The computed result.
   */
  async domains(): Promise<string[]> {
    const root = dshPath('data', 'memory')
    try {
      const entries = await readdir(root, { withFileTypes: true })
      return entries
        .filter(entry => entry.isDirectory() && !entry.name.startsWith('_'))
        .map(entry => entry.name)
        .sort()
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }

  /** Shared-layer root, holding the notice board and the exception list. */
  private sharedRoot(): string {
    return dshPath('data', 'memory', SHARED.dir)
  }

  /** 绑定表路径，位于控制层，任何域之外。 */
  private bindingsPath(): string {
    return join(this.sharedRoot(), SHARED.bindings)
  }

  /** Shared executor preference path, readable by the Host agent for any scene. */
  private executorsPath(): string {
    return join(this.sharedRoot(), SHARED.executors)
  }

  /** Read the executor map, dropping malformed domains and unknown choices. */
  private async readExecutors(): Promise<Record<string, SceneExecutor>> {
    const raw = await readIfPresent(this.executorsPath())
    if (raw === undefined) return {}
    try {
      const value: unknown = JSON.parse(raw)
      if (!isRecord(value) || !isRecord(value.executors)) return {}
      const result: Record<string, SceneExecutor> = {}
      for (const [domain, executor] of Object.entries(value.executors)) {
        if (!isDomainId(domain)) continue
        if (executor === 'workbuddy' || executor === 'qwen') result[domain] = executor
      }
      return result
    } catch {
      return {}
    }
  }

  /** 串行执行绑定表的读-改-写；单次失败不污染后续操作。 */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.bindingsQueue.then(task, task)
    this.bindingsQueue = result.then(() => undefined, () => undefined)
    return result
  }

  /** 只读绑定表；表不存在返回 undefined，不触发迁移。 */
  private async readBindingsOnly(): Promise<Map<string, BindingRow> | undefined> {
    const raw = await readIfPresent(this.bindingsPath())
    return raw === undefined ? undefined : parseBindings(raw)
  }

  /**
   * 读绑定表。表不存在而 current-domain 存在时，把该域复制为当前会话的行；
   * current-domain 原样保留，此后绑定表为唯一真相源。
   */
  private async loadBindings(sessionId: string): Promise<Map<string, BindingRow>> {
    const existing = await this.readBindingsOnly()
    if (existing !== undefined) return existing
    const legacy = await this.currentDomain()
    const rows = new Map<string, BindingRow>()
    if (legacy === undefined) return rows
    const row: BindingRow = {
      domain: legacy,
      boundAt: new Date().toISOString(),
      fingerprint: await this.domainFingerprint(legacy),
    }
    rows.set(sessionId, row)
    await this.persistBindings(rows)
    return rows
  }

  /** 整表覆盖写，调用方须在 enqueue 内完成读-改-写。 */
  private async persistBindings(rows: Map<string, BindingRow>): Promise<void> {
    await mkdir(this.sharedRoot(), { recursive: true })
    await atomicWrite(this.bindingsPath(), `${JSON.stringify({ bindings: Object.fromEntries(rows) }, null, 2)}\n`)
  }

  /** 域指纹：身份卡 sha256 前 12 位，无身份卡时对域名取 sha256 前 12 位。 */
  private async domainFingerprint(domain: string): Promise<string> {
    const identity = await this.readIdentity(domain).catch(() => undefined)
    if (identity !== undefined && identity.fingerprint.length > 0) return identity.fingerprint.slice(0, 12)
    return createHash('sha256').update(domain, 'utf8').digest('hex').slice(0, 12)
  }

  /** 域的 §〇 变化后，刷新所有持有该域的会话摘要。 */
  private async refreshSessionsBoundTo(domain: string): Promise<void> {
    for (const [sessionId, row] of await this.bindings()) {
      if (row.domain === domain) await this.refreshSummaryFor(sessionId)
    }
  }

  /** 把域身份卡改绑到新会话并回写，使卡上的 sessionId 与绑定表一致。 */
  private async retargetIdentity(domain: string, sessionId: string): Promise<void> {
    const identity = await this.readIdentity(domain).catch(() => undefined)
    if (identity === undefined || identity.sessionId === sessionId) return
    const input: Omit<Identity, 'fingerprint'> = {
      id: identity.id,
      title: identity.title,
      duties: [...identity.duties],
      boundaries: identity.boundaries,
      sessionId,
      ...(identity.cardPath === undefined ? {} : { cardPath: identity.cardPath }),
    }
    await this.persistIdentity(domain, await this.buildIdentity(input))
  }

  /** Append one line to the write audit log. Audit failures never block the write itself. */
  private async appendAudit(action: string, domain: string, extra: Record<string, string> = {}): Promise<void> {
    const line = `${JSON.stringify({ ts: new Date().toISOString(), action, domain, ...extra })}\n`
    try {
      await mkdir(dshPath('data', 'memory', AUDIT_DIR), { recursive: true })
      await appendFile(dshPath('data', 'memory', AUDIT_DIR, AUDIT_FILE), line, 'utf8')
    } catch {
      // The audit trail is best effort; the write itself must not fail because of it.
    }
  }

  /**
   * Scene sovereignty: once a domain is bound, write paths accept only that
   * domain. Other scenes' memory is read-only here; corrections go through
   * the notice board, never a direct write. With a session id the binding
   * table is the sole authority; without one the legacy current-domain
   * marker keeps single-session processes safe.
   */
  private async assertWritable(domain: string, sessionId?: string): Promise<void> {
    if (sessionId !== undefined) {
      const bound = await this.bindingFor(sessionId)
      if (bound !== undefined && bound !== domain) {
        throw new SceneMemoryError('DOMAIN_FOREIGN', `session ${sessionId} is bound to ${bound}, not ${domain}; post a notice instead of writing`)
      }
      return
    }
    const current = await this.currentDomain()
    if (current !== undefined && current !== domain) {
      throw new SceneMemoryError('DOMAIN_FOREIGN', `domain ${domain} is not the bound domain ${current}; post a notice instead of writing`)
    }
  }

  /**
   * Create a domain skeleton. An existing handoff is left untouched.
   * @param domain - Domain id.
   * @returns The computed result.
   */
  async initialize(domain: string): Promise<InitializeResult> {
    const root = this.domainRoot(domain)
    const handoffPath = join(root, FILES.handoff)
    const existing = await readIfPresent(handoffPath)
    await mkdir(join(root, FILES.projects), { recursive: true })
    await mkdir(join(root, FILES.archive), { recursive: true })
    const created = existing === undefined
    if (created) {
      const handoff = emptyHandoff()
      await atomicWrite(handoffPath, `${JSON.stringify(handoff, null, 2)}\n`)
      await atomicWrite(join(root, FILES.handoffView), renderHandoff(handoff))
      await atomicWrite(join(root, FILES.decisions), '')
      await atomicWrite(join(root, FILES.index), '# 文件索引\n')
    }
    const positionPath = join(root, FILES.positionCard)
    if (await readIfPresent(positionPath) === undefined) {
      await atomicWrite(positionPath, [
        '# 定位卡',
        '',
        '## §一 管什么 / 不管什么',
        '',
        '- 管：待补（人写）',
        '- 不管：待补（人写）',
        '',
        '## §二 干活入口',
        '',
        '- 交接：交接.md',
        '- 决策：decisions.md',
        '- 项目记忆：projects/',
        '- 归档：archive/',
        '- 索引：index.md',
        '',
      ].join('\n'))
    }
    return { domain, created, root }
  }

  /**
   * Read one domain's §〇 handoff.
   * @param domain - Domain id.
   * @returns The computed result.
   */
  async readHandoff(domain: string): Promise<Handoff> {
    const path = join(this.domainRoot(domain), FILES.handoff)
    const raw = await readIfPresent(path)
    if (raw === undefined) throw new SceneMemoryError('DOMAIN_MISSING', `domain not initialized: ${domain}`)
    return parseHandoff(raw, path)
  }

  /**
   * Write a new §〇. The previous version is copied into `archive/` before the
   * current file changes; existing snapshots are never overwritten or removed.
   * Each snapshot is registered in the file index at write time.
   * @param domain - Domain id.
   * @param handoff - Handoff document.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async writeHandoff(domain: string, handoff: Handoff, sessionId?: string): Promise<HandoffWriteResult> {
    await this.assertWritable(domain, sessionId)
    const findings = validateHandoffBytes(handoff, FILES.handoff)
    if (findings.length > 0) {
      throw new SceneMemoryError('HANDOFF_INVALID', findings.map(finding => finding.message).join('; '))
    }
    const root = this.domainRoot(domain)
    const handoffPath = join(root, FILES.handoff)
    const previous = await readIfPresent(handoffPath)
    let snapshot: string | undefined
    if (previous !== undefined && !isEmptyHandoffText(previous)) {
      const stamp = await this.nextSnapshotName(root)
      snapshot = join(root, FILES.archive, stamp)
      await copyFile(handoffPath, snapshot, constants.COPYFILE_EXCL)
      await this.appendIndexEntry(domain, { path: snapshot, state: 'archived' })
    }
    const stamped: Handoff = { ...handoff, updatedAt: new Date().toISOString() }
    const projectCount = await this.countMarkdown(root, FILES.projects)
    const archiveCount = await this.countMarkdown(root, FILES.archive)
    const overview = [
      `项目记忆 ${projectCount} 份 · 归档 ${archiveCount} 份 · 索引 ${FILES.index}`,
      '身份卡 / 全貌由工具生成；跨场景协作走通知板。',
    ]
    await atomicWrite(handoffPath, `${JSON.stringify(stamped, null, 2)}\n`)
    await atomicWrite(join(root, FILES.handoffView), renderHandoff(stamped, overview))
    await this.appendAudit('handoff', domain, { snapshot: snapshot ?? '' })
    await this.refreshSessionsBoundTo(domain)
    return { domain, snapshot, handoff: stamped }
  }

  /** Count markdown files directly inside a domain subdirectory. */
  private async countMarkdown(root: string, name: string): Promise<number> {
    try {
      const entries = await readdir(join(root, name), { withFileTypes: true })
      return entries.filter(entry => entry.isFile() && entry.name.endsWith('.md')).length
    } catch {
      return 0
    }
  }

  /**
   * Append one line to the file index; existing lines are never rewritten.
   * @param domain - Domain id.
   * @param entry - Index entry.
   */
  async appendIndexEntry(domain: string, entry: IndexEntry): Promise<void> {
    const path = join(this.domainRoot(domain), FILES.index)
    const current = (await readIfPresent(path)) ?? '# 文件索引\n'
    const next = `${current.trimEnd()}\n- ${entry.path}（${entry.state}）\n`
    await atomicWrite(path, next)
  }

  /**
   * Append one write-back payload to the durable decisions log.
   * @param domain - Domain id.
   * @param sessionId - Session id.
   * @param text - Text content.
   * @returns The computed result.
   */
  async appendDecision(domain: string, text: string, sessionId?: string): Promise<Decision> {
    await this.assertWritable(domain, sessionId)
    const findings = validateWriteBack(text, FILES.decisions)
    if (findings.length > 0) {
      throw new SceneMemoryError('WRITEBACK_INVALID', findings.map(finding => finding.message).join('; '))
    }
    const root = this.domainRoot(domain)
    const path = join(root, FILES.decisions)
    const current = (await readIfPresent(path)) ?? ''
    const decision: Decision = { text, at: new Date().toISOString() }
    const block = `## ${decision.at}\n\n${text.trimEnd()}\n\n`
    const next = current.length === 0 ? block : `${current.trimEnd()}\n\n${block}`
    await atomicWrite(path, next)
    await this.appendAudit('decision', domain)
    return decision
  }

  /**
   * Read one domain's candidate write-backs; a missing file means none.
   * @param domain - Domain id.
   * @returns The computed result.
   */
  async candidates(domain: string): Promise<readonly CandidateRecord[]> {
    const raw = await readIfPresent(join(this.domainRoot(domain), FILES.candidates))
    if (raw === undefined) return []
    try {
      const value: unknown = JSON.parse(raw)
      if (typeof value === 'object' && value !== null && Array.isArray((value as { candidates?: unknown }).candidates)) {
        return (value as { candidates: CandidateRecord[] }).candidates
      }
    } catch {
      // fall through to the structural error below
    }
    throw new SceneMemoryError('BOARD_INVALID', `候选写回文件损坏，无法解析：${FILES.candidates}`)
  }

  /** Persist one domain's candidate write-back list. */
  private async persistCandidates(domain: string, candidates: readonly CandidateRecord[]): Promise<void> {
    await mkdir(this.domainRoot(domain), { recursive: true })
    await atomicWrite(join(this.domainRoot(domain), FILES.candidates), `${JSON.stringify({ candidates }, null, 2)}\n`)
  }

  /**
   * Record one candidate write-back extracted from a conversation. It stays
   * pending until the owner accepts or rejects it; nothing else is modified.
   * @param domain - Domain id.
   * @param input - Input payload.
   * @returns The computed result.
   */
  async proposeCandidate(domain: string, input: {
    readonly kind?: string
    readonly text: string
    readonly evidence: string
    readonly sessionId?: string
  }): Promise<CandidateRecord> {
    await this.assertWritable(domain, input.sessionId)
    const text = input.text.trim()
    const evidence = input.evidence.trim()
    const kind = input.kind ?? 'decision'
    if (!['decision', 'handoff', 'rule', 'skill', 'project'].includes(kind)) {
      throw new SceneMemoryError('BOARD_INVALID', `候选写回 kind 只能是 decision / handoff / rule / skill / project，收到 ${String(input.kind)}`)
    }
    if (text === '') throw new SceneMemoryError('BOARD_INVALID', '候选写回内容不能为空')
    if (evidence === '') throw new SceneMemoryError('BOARD_INVALID', '候选写回必须带证据（对话里的事实）')
    if (text.length > 400 || evidence.length > 400) throw new SceneMemoryError('BOARD_INVALID', '候选写回正文与证据各 ≤400 字')
    const record: CandidateRecord = {
      id: dispatchHash(`${kind}\n${text}\n${evidence}`),
      kind: kind as CandidateKind,
      text,
      evidence,
      from: domain,
      at: new Date().toISOString(),
      state: 'pending',
    }
    const saved = await this.enqueue(async () => {
      const current = await this.candidates(domain)
      const existing = current.find(item => item.id === record.id)
      if (existing !== undefined && existing.state !== 'rejected') return existing
      await this.persistCandidates(domain, [record, ...current])
      return record
    })
    await this.appendAudit('candidate-propose', saved.id, { kind, from: domain })
    return saved
  }

  /**
   * Owner accepts one pending candidate: append it to decisions.md and mark accepted.
   * @param by - Actor performing the change.
   * @param domain - Domain id.
   * @param id - Record id.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async acceptCandidate(domain: string, id: string, by: string, sessionId?: string): Promise<CandidateRecord> {
    await this.assertWritable(domain, sessionId)
    const updated = await this.enqueue(async () => {
      const current = await this.candidates(domain)
      const index = current.findIndex(item => item.id === id)
      const record = current[index]
      if (record === undefined) throw new SceneMemoryError('BOARD_INVALID', `候选写回没有这条：${id}`)
      if (record.state !== 'pending') throw new SceneMemoryError('BOARD_INVALID', `候选写回 ${id} 已经是 ${record.state}`)
      const next: CandidateRecord = {
        ...record,
        state: 'accepted',
        decidedBy: by.trim() === '' ? '机主' : by.trim(),
        decidedAt: new Date().toISOString(),
      }
      const candidates = [...current]
      candidates[index] = next
      await this.persistCandidates(domain, candidates)
      return next
    })
    await this.appendDecision(domain, `【归纳·${updated.kind}】${updated.text}\n证据：${updated.evidence}`, sessionId)
    await this.appendAudit('candidate-accept', updated.id, { by: updated.decidedBy ?? '' })
    return updated
  }

  /**
   * Owner rejects one candidate: it stays recorded as rejected, never merged.
   * @param by - Actor performing the change.
   * @param domain - Domain id.
   * @param id - Record id.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async rejectCandidate(domain: string, id: string, by: string, sessionId?: string): Promise<CandidateRecord> {
    await this.assertWritable(domain, sessionId)
    const updated = await this.enqueue(async () => {
      const current = await this.candidates(domain)
      const index = current.findIndex(item => item.id === id)
      const record = current[index]
      if (record === undefined) throw new SceneMemoryError('BOARD_INVALID', `候选写回没有这条：${id}`)
      if (record.state !== 'pending') throw new SceneMemoryError('BOARD_INVALID', `候选写回 ${id} 已经是 ${record.state}`)
      const next: CandidateRecord = {
        ...record,
        state: 'rejected',
        decidedBy: by.trim() === '' ? '机主' : by.trim(),
        decidedAt: new Date().toISOString(),
      }
      const candidates = [...current]
      candidates[index] = next
      await this.persistCandidates(domain, candidates)
      return next
    })
    await this.appendAudit('candidate-reject', updated.id, { by: updated.decidedBy ?? '' })
    return updated
  }

  /**
   * Read a domain's private skill registry; a missing file means none.
   * @param domain - Domain id.
   * @returns The computed result.
   */
  async skills(domain: string): Promise<readonly SkillRecord[]> {
    const raw = await readIfPresent(join(this.domainRoot(domain), FILES.skills, 'registry.json'))
    if (raw === undefined) return []
    try {
      const value: unknown = JSON.parse(raw)
      if (typeof value === 'object' && value !== null && Array.isArray((value as { skills?: unknown }).skills)) {
        return (value as { skills: SkillRecord[] }).skills
      }
    } catch {
      // fall through to the structural error below
    }
    throw new SceneMemoryError('BOARD_INVALID', '技能注册表损坏，无法解析：skills/registry.json')
  }

  /** Persist one domain's private skill registry. */
  private async persistSkills(domain: string, skills: readonly SkillRecord[]): Promise<void> {
    const dir = join(this.domainRoot(domain), FILES.skills)
    await mkdir(dir, { recursive: true })
    await atomicWrite(join(dir, 'registry.json'), `${JSON.stringify({ skills }, null, 2)}\n`)
  }

  /**
   * Read one skill version body; the current version when omitted.
   * @param domain - Domain id.
   * @param id - Record id.
   * @param version - The version argument.
   * @returns The computed result.
   */
  async readSkill(domain: string, id: string, version?: number): Promise<string | undefined> {
    const record = (await this.skills(domain)).find(item => item.id === id)
    if (record === undefined) return undefined
    return readIfPresent(join(this.domainRoot(domain), FILES.skills, id, `v${version ?? record.version}.md`))
  }

  /**
   * Owner accepts a skill-kind candidate into a draft skill (v1).
   * @param by - Actor performing the change.
   * @param candidateId - Candidate id.
   * @param domain - Domain id.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async acceptSkillCandidate(domain: string, candidateId: string, by: string, sessionId?: string): Promise<SkillRecord> {
    await this.assertWritable(domain, sessionId)
    const outcome = await this.enqueue(async () => {
      const current = await this.candidates(domain)
      const index = current.findIndex(item => item.id === candidateId)
      const candidate = current[index]
      if (candidate === undefined) throw new SceneMemoryError('BOARD_INVALID', `候选写回没有这条：${candidateId}`)
      if (candidate.kind !== 'skill') throw new SceneMemoryError('BOARD_INVALID', `候选 ${candidateId} 不是 skill 类型`)
      if (candidate.state !== 'pending') throw new SceneMemoryError('BOARD_INVALID', `候选写回 ${candidateId} 已经是 ${candidate.state}`)
      const problem = skillTextProblem(candidate.text)
      if (problem !== undefined) throw new SceneMemoryError('BOARD_INVALID', problem)
      const now = new Date().toISOString()
      const record: SkillRecord = {
        id: `scene-${dispatchHash(candidate.text).slice(0, 8)}`,
        name: skillNameOf(candidate.text, candidate.id),
        description: candidate.evidence.trim().slice(0, 120) || '场景私有技能',
        status: 'draft',
        version: 1,
        from: domain,
        at: now,
        updatedAt: now,
        evidence: candidate.evidence,
      }
      await mkdir(join(this.domainRoot(domain), FILES.skills, record.id), { recursive: true })
      await atomicWrite(join(this.domainRoot(domain), FILES.skills, record.id, 'v1.md'), `${candidate.text.trimEnd()}\n`)
      await this.persistSkills(domain, [record, ...await this.skills(domain)])
      const next: CandidateRecord = {
        ...candidate, state: 'accepted', decidedBy: by.trim() === '' ? '机主' : by.trim(), decidedAt: now,
      }
      const candidates = [...current]
      candidates[index] = next
      await this.persistCandidates(domain, candidates)
      return record
    })
    await this.appendAudit('skill-accept', outcome.id, { by, from: domain })
    return outcome
  }

  /**
   * Owner activates a draft skill after its structure check passes.
   * @param by - Actor performing the change.
   * @param domain - Domain id.
   * @param id - Record id.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async activateSkill(domain: string, id: string, by: string, sessionId?: string): Promise<SkillRecord> {
    await this.assertWritable(domain, sessionId)
    const record = (await this.skills(domain)).find(item => item.id === id)
    if (record === undefined) throw new SceneMemoryError('BOARD_INVALID', `技能不存在：${id}`)
    const text = await this.readSkill(domain, id)
    const problem = text === undefined ? '技能正文缺失' : skillTextProblem(text)
    if (problem !== undefined) throw new SceneMemoryError('BOARD_INVALID', problem)
    const next: SkillRecord = { ...record, status: 'active', updatedAt: new Date().toISOString() }
    await this.persistSkills(domain, (await this.skills(domain)).map(item => item.id === id ? next : item))
    await this.appendAudit('skill-activate', id, { by })
    return next
  }

  /**
   * Owner writes a new immutable skill version (draft) without touching older files.
   * @param by - Actor performing the change.
   * @param domain - Domain id.
   * @param id - Record id.
   * @param sessionId - Session id.
   * @param text - Text content.
   * @returns The computed result.
   */
  async reviseSkill(domain: string, id: string, text: string, by: string, sessionId?: string): Promise<SkillRecord> {
    await this.assertWritable(domain, sessionId)
    const record = (await this.skills(domain)).find(item => item.id === id)
    if (record === undefined) throw new SceneMemoryError('BOARD_INVALID', `技能不存在：${id}`)
    const problem = skillTextProblem(text)
    if (problem !== undefined) throw new SceneMemoryError('BOARD_INVALID', problem)
    const version = record.version + 1
    await mkdir(join(this.domainRoot(domain), FILES.skills, id), { recursive: true })
    await atomicWrite(join(this.domainRoot(domain), FILES.skills, id, `v${version}.md`), `${text.trimEnd()}\n`)
    const next: SkillRecord = {
      ...record, name: skillNameOf(text, record.name), version, status: 'draft', updatedAt: new Date().toISOString(),
    }
    await this.persistSkills(domain, (await this.skills(domain)).map(item => item.id === id ? next : item))
    await this.appendAudit('skill-revise', id, { by, version: String(version) })
    return next
  }

  /**
   * Owner retires a skill: history stays, status becomes deprecated.
   * @param by - Actor performing the change.
   * @param domain - Domain id.
   * @param id - Record id.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async deprecateSkill(domain: string, id: string, by: string, sessionId?: string): Promise<SkillRecord> {
    await this.assertWritable(domain, sessionId)
    const record = (await this.skills(domain)).find(item => item.id === id)
    if (record === undefined) throw new SceneMemoryError('BOARD_INVALID', `技能不存在：${id}`)
    const next: SkillRecord = { ...record, status: 'deprecated', updatedAt: new Date().toISOString() }
    await this.persistSkills(domain, (await this.skills(domain)).map(item => item.id === id ? next : item))
    await this.appendAudit('skill-deprecate', id, { by })
    return next
  }

  /** 生成带指纹的身份卡，不写盘。 */
  private async buildIdentity(input: Omit<Identity, 'fingerprint'>): Promise<Identity> {
    let cardFingerprint: string | undefined
    if (input.cardPath !== undefined && input.cardPath.length > 0) {
      const card = await readIfPresent(input.cardPath)
      if (card === undefined) {
        throw new SceneMemoryError('IO_ERROR', `navigation card not found: ${input.cardPath}`)
      }
      cardFingerprint = createHash('sha256').update(card, 'utf8').digest('hex')
    }
    return {
      ...input,
      ...(cardFingerprint === undefined ? {} : { cardFingerprint }),
      fingerprint: identityFingerprint(input),
    }
  }

  /** 回写身份卡并记一条审计，绑定转移时复用。 */
  private async persistIdentity(domain: string, identity: Identity): Promise<void> {
    await atomicWrite(join(this.domainRoot(domain), FILES.identity), `${JSON.stringify(identity, null, 2)}\n`)
    await this.appendAudit('stamp', domain, { fingerprint: identity.fingerprint.slice(0, 12) })
    await this.syncBindingsFingerprint(domain)
  }

  /** 盖卡可能改变指纹：把持有该域的绑定行与摘要缓存同步到卡上指纹。 */
  private async syncBindingsFingerprint(domain: string): Promise<void> {
    const fingerprint = await this.domainFingerprint(domain)
    await this.enqueue(async () => {
      const rows = (await this.readBindingsOnly()) ?? new Map<string, BindingRow>()
      let changed = false
      for (const [holder, row] of rows) {
        if (row.domain === domain && row.fingerprint !== fingerprint) {
          rows.set(holder, { ...row, fingerprint })
          changed = true
        }
      }
      if (changed) await this.persistBindings(rows)
    })
    await this.refreshSessionsBoundTo(domain)
  }

  /**
   * 重新生成身份卡与指纹。cardPath 指向现有定位卡时把卡内容哈希一并盖章，
   * 之后改动定位卡会让 check 报 CARD_STALE。
   * @param domain - Domain id.
   * @param input - Input payload.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async stamp(domain: string, input: Omit<Identity, 'fingerprint'>, sessionId?: string): Promise<Identity> {
    await this.assertWritable(domain, sessionId)
    const identity = await this.buildIdentity(input)
    await this.persistIdentity(domain, identity)
    return identity
  }

  /**
   * Read the current identity card.
   * @param domain - Domain id.
   * @returns The computed result.
   */
  async readIdentity(domain: string): Promise<Identity | undefined> {
    const raw = await readIfPresent(join(this.domainRoot(domain), FILES.identity))
    if (raw === undefined) return undefined
    return JSON.parse(raw) as Identity
  }

  /**
   * Read one file from a domain's projects directory by bare file name.
   * `name` is a file name only — path separators and `..` are rejected — so a
   * caller cannot reach outside `<domain>/projects/`. Missing files read as
   * `undefined` instead of throwing.
   * @param domain - Domain id owning the projects directory.
   * @param name - Bare file name, e.g. `任务清单.md`.
   * @returns the UTF-8 file contents, or undefined when absent.
   * @throws {SceneMemoryError} `IO_ERROR` when the name is not a bare file name.
   */
  async readProject(domain: string, name: string): Promise<string | undefined> {
    validateProjectFileName(name)
    return await readIfPresent(join(this.domainRoot(domain), FILES.projects, name))
  }

  /**
   * Change one task's status cell in a six-column `项目/任务清单.md` table.
   * The bare file name and task id are validated, the file must exist, and the
   * read-modify-write runs inside the binding queue before an atomic rename.
   * @param domain - Domain owning the project file.
   * @param name - Bare project file name, e.g. `任务清单.md`.
   * @param id - Task id in the table's first column.
   * @param status - Replacement status for the fourth column.
   * @param sessionId - Session id used for the scene sovereignty check.
   * @returns the updated file and the written status.
   * @throws {SceneMemoryError} `IO_ERROR` for a bad file name, `BOARD_INVALID`
   * for a bad id or missing/duplicate row, `DOMAIN_MISSING` when the file is absent.
   */
  async updateTaskStatus(domain: string, name: string, id: string, status: string, sessionId?: string): Promise<TaskStatusUpdateResult> {
    await this.assertWritable(domain, sessionId)
    validateProjectFileName(name)
    const taskId = id.trim()
    validateTaskId(taskId)
    const nextStatus = status.trim()
    if (nextStatus === '' || nextStatus.includes('|') || /[\r\n]/u.test(nextStatus)) {
      throw new SceneMemoryError('BOARD_INVALID', `invalid task status: ${status}`)
    }
    const path = join(this.domainRoot(domain), FILES.projects, name)
    const content = await this.enqueue(async () => {
      const raw = await readIfPresent(path)
      if (raw === undefined) throw new SceneMemoryError('DOMAIN_MISSING', `project file not found: ${name}`)
      let matches = 0
      const next = raw.split('\n').map((line) => {
        if (!line.trim().startsWith('|')) return line
        const cells = line.split('|')
        if (cells.length !== 8) return line
        const idCell = cells[1]
        const cell = cells[4]
        if (idCell === undefined || cell === undefined || idCell.trim() !== taskId) return line
        matches += 1
        const leading = cell.length - cell.trimStart().length
        const trailing = cell.length - cell.trimEnd().length
        const replacement = cell.trim() === ''
          ? ` ${nextStatus} `
          : `${cell.slice(0, leading)}${nextStatus}${trailing === 0 ? '' : cell.slice(cell.length - trailing)}`
        const updated = [...cells]
        updated[4] = replacement
        return updated.join('|')
      }).join('\n')
      if (matches === 0) throw new SceneMemoryError('BOARD_INVALID', `task not found in ${name}: ${taskId}`)
      if (matches !== 1) throw new SceneMemoryError('BOARD_INVALID', `duplicate task id in ${name}: ${taskId}`)
      await atomicWrite(path, next)
      return next
    })
    await this.appendAudit('task-status', domain, { id: taskId, status: nextStatus })
    return { domain, file: name, id: taskId, status: nextStatus, content }
  }

  /**
   * Read one domain's executor preference from the shared layer.
   * @param domain - Domain whose preference is requested.
   * @returns the recorded executor, or null when the owner has not chosen one.
   * @throws {SceneMemoryError} `DOMAIN_INVALID` when the domain id is malformed.
   */
  async sceneExecutor(domain: string): Promise<SceneExecutor | null> {
    this.domainRoot(domain)
    return (await this.readExecutors())[domain] ?? null
  }

  /**
   * Persist one domain's executor choice in the shared layer for the Host agent.
   * The read-modify-write runs inside the binding queue before an atomic rename.
   * @param domain - Domain whose preference is written.
   * @param executor - Agent family that will carry the domain's follow-up tasks.
   * @param sessionId - Session id used for the scene sovereignty check.
   * @returns the written preference.
   * @throws {SceneMemoryError} `DOMAIN_INVALID`, `BOARD_INVALID`, or `DOMAIN_FOREIGN`.
   */
  async setSceneExecutor(domain: string, executor: SceneExecutor, sessionId?: string): Promise<SceneExecutorView> {
    this.domainRoot(domain)
    if (executor !== 'workbuddy' && executor !== 'qwen') {
      throw new SceneMemoryError('BOARD_INVALID', `invalid scene executor: ${String(executor)}`)
    }
    await this.assertWritable(domain, sessionId)
    const view = await this.enqueue(async () => {
      const rows = await this.readExecutors()
      rows[domain] = executor
      await mkdir(this.sharedRoot(), { recursive: true })
      await atomicWrite(this.executorsPath(), `${JSON.stringify({ executors: rows }, null, 2)}\n`)
      return { domain, executor }
    })
    await this.appendAudit('scene-executor', domain, { executor })
    return view
  }

  /**
   * Overwrite the file index with the supplied entries.
   * @param domain - Domain id.
   * @param entries - Index entries.
   */
  async writeIndex(domain: string, entries: readonly IndexEntry[]): Promise<void> {
    const lines = ['# 文件索引', '']
    for (const entry of entries) lines.push(`- ${entry.path}（${entry.state}）`)
    await atomicWrite(join(this.domainRoot(domain), FILES.index), `${lines.join('\n')}\n`)
  }

  /**
   * One exception entry from the shared exception list.
   * @param exception - Exception entry.
   * @returns The computed result.
   */
  async checkException(exception: ExceptionEntry): Promise<CheckReport> {
    const findings: CheckFinding[] = []
    for (const root of exception.roots) {
      const info = await stat(root.path).catch(() => undefined)
      if (info === undefined) {
        findings.push({ code: 'EXCEPTION_ROOT_MISSING', path: root.path, message: `缺${root.kind === 'dir' ? '目录' : '文件'} ${root.label}`, severity: 'problem' })
        continue
      }
      if (root.kind === 'dir') continue
      const raw = await readIfPresent(root.path)
      if (raw === undefined) continue
      const heading = raw.search(/^## §〇/mu)
      if (heading < 0) {
        findings.push({ code: 'EXCEPTION_NO_HANDOFF', path: root.path, message: `${root.label} 里没有 §〇 段`, severity: 'problem' })
        continue
      }
      const rest = raw.slice(heading)
      const next = rest.indexOf('\n## ', 5)
      const bytes = byteLength(next >= 0 ? rest.slice(0, next) : rest)
      if (bytes > HANDOFF_MAX_BYTES) {
        findings.push({ code: 'HANDOFF_TOO_LARGE', path: root.path, message: `${root.label} §〇 ${bytes} B 超 4 KB`, severity: 'problem' })
      }
    }
    if (exception.card !== undefined && exception.card.length > 0) {
      const info = await stat(exception.card).catch(() => undefined)
      if (info === undefined) {
        findings.push({ code: 'EXCEPTION_CARD_MISSING', path: exception.card, message: '缺定位卡', severity: 'problem' })
      }
    }
    return { domain: exception.id, ok: findings.every(finding => finding.severity !== 'problem'), findings }
  }

  /**
   * Structural check over one domain, or every domain when none is given.
   * @param domain - Domain id.
   * @returns The computed result.
   */
  async check(domain?: string): Promise<CheckReport[]> {
    const targets = domain === undefined ? await this.domains() : [domain]
    const reports: CheckReport[] = []
    for (const name of targets) {
      const findings: CheckFinding[] = []
      let root: string
      try {
        root = this.domainRoot(name)
      } catch (error: unknown) {
        if (error instanceof SceneMemoryError) {
          reports.push({ domain: name, ok: false, findings: [{ code: error.code, path: name, message: error.message, severity: 'problem' }] })
          continue
        }
        throw error
      }
      const rootInfo = await stat(root).catch(() => undefined)
      if (rootInfo === undefined) {
        const exception = (await this.readExceptions()).get(name)
        if (exception === undefined) {
          findings.push({ code: 'DOMAIN_MISSING', path: name, message: `没有这个记忆域；若它按设计不建目录，登记到 ${join(this.sharedRoot(), SHARED.exceptions)}`, severity: 'problem' })
        } else {
          reports.push(await this.checkException(exception))
          continue
        }
        reports.push({ domain: name, ok: false, findings })
        continue
      }
      for (const file of [FILES.handoff, FILES.handoffView, FILES.decisions, FILES.identity, FILES.positionCard, FILES.index]) {
        const info = await stat(join(root, file)).catch(() => undefined)
        if (info === undefined) findings.push({ code: 'FILE_MISSING', path: file, message: `${file} is missing`, severity: 'problem' })
      }
      for (const dir of [FILES.projects, FILES.archive]) {
        const info = await stat(join(root, dir)).catch(() => undefined)
        if (info === undefined || !info.isDirectory()) findings.push({ code: 'DIR_MISSING', path: dir, message: `${dir}/ is missing`, severity: 'problem' })
      }
      const decisionsRaw = await readIfPresent(join(root, FILES.decisions))
      if (decisionsRaw !== undefined) {
        const size = byteLength(decisionsRaw)
        if (size > HANDOFF_FILE_MAX_BYTES) {
          findings.push(oversizeWarn(FILES.decisions, size, HANDOFF_FILE_MAX_BYTES, 'DECISIONS_OVER_RED_LINE'))
        }
      }
      const projectFiles = await listMarkdown(join(root, FILES.projects))
      for (const project of projectFiles) {
        const size = await byteSize(project)
        if (size > PROJECT_MEMORY_MAX_BYTES) {
          findings.push(oversizeWarn(project, size, PROJECT_MEMORY_MAX_BYTES, 'PROJECT_MEMORY_OVER_BUDGET'))
        }
      }
      const handoffRaw = await readIfPresent(join(root, FILES.handoff))
      let handoffParsed: Handoff | undefined
      if (handoffRaw !== undefined) {
        try {
          handoffParsed = parseHandoff(handoffRaw, FILES.handoff)
          findings.push(...validateHandoffBytes(handoffParsed, FILES.handoff))
          if (isEmptyHandoffText(handoffRaw)) {
            findings.push({ code: 'HANDOFF_EMPTY_SKELETON', path: FILES.handoff, message: '§〇 仍是空骨架（上次交接、项目、下一步都为空）', severity: 'warn' })
          } else if (handoffParsed.projects.length === 0 && projectFiles.length > 0) {
            findings.push({ code: 'HANDOFF_PROJECTS_STALE', path: FILES.handoff, message: `当前项目表为空，但项目记忆有 ${projectFiles.length} 份`, severity: 'warn' })
          }
        } catch (error: unknown) {
          if (error instanceof SceneMemoryError) {
            findings.push({ code: error.code, path: FILES.handoff, message: error.message, severity: 'problem' })
          } else throw error
        }
      }
      const identityRaw = await readIfPresent(join(root, FILES.identity))
      if (identityRaw === undefined) {
        findings.push({ code: 'IDENTITY_MISSING', path: FILES.identity, message: '身份卡缺失，先 /memory stamp', severity: 'problem' })
      } else {
        const identity = JSON.parse(identityRaw) as Identity
        findings.push(...validateIdentity(identity, FILES.identity))
        if (identityFingerprint(identity) !== identity.fingerprint) {
          findings.push({ code: 'IDENTITY_STALE', path: FILES.identity, message: 'identity fingerprint does not match its fields', severity: 'problem' })
        }
        if (identity.cardPath !== undefined && identity.cardPath.length > 0) {
          const card = await readIfPresent(identity.cardPath)
          if (card === undefined) {
            findings.push({ code: 'CARD_MISSING', path: identity.cardPath, message: `定位卡不存在：${identity.cardPath}`, severity: 'problem' })
          } else if (identity.cardFingerprint === undefined) {
            findings.push({ code: 'CARD_UNSTAMPED', path: FILES.identity, message: '身份卡声明了定位卡但没有卡指纹，跑 /memory stamp', severity: 'problem' })
          } else {
            const actual = createHash('sha256').update(card, 'utf8').digest('hex')
            if (!actual.startsWith(identity.cardFingerprint)) {
              findings.push({ code: 'CARD_STALE', path: identity.cardPath, message: '定位卡已改动，卡指纹过期，跑 /memory stamp', severity: 'problem' })
            }
          }
        }
      }
      const positionRaw = await readIfPresent(join(root, FILES.positionCard))
      if (positionRaw !== undefined && (positionRaw.indexOf('## §一') < 0 || positionRaw.indexOf('## §二') < 0)) {
        findings.push({ code: 'POSITION_CARD_INVALID', path: FILES.positionCard, message: '定位卡必须包含 ## §一 与 ## §二 两节', severity: 'problem' })
      }
      reports.push({
        domain: name,
        ok: findings.every(finding => finding.severity !== 'problem'),
        findings,
      })
    }
    return reports
  }

  /**
   * One row per domain, listing missing required files.
   * @returns The computed result.
   */
  async list(): Promise<DomainRow[]> {
    const rows: DomainRow[] = []
    for (const domain of await this.domains()) {
      const root = this.domainRoot(domain)
      const missing: string[] = []
      for (const file of [FILES.handoff, FILES.handoffView, FILES.decisions, FILES.identity, FILES.positionCard, FILES.index]) {
        const info = await stat(join(root, file)).catch(() => undefined)
        if (info === undefined) missing.push(file)
      }
      rows.push({ domain, missing })
    }
    return rows
  }

  /**
   * 兼容入口：把域绑定到进程主会话，并原样维护旧的 current-domain 标记。
   * 主会话取域身份卡声明的会话 id；单会话进程即该会话。
   * @param domain - Domain id.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async useDomain(domain: string, sessionId?: string): Promise<UseResult> {
    this.domainRoot(domain)
    const handoffRaw = await readIfPresent(join(this.domainRoot(domain), FILES.handoff))
    if (handoffRaw === undefined) throw new SceneMemoryError('DOMAIN_MISSING', `domain not initialized: ${domain}`)
    const identity = await this.readIdentity(domain).catch(() => undefined)
    const target = sessionId
      ?? (identity?.sessionId !== undefined && identity.sessionId.length > 0 ? identity.sessionId : this.primarySessionId)
    if (this.primarySessionId === 'process-main') this.primarySessionId = target
    const result = await this.bindSession(target, domain)
    await mkdir(this.controlRoot(), { recursive: true })
    await atomicWrite(join(this.controlRoot(), 'current-domain'), `${domain}\n`)
    return result
  }

  /**
   * Age in milliseconds of the domain's current §〇 file, or undefined when absent.
   * @param domain - Domain id.
   * @returns The computed result.
   */
  async handoffAge(domain: string): Promise<number | undefined> {
    const info = await stat(join(this.domainRoot(domain), FILES.handoff)).catch(() => undefined)
    return info === undefined ? undefined : Date.now() - info.mtimeMs
  }

  /**
   * 会话开场认领：绑定表命中则幂等返回；否则找身份卡盖着本会话 id 的域，
   * 抢占其绑定（旧会话留一次性提示）、重盖身份卡并审计。全未命中返回 undefined。
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async claimBySession(sessionId: string): Promise<ClaimResult | undefined> {
    if (this.primarySessionId === 'process-main') this.primarySessionId = sessionId
    const bound = await this.bindingFor(sessionId)
    if (bound !== undefined) return await this.claimResult(sessionId, bound, false)

    for (const domain of await this.domains()) {
      const identity = await this.readIdentity(domain).catch(() => undefined)
      if (identity?.sessionId !== sessionId) continue
      const use = await this.bindSession(sessionId, domain)
      await this.retargetIdentity(domain, sessionId)
      await this.appendAudit('claim', domain, { sessionId })
      const result = await this.claimResult(sessionId, domain, true)
      return {
        ...result,
        stale: use.stale,
        ...(use.takeover === true ? { takeover: true, previousSessionId: use.previousSessionId } : {}),
      }
    }
    return undefined
  }

  /** 拼出认领返回体，把绑定表指纹与会话 id 一并透出。 */
  private async claimResult(sessionId: string, domain: string, claimed: boolean): Promise<ClaimResult> {
    const row = (await this.bindings(sessionId)).get(sessionId)
    const age = await this.handoffAge(domain)
    return {
      domain,
      identity: await this.readIdentity(domain).catch(() => undefined),
      handoff: await this.readHandoff(domain),
      stale: age !== undefined && age > HANDOFF_FRESH_WINDOW_MS,
      claimed,
      ...(row === undefined ? {} : { fingerprint: row.fingerprint, boundSession: sessionId }),
    }
  }

  /**
   * Read the shared exception list; entries are data, never scattered in code.
   * @returns The computed result.
   */
  async readExceptions(): Promise<Map<string, ExceptionEntry>> {
    const map = new Map<string, ExceptionEntry>()
    const raw = await readIfPresent(join(this.sharedRoot(), SHARED.exceptions))
    if (raw === undefined) return map
    try {
      const value: unknown = JSON.parse(raw)
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return map
      const record = value as Record<string, unknown>
      const scenes = record.scenes
      if (typeof scenes !== 'object' || scenes === null || Array.isArray(scenes)) return map
      for (const [id, entry] of Object.entries(scenes as Record<string, unknown>)) {
        if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue
        const item = entry as Record<string, unknown>
        const roots: ExceptionEntry['roots'] = Array.isArray(item.roots)
          ? item.roots
            .filter((root): root is Record<string, unknown> => typeof root === 'object' && root !== null && !Array.isArray(root))
            .filter(root => typeof root.path === 'string' && (root.kind === 'file' || root.kind === 'dir'))
            .map(root => ({
              path: root.path as string,
              label: typeof root.label === 'string' ? root.label : root.path as string,
              kind: root.kind as 'file' | 'dir',
            }))
          : []
        map.set(id, {
          id,
          ...(typeof item.title === 'string' ? { title: item.title } : {}),
          roots,
          ...(typeof item.card === 'string' ? { card: item.card } : {}),
          ...(typeof item.why === 'string' ? { why: item.why } : {}),
        })
      }
    } catch {
      return map
    }
    return map
  }

  /**
   * Post one notice to the shared cross-domain board, latest on top. The body
   * is normalized to one line so it stays a single entry. When the board would
   * exceed its red line, the oldest entries move to an archive file under
   * `_shared/archive/`; archived entries are never removed or rewritten.
   * @param fromDomain - Sending domain.
   * @param text - Text content.
   */
  async postNotice(fromDomain: string, text: string): Promise<void> {
    const single = text.trim().split(/\r?\n/u).map(line => line.trim()).filter(line => line !== '').join(' ')
    const findings = validateWriteBack(single, SHARED.notices)
    if (findings.length > 0) {
      throw new SceneMemoryError('WRITEBACK_INVALID', findings.map(finding => finding.message).join('; '))
    }
    const rotated = await this.enqueue(() => this.appendNotice(fromDomain, single))
    if (rotated !== undefined) {
      await this.appendAudit('notice-archive', fromDomain, { archive: rotated.archive, moved: String(rotated.moved) })
    }
    await this.appendAudit('notice', fromDomain)
  }

  /** Append one single-line notice inside the write queue; rotate old entries out when over the red line. */
  private async appendNotice(fromDomain: string, text: string): Promise<{ archive: string; moved: number } | undefined> {
    const path = join(this.sharedRoot(), SHARED.notices)
    const current = (await readIfPresent(path)) ?? '# 跨场景通知\n\n'
    const entry = `- ${new Date().toISOString()}（来自 ${fromDomain}）：${text}\n`
    const heading = current.indexOf('\n')
    const head = heading >= 0 ? current.slice(0, heading + 1) : `${current}\n`
    const body = heading >= 0 ? current.slice(heading + 1) : ''
    await mkdir(this.sharedRoot(), { recursive: true })

    const next = `${head}\n${entry}${body}`.replace(/\n{3,}/gu, '\n\n')
    if (byteLength(next) <= NOTICE_BOARD_MAX_BYTES) {
      await atomicWrite(path, next)
      return undefined
    }

    const blocks = noticeBoardBlocks(body)
    const archived: string[] = []
    let kept = blocks.entries
    let rendered = renderNoticeBoard(head, blocks.preamble, entry, kept)
    while (byteLength(rendered) > NOTICE_BOARD_MAX_BYTES) {
      const dropped = kept[kept.length - 1]
      if (dropped === undefined) break
      archived.unshift(dropped)
      kept = kept.slice(0, -1)
      rendered = renderNoticeBoard(head, blocks.preamble, entry, kept)
    }
    if (byteLength(rendered) > NOTICE_BOARD_MAX_BYTES) {
      throw new SceneMemoryError('WRITEBACK_INVALID', `notice board red line is ${NOTICE_BOARD_MAX_BYTES} bytes; this notice does not fit`)
    }
    const archive = await this.writeNoticeArchive(archived)
    await atomicWrite(path, rendered)
    return { archive, moved: archived.length }
  }

  /** Write moved notice entries into a fresh archive file and return its absolute path. */
  private async writeNoticeArchive(entries: readonly string[]): Promise<string> {
    const directory = join(this.sharedRoot(), SHARED.archiveDir)
    await mkdir(directory, { recursive: true })
    const now = new Date().toISOString()
    const content = `# 跨场景通知归档\n\n> 从活动通知板移出，仅保留历史；移出时间 ${now}。\n\n${entries.join('\n')}\n`
    const base = `notice-${now.replace(/[:.]/gu, '-')}`
    for (let sequence = 0; ; sequence += 1) {
      const name = sequence === 0 ? `${base}.md` : `${base}-${sequence}.md`
      const path = join(directory, name)
      try {
        await writeFile(path, content, { encoding: 'utf8', flag: 'wx' })
        return path
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }

  /**
   * Read the shared notice board verbatim.
   * @returns The computed result.
   */
  async readNotices(): Promise<string | undefined> {
    return readIfPresent(join(this.sharedRoot(), SHARED.notices))
  }

  /**
   * Ensure the workbench command console's domain exists and is held by the
   * given session. A new domain gets a stamped identity card and a §〇 whose
   * next steps carry the routing rules; an existing domain only changes holder.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async bindCommandConsole(sessionId: string): Promise<UseResult> {
    const existed = (await readIfPresent(join(this.domainRoot('command'), FILES.handoff))) !== undefined
    await this.initialize('command')
    if (!existed) {
      await this.stamp('command', {
        id: 'command',
        title: '命令台',
        duties: ['跨场景路由', '一句话进来判断归属', '只读 + 路由，不写其他域记忆'],
        boundaries: '只读 + 路由：能自己答的直接答；要别人干的走派单（一次一个域）；广播类落通知板。跨场景只走共享层（通知板、派单）。',
        sessionId,
      }, sessionId)
      await this.writeHandoff('command', {
        ...emptyHandoff(),
        lastHandover: '命令台是宿主的调度中枢：一句话进来，判断该派给谁、发什么通知、查哪份收件箱。',
        next: [
          { text: '能自己答的直接答；要别人干的走派单（memory_dispatch，一次一个域）；广播类落通知板（memory_notify；只落盘、无回执，要回执逐域派单）。' },
          { text: '主权边界：只读 + 路由，不写其他域记忆；跨场景只走共享层（通知板、派单）。' },
        ],
      }, sessionId)
    }
    if (await this.bindingFor(sessionId) === 'command') {
      const status = await this.bindingStatus(sessionId)
      return {
        domain: 'command',
        stale: status.stale,
        handoffAgeMs: status.handoffAgeMs,
        fingerprint: status.fingerprint ?? '',
      }
    }
    return this.bindSession(sessionId, 'command')
  }

  // -------------------------------------------------------------------------
  // 共享层三块板与派单体系（JSON 权威 + Markdown 视图，视图覆盖写、台账只增）
  // -------------------------------------------------------------------------

  private boardPath(file: string): string {
    return join(this.sharedRoot(), file)
  }

  private async readTodoDocument(): Promise<TodoDocument> {
    const raw = await readIfPresent(this.boardPath(BOARD_FILES.todos))
    return raw === undefined ? emptyTodoDocument() : parseTodoDocument(raw, BOARD_FILES.todos)
  }

  private async persistTodoDocument(document: TodoDocument): Promise<void> {
    await mkdir(this.sharedRoot(), { recursive: true })
    await atomicWrite(this.boardPath(BOARD_FILES.todos), `${JSON.stringify(document, null, 2)}\n`)
    await atomicWrite(this.boardPath(BOARD_FILES.todosView), renderTodos(document))
  }

  /**
   * 待办板加一行：同一件只许一行，重复文本的未完成行会拒绝。
   * @param from - Sending domain.
   * @param text - Text content.
   * @returns The computed result.
   */
  async addTodo(text: string, from: string): Promise<TodoItem> {
    const problem = todoProblem(text)
    if (problem !== undefined) throw new SceneMemoryError('BOARD_INVALID', problem)
    const trimmed = text.trim()
    const created = await this.enqueue(async () => {
      const document = await this.readTodoDocument()
      const duplicate = document.todos.find(todo => todo.text === trimmed && todo.doneAt === undefined && todo.archived !== true)
      if (duplicate !== undefined) throw new SceneMemoryError('BOARD_INVALID', `待办板已有同一条未完成行 [${duplicate.id}]：一件事只许一行`)
      const item: TodoItem = { id: dispatchHash(trimmed), text: trimmed, from, at: new Date().toISOString() }
      await this.persistTodoDocument({ todos: [item, ...document.todos] })
      return item
    })
    await this.appendAudit('todo-add', created.id, { from })
    return created
  }

  /**
   * 待办做完：填 doneAt，不删行（留档，数据一条不删）。
   * @param from - Sending domain.
   * @param id - Record id.
   * @returns The computed result.
   */
  async doneTodo(id: string, from: string): Promise<TodoItem> {
    const done = await this.enqueue(async () => {
      const document = await this.readTodoDocument()
      const index = document.todos.findIndex(todo => todo.id === id)
      const item = document.todos[index]
      if (item === undefined) throw new SceneMemoryError('BOARD_INVALID', `待办板没有这一行：${id}`)
      if (item.doneAt !== undefined) return item
      const next: TodoItem = { ...item, doneAt: new Date().toISOString() }
      const todos = [...document.todos]
      todos[index] = next
      await this.persistTodoDocument({ todos })
      return next
    })
    await this.appendAudit('todo-done', id, { from })
    return done
  }

  /**
   * 挂起太久搬归档段：行保留，只标 archived。
   * @param from - Sending domain.
   * @param id - Record id.
   * @returns The computed result.
   */
  async archiveTodo(id: string, from: string): Promise<TodoItem> {
    const archived = await this.enqueue(async () => {
      const document = await this.readTodoDocument()
      const index = document.todos.findIndex(todo => todo.id === id)
      const item = document.todos[index]
      if (item === undefined) throw new SceneMemoryError('BOARD_INVALID', `待办板没有这一行：${id}`)
      if (item.archived === true) return item
      const next: TodoItem = { ...item, archived: true }
      const todos = [...document.todos]
      todos[index] = next
      await this.persistTodoDocument({ todos })
      return next
    })
    await this.appendAudit('todo-archive', id, { from })
    return archived
  }

  /**
   * 待办板读取。
   * @returns The computed result.
   */
  async listTodos(): Promise<readonly TodoItem[]> {
    return (await this.readTodoDocument()).todos
  }

  private async readIndexDocument(): Promise<IndexDocument> {
    const raw = await readIfPresent(this.boardPath(BOARD_FILES.index))
    return raw === undefined ? emptyIndexDocument() : parseIndexDocument(raw, BOARD_FILES.index)
  }

  private async persistIndexDocument(document: IndexDocument): Promise<void> {
    await mkdir(this.sharedRoot(), { recursive: true })
    await atomicWrite(this.boardPath(BOARD_FILES.index), `${JSON.stringify(document, null, 2)}\n`)
    await atomicWrite(this.boardPath(BOARD_FILES.indexView), renderIndex(document))
  }

  /**
   * 总索引登记：按 path upsert，新建或移动时就登记。
   * @param from - Sending domain.
   * @param note - Entry note.
   * @param owner - Entry owner.
   * @param path - Document path.
   * @param status - Index status.
   * @returns The computed result.
   */
  async setIndexEntry(path: string, status: IndexStatus, from: string, owner?: string, note?: string): Promise<LedgerEntry> {
    const trimmed = path.trim()
    if (trimmed.length === 0) throw new SceneMemoryError('BOARD_INVALID', '索引路径不能为空')
    const entry: LedgerEntry = {
      path: trimmed,
      status,
      at: new Date().toISOString(),
      ...(owner === undefined ? {} : { owner }),
      ...(note === undefined ? {} : { note }),
    }
    await this.enqueue(async () => {
      const document = await this.readIndexDocument()
      const others = document.entries.filter(existing => existing.path !== trimmed)
      await this.persistIndexDocument({ entries: [entry, ...others] })
    })
    await this.appendAudit('index-set', trimmed, { status, from })
    return entry
  }

  /**
   * 总索引读取。
   * @returns The computed result.
   */
  async listIndex(): Promise<readonly LedgerEntry[]> {
    return (await this.readIndexDocument()).entries
  }

  /**
   * 体检结果覆盖写：只留最新一份。
   * @param report - Health report.
   * @returns The computed result.
   */
  async writeHealth(report: Omit<HealthDocument, 'at'> & { at?: string }): Promise<HealthDocument> {
    const full: HealthDocument = { ...report, at: report.at ?? new Date().toISOString() }
    await mkdir(this.sharedRoot(), { recursive: true })
    await atomicWrite(this.boardPath(BOARD_FILES.health), `${JSON.stringify(full, null, 2)}\n`)
    await atomicWrite(this.boardPath(BOARD_FILES.healthView), renderHealth(full))
    await this.appendAudit('health-write', full.from)
    return full
  }

  /**
   * 体检结果读取（只显示上一次）。
   * @returns The computed result.
   */
  async readHealth(): Promise<HealthDocument | undefined> {
    const raw = await readIfPresent(this.boardPath(BOARD_FILES.health))
    return raw === undefined ? undefined : parseHealthDocument(raw, BOARD_FILES.health)
  }

  // -------------------------------------------------------------------------
  // 派单体系：台账唯一真相，收件箱是按域渲染的视图
  // -------------------------------------------------------------------------

  private async readLedgerDocument(): Promise<LedgerDocument> {
    const raw = await readIfPresent(this.boardPath(BOARD_FILES.ledger))
    return raw === undefined ? emptyLedgerDocument() : parseLedgerDocument(raw, BOARD_FILES.ledger)
  }

  /** 写台账后重渲染派单线涉及的每个域的收件箱视图。 */
  private async persistLedgerDocument(document: LedgerDocument): Promise<void> {
    const root = join(this.sharedRoot(), BOARD_FILES.dispatchDir)
    await mkdir(root, { recursive: true })
    await atomicWrite(this.boardPath(BOARD_FILES.ledger), `${JSON.stringify(document, null, 2)}\n`)
    const domains = new Set<string>()
    for (const record of document.records) {
      domains.add(record.from)
      domains.add(record.to)
    }
    for (const domain of domains) {
      await atomicWrite(this.boardPath(BOARD_FILES.inbox(domain)), renderInbox(domain, document.records))
    }
  }

  /**
   * 派单：四件套正文写进对方收件箱并落台账。台账只增；同一条活跃线拒绝重发。
   * @param from - Sending domain.
   * @param text - Text content.
   * @param to - Receiving domain.
   * @returns The computed result.
   */
  async dispatchOrder(from: string, to: string, text: string): Promise<DispatchRecord> {
    const problem = dispatchTextProblem(text)
    if (problem !== undefined) throw new SceneMemoryError('DISPATCH_INVALID', problem)
    const trimmedTo = to.trim()
    const domainList = await this.domains()
    if (!domainList.includes(trimmedTo)) {
      throw new SceneMemoryError('DISPATCH_INVALID', `收单域不存在：${trimmedTo}（现有：${domainList.join('、') || '无'}）`)
    }
    const hash = dispatchHash(text)
    const record = await this.enqueue(async () => {
      const document = await this.readLedgerDocument()
      const existing = document.records.find(entry => entry.hash === hash && entry.state !== 'closed')
      if (existing !== undefined) {
        throw new SceneMemoryError('DISPATCH_DUPLICATE', `同一件事已在派单线上（${hash}，${existing.from} → ${existing.to}，状态 ${existing.state}）；派前查台账，撞车只留一个写入者`)
      }
      const next: DispatchRecord = {
        hash,
        from,
        to: trimmedTo,
        at: new Date().toISOString(),
        text: text.trim(),
        state: 'dispatched',
        delivered: 'inbox',
        thread: 1,
      }
      await this.persistLedgerDocument({ records: [next, ...document.records] })
      return next
    })
    await this.appendAudit('dispatch', hash, { from, to: trimmedTo })
    return record
  }

  /**
   * 回执：受单方带证据回给发起方，台账状态 dispatched → acknowledged，自动销账一半。
   * @param from - Sending domain.
   * @param hash - Dispatch hash.
   * @param text - Text content.
   * @returns The computed result.
   */
  async acknowledgeDispatch(hash: string, text: string, from: string): Promise<DispatchRecord> {
    const problem = dispatchTextProblem(text)
    if (problem !== undefined) throw new SceneMemoryError('DISPATCH_INVALID', problem)
    const updated = await this.enqueue(async () => {
      const document = await this.readLedgerDocument()
      const index = document.records.findIndex(entry => entry.hash === hash)
      const record = document.records[index]
      if (record === undefined) throw new SceneMemoryError('DISPATCH_INVALID', `台账没有这条线：${hash}`)
      if (record.to !== from) throw new SceneMemoryError('DISPATCH_INVALID', `回执必须由受单方（${record.to}）发出，不是 ${from}`)
      if (record.state !== 'dispatched') throw new SceneMemoryError('DISPATCH_INVALID', `这条线状态是 ${record.state}，不能再回执`)
      if (record.thread >= DISPATCH_MAX_MESSAGES) {
        throw new SceneMemoryError('DISPATCH_INVALID', `这条线已 ${record.thread} 条消息，超过上限 ${DISPATCH_MAX_MESSAGES}；知悉不回，末行【结束】`)
      }
      const next: DispatchRecord = { ...record, state: 'acknowledged', thread: record.thread + 1, ackAt: new Date().toISOString(), ackText: text.trim() }
      const records = [...document.records]
      records[index] = next
      await this.persistLedgerDocument({ records })
      return next
    })
    await this.appendAudit('dispatch-ack', hash, { from })
    return updated
  }

  /**
   * 收尾知悉：发起方可选发一条，台账 acknowledged → closed，本线结束。
   * @param from - Sending domain.
   * @param hash - Dispatch hash.
   * @param text - Text content.
   * @returns The computed result.
   */
  async closeDispatch(hash: string, text: string, from: string): Promise<DispatchRecord> {
    const problem = dispatchTextProblem(text)
    if (problem !== undefined) throw new SceneMemoryError('DISPATCH_INVALID', problem)
    const updated = await this.enqueue(async () => {
      const document = await this.readLedgerDocument()
      const index = document.records.findIndex(entry => entry.hash === hash)
      const record = document.records[index]
      if (record === undefined) throw new SceneMemoryError('DISPATCH_INVALID', `台账没有这条线：${hash}`)
      if (record.from !== from) throw new SceneMemoryError('DISPATCH_INVALID', `收尾知悉必须由发起方（${record.from}）发出，不是 ${from}`)
      if (record.state !== 'acknowledged') throw new SceneMemoryError('DISPATCH_INVALID', `这条线状态是 ${record.state}，还没收到回执；收尾知悉只能跟在回执后面`)
      if (record.thread >= DISPATCH_MAX_MESSAGES) {
        throw new SceneMemoryError('DISPATCH_INVALID', `这条线已 ${record.thread} 条消息，超过上限 ${DISPATCH_MAX_MESSAGES}`)
      }
      const next: DispatchRecord = { ...record, state: 'closed', thread: record.thread + 1, closedAt: new Date().toISOString(), closedText: text.trim() }
      const records = [...document.records]
      records[index] = next
      await this.persistLedgerDocument({ records })
      return next
    })
    await this.appendAudit('dispatch-close', hash, { from })
    return updated
  }

  /**
   * 一个域的收件箱：从台账渲染的投递消息（最新在上）。
   * @param domain - Domain id.
   * @returns The computed result.
   */
  async inboxFor(domain: string): Promise<readonly DispatchRecord[]> {
    const document = await this.readLedgerDocument()
    return document.records.filter(record => record.to === domain || record.from === domain)
  }

  /**
   * 台账两张单：我发出没回的 / 别人在等我回的；派出超过窗口没回执的按「未回执」口径由展示层标注。
   * @param domain - Domain id.
   * @returns The computed result.
   */
  async ledgerFor(domain: string): Promise<LedgerView> {
    const document = await this.readLedgerDocument()
    return {
      sentUnacked: document.records.filter(record => record.from === domain && record.state === 'dispatched'),
      receivedWaiting: document.records.filter(record => record.to === domain && record.state === 'dispatched'),
      unackWindowMs: DISPATCH_UNACK_WINDOW_MS,
    }
  }

  // -------------------------------------------------------------------------
  // 待确认清单：规则只认机主。非机主来源的提议一律停在 pending，
  // 只有机主拍板（confirmRule / rejectRule）才能改变状态。
  // -------------------------------------------------------------------------

  private async readRulesDocument(): Promise<RulesDocument> {
    const raw = await readIfPresent(this.boardPath(BOARD_FILES.rules))
    return raw === undefined ? emptyRulesDocument() : parseRulesDocument(raw, BOARD_FILES.rules)
  }

  private async persistRulesDocument(document: RulesDocument): Promise<void> {
    await mkdir(this.sharedRoot(), { recursive: true })
    await atomicWrite(this.boardPath(BOARD_FILES.rules), `${JSON.stringify(document, null, 2)}\n`)
    await atomicWrite(this.boardPath(BOARD_FILES.rulesView), renderRules(document))
  }

  /**
   * 提一条「该立规矩」的候选。依据来源不是机主时只能进 pending——存储层
   * 拒绝任何形式的自动升格，这是「规则只认机主」的强制力所在。
   * @param input - Input payload.
   * @returns The computed result.
   */
  async proposeRule(input: {
    readonly text: string
    readonly why: string
    readonly source: RuleSource
    readonly from: string
  }): Promise<RuleProposal> {
    const problem = ruleProblem(input.text, input.why, input.source)
    if (problem !== undefined) throw new SceneMemoryError('BOARD_INVALID', problem)
    const proposal: RuleProposal = {
      id: dispatchHash(`${input.text}\n${input.why}\n${input.source}`),
      text: input.text.trim(),
      why: input.why.trim(),
      source: input.source,
      from: input.from.trim(),
      at: new Date().toISOString(),
      state: ruleInitialState(input.source),
    }
    const record = await this.enqueue(async () => {
      const document = await this.readRulesDocument()
      const existing = document.rules.find(rule => rule.id === proposal.id)
      if (existing !== undefined && existing.state !== 'rejected') return existing
      await this.persistRulesDocument({ rules: [proposal, ...document.rules] })
      return proposal
    })
    await this.appendAudit('rule-propose', record.id, { source: input.source, from: input.from, state: record.state })
    return record
  }

  /**
   * 机主拍板：把一条 pending 升为 ruled。`by` 记机主原话，留痕不编造。
   * @param by - Actor performing the change.
   * @param decidedText - Decision text.
   * @param id - Record id.
   * @returns The computed result.
   */
  async confirmRule(id: string, decidedText: string, by: string): Promise<RuleProposal> {
    const updated = await this.enqueue(async () => {
      const document = await this.readRulesDocument()
      const index = document.rules.findIndex(rule => rule.id === id)
      const rule = document.rules[index]
      if (rule === undefined) throw new SceneMemoryError('BOARD_INVALID', `待确认清单没有这条：${id}`)
      if (rule.state === 'ruled') throw new SceneMemoryError('BOARD_INVALID', '这条已经是规矩了，不必重复拍板')
      const next: RuleProposal = { ...rule, state: 'ruled', decidedAt: new Date().toISOString(), ...(decidedText.trim().length === 0 ? {} : { decidedText: decidedText.trim() }) }
      const rules = [...document.rules]
      rules[index] = next
      await this.persistRulesDocument({ rules })
      return next
    })
    await this.appendAudit('rule-confirm', id, { by, decidedText })
    return updated
  }

  /**
   * 机主驳回：留档不删，说明为什么没立。
   * @param by - Actor performing the change.
   * @param decidedText - Decision text.
   * @param id - Record id.
   * @returns The computed result.
   */
  async rejectRule(id: string, decidedText: string, by: string): Promise<RuleProposal> {
    const updated = await this.enqueue(async () => {
      const document = await this.readRulesDocument()
      const index = document.rules.findIndex(rule => rule.id === id)
      const rule = document.rules[index]
      if (rule === undefined) throw new SceneMemoryError('BOARD_INVALID', `待确认清单没有这条：${id}`)
      const next: RuleProposal = { ...rule, state: 'rejected', decidedAt: new Date().toISOString(), ...(decidedText.trim().length === 0 ? {} : { decidedText: decidedText.trim() }) }
      const rules = [...document.rules]
      rules[index] = next
      await this.persistRulesDocument({ rules })
      return next
    })
    await this.appendAudit('rule-reject', id, { by, decidedText })
    return updated
  }

  /**
   * 待确认清单按状态分栏；`ruled` 一栏就是当前生效的规矩集。
   * @returns The computed result.
   */
  async rulesView(): Promise<RulesView> {
    const document = await this.readRulesDocument()
    return {
      pending: document.rules.filter(rule => rule.state === 'pending'),
      ruled: document.rules.filter(rule => rule.state === 'ruled'),
      rejected: document.rules.filter(rule => rule.state === 'rejected'),
      authoritySources: RULE_AUTHORITY_SOURCES,
    }
  }

  // -------------------------------------------------------------------------
  // 消息九环自检：实测环由台账派生，人工环靠填写；只报告，不改写台账。
  // -------------------------------------------------------------------------

  private async readRingsDocument(): Promise<RingsDocument> {
    const raw = await readIfPresent(this.boardPath(BOARD_FILES.rings))
    return raw === undefined ? emptyRingsDocument() : parseRingsDocument(raw, BOARD_FILES.rings)
  }

  /**
   * 补写人工环的判据答案；实测环的答案写进来也不采信，只留档。
   * @param input - Input payload.
   * @returns The computed result.
   */
  async writeRingsAnswer(input: { readonly ring: RingId; readonly answer: string; readonly from: string }): Promise<RingsDocument> {
    const definition = NINE_RINGS.find(candidate => candidate.id === input.ring)
    if (definition === undefined) throw new SceneMemoryError('BOARD_INVALID', `九环只有 1–9，收到 ${input.ring}`)
    if (input.answer.trim().length === 0) throw new SceneMemoryError('BOARD_INVALID', '答案不能为空；说不清就是这一环还没到位')
    if (definition.measured) throw new SceneMemoryError('BOARD_INVALID', `第 ${input.ring} 环 ${definition.name} 由台账实测，不接受人工答案`)
    const document = await this.readRingsDocument()
    const next: RingsDocument = {
      at: new Date().toISOString(),
      from: input.from,
      answers: { ...document.answers, [String(input.ring)]: input.answer.trim() },
    }
    await mkdir(this.sharedRoot(), { recursive: true })
    await atomicWrite(this.boardPath(BOARD_FILES.rings), `${JSON.stringify(next, null, 2)}\n`)
    await atomicWrite(this.boardPath(BOARD_FILES.ringsView), renderRings(await this.ringsReport()))
    await this.appendAudit('rings-answer', String(input.ring), { from: input.from })
    return next
  }

  /**
   * 九环自检报告：实测环按台账、人工环按已填答案，指出断在第几环。
   * @returns The computed result.
   */
  async ringsReport(): Promise<RingsReport> {
    const document = await this.readRingsDocument()
    const records = (await this.readLedgerDocument()).records
    return buildRingsReport(new Date().toISOString(), document.answers, records)
  }

  /**
   * 把最新一次自检结果落盘成可读视图。
   * @returns The computed result.
   */
  async writeRingsView(): Promise<RingsReport> {
    const report = await this.ringsReport()
    await mkdir(this.sharedRoot(), { recursive: true })
    await atomicWrite(this.boardPath(BOARD_FILES.ringsView), renderRings(report))
    await this.appendAudit('rings-check', String(report.firstBrokenRing ?? 'ok'))
    return report
  }

  // -------------------------------------------------------------------------
  // 分诊出口：四源扫一遍，出「有主 / 无主」两张单。
  // 分诊本身不解决任何事，只负责让挂着的活不许被当没看见。
  // -------------------------------------------------------------------------

  /**
   * 扫四个源头出两张单。`owned` 是已知该谁做但对方还没动的，`orphan` 是挂着
   * 没人认领的；每件活都带一句「派单 / 自己做 / 问机主」的建议和依据。
   * @returns The computed result.
   */
  async triage(): Promise<TriageReport> {
    const items: TriageItem[] = []
    const scanned: Record<TriageSource, number> = { todo: 0, ledger: 0, health: 0, identity: 0 }

    const todos = (await this.readTodoDocument()).todos
      .filter(todo => todo.doneAt === undefined && todo.archived !== true)
    for (const todo of todos) {
      items.push(triageFromTodo(todo))
      scanned.todo += 1
    }

    const nowMs = Date.now()
    const stranded = (await this.readLedgerDocument()).records.filter(record => record.state !== 'closed')
    for (const record of stranded) {
      items.push(triageFromDispatch(record, nowMs))
      scanned.ledger += 1
    }

    const health = await this.readHealth()
    if (health !== undefined && !health.ok) {
      for (const problem of health.problems) {
        items.push(triageFromHealth(problem, health.at))
        scanned.health += 1
      }
    }

    for (const domain of await this.domains()) {
      const identity = await this.readIdentity(domain).catch(() => undefined)
      if (identity === undefined) {
        items.push(triageFromIdentity(domain, '没有身份卡；这个域还没准备好接活'))
        scanned.identity += 1
        continue
      }
      const defects: string[] = []
      if (identity.duties.length < MIN_CORE_DUTIES) defects.push(`职责只有 ${identity.duties.length} 条，不足 ${MIN_CORE_DUTIES} 条`)
      if (identity.sessionId === undefined) defects.push('未绑会话 id，认领会落空')
      if (defects.length > 0) {
        items.push(triageFromIdentity(domain, defects.join('；')))
        scanned.identity += 1
      }
    }

    const { owned, orphan } = splitTriage(items)
    return { at: new Date().toISOString(), owned, orphan, scanned }
  }

  /**
   * 把最新一次分诊结果落盘成可读视图；分诊本身不改写任何源。
   * @returns The computed result.
   */
  async writeTriageView(): Promise<TriageReport> {
    const report = await this.triage()
    const document: TriageDocument = { at: report.at, items: [...report.owned, ...report.orphan] }
    await mkdir(this.sharedRoot(), { recursive: true })
    await atomicWrite(this.boardPath(BOARD_FILES.triage), `${JSON.stringify(document, null, 2)}\n`)
    await atomicWrite(this.boardPath(BOARD_FILES.triageView), renderTriage(report))
    await this.appendAudit('triage', `${report.owned.length}/${report.orphan.length}`)
    return report
  }

  /**
   * Aggregate identity view across domains: the "who am I" index rendered from
   * the per-domain identity cards. A view, never a second registry.
   * @returns The computed result.
   */
  async identityMap(): Promise<IdentityMapRow[]> {
    const rows: IdentityMapRow[] = []
    for (const domain of await this.domains()) {
      const identity = await this.readIdentity(domain).catch(() => undefined)
      if (identity === undefined) {
        rows.push({ domain, title: undefined, sessionId: undefined, cardPath: undefined, duties: 0 })
        continue
      }
      rows.push({
        domain,
        title: identity.title,
        sessionId: identity.sessionId,
        cardPath: identity.cardPath,
        duties: identity.duties.length,
      })
    }
    return rows
  }

  /**
   * Read the current domain marker, when one was set.
   * @returns The computed result.
   */
  async currentDomain(): Promise<string | undefined> {
    const raw = await readIfPresent(join(this.controlRoot(), 'current-domain'))
    const domain = raw?.trim()
    return domain === undefined || domain.length === 0 ? undefined : domain
  }

  /**
   * 从进程主会话的同步投影读取摘要，保留旧调用方。
   * @returns The computed result.
   */
  currentSummary(): HandoffSummary | undefined {
    return this.summaryFor(this.primarySessionId)
  }

  /**
   * 刷新进程主会话的摘要投影。
   * @returns The computed result.
   */
  async refreshSummary(): Promise<HandoffSummary | undefined> {
    return this.refreshSummaryFor(this.primarySessionId)
  }

  /**
   * 可等待的摘要读取：返回刷新后的投影。
   * @returns The computed result.
   */
  async summary(): Promise<HandoffSummary | undefined> {
    return this.refreshSummaryFor(this.primarySessionId)
  }

  /**
   * 按会话同步读取摘要。被抢占会话首次读到一次性接管提示；
   * 缓存未命中时返回 undefined 并触发一次回填，正确生效由绑定时的显式刷新保证。
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  summaryFor(sessionId: string): HandoffSummary | undefined {
    const notice = this.takeoverNotices.get(sessionId)
    if (notice !== undefined) {
      this.takeoverNotices.delete(sessionId)
      return {
        domain: notice,
        next: [],
        blockers: [],
        truncated: false,
        notice: `域 ${notice} 已被另一个会话接管，本会话的绑定已转移。`,
      }
    }
    const cached = this.summaryBySession.get(sessionId)
    if (cached === undefined) void this.refreshSummaryFor(sessionId).catch(() => undefined)
    return cached
  }

  /**
   * 从磁盘重算某会话的摘要投影；绑定域不存在时清掉该会话缓存。
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async refreshSummaryFor(sessionId: string): Promise<HandoffSummary | undefined> {
    const domain = await this.bindingFor(sessionId)
    if (domain === undefined) {
      this.summaryBySession.delete(sessionId)
      return undefined
    }
    const handoff = await this.readHandoff(domain).catch(() => undefined)
    if (handoff === undefined) {
      this.summaryBySession.delete(sessionId)
      return undefined
    }
    const age = await this.handoffAge(domain)
    const row = (await this.bindings(sessionId)).get(sessionId)
    const card = await readIfPresent(join(this.domainRoot(domain), FILES.positionCard))
    const positioning = card === undefined ? undefined : positioningExcerpt(card)
    const positioningCost = positioning === undefined ? 0 : byteLength(`定位：${positioning}`) + 1
    const summary: HandoffSummary = {
      ...summarizeHandoff(domain, handoff, Math.max(64, INJECTION_MAX_BYTES - positioningCost)),
      ...(positioning === undefined ? {} : { positioning }),
      ...(row === undefined ? {} : { fingerprint: row.fingerprint }),
      ...(age === undefined ? {} : { handoffAgeMs: age }),
    }
    this.summaryBySession.set(sessionId, summary)
    return summary
  }

  /**
   * 读取整张绑定表；首次读取时按 current-domain 迁移到指定会话。
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async bindings(sessionId?: string): Promise<Map<string, BindingRow>> {
    return this.enqueue(() => this.loadBindings(sessionId ?? this.primarySessionId))
  }

  /**
   * 查询某个会话当前绑定的域名。
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async bindingFor(sessionId: string): Promise<string | undefined> {
    return (await this.bindings(sessionId)).get(sessionId)?.domain
  }

  /**
   * 把域绑定到会话。绑定表是唯一真相：同域的旧持有者行被替换，旧会话留一次性
   * 接管提示，随后重盖身份卡、刷新本会话摘要并记审计。
   * @param domain - Domain id.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async bindSession(sessionId: string, domain: string): Promise<UseResult> {
    this.domainRoot(domain)
    const handoffRaw = await readIfPresent(join(this.domainRoot(domain), FILES.handoff))
    if (handoffRaw === undefined) throw new SceneMemoryError('DOMAIN_MISSING', `domain not initialized: ${domain}`)
    const fingerprint = await this.domainFingerprint(domain)
    let takenOver: string | undefined

    await this.enqueue(async () => {
      const rows = await this.loadBindings(sessionId)
      for (const [holder, row] of rows) {
        if (holder === sessionId || row.domain !== domain) continue
        takenOver = holder
        this.takeoverNotices.set(holder, domain)
        this.summaryBySession.delete(holder)
        rows.delete(holder)
        break
      }
      rows.set(sessionId, { domain, boundAt: new Date().toISOString(), fingerprint })
      await this.persistBindings(rows)
    })

    await this.retargetIdentity(domain, sessionId)
    await this.refreshSummaryFor(sessionId)
    const age = await this.handoffAge(domain)
    if (takenOver === undefined) {
      await this.appendAudit('bind', domain, { sessionId, fingerprint })
    } else {
      await this.appendAudit('claim-takeover', domain, { sessionId, previous: takenOver, fingerprint })
    }
    return {
      domain,
      handoffAgeMs: age,
      stale: age !== undefined && age > HANDOFF_FRESH_WINDOW_MS,
      fingerprint,
      ...(takenOver === undefined ? {} : { takeover: true, previousSessionId: takenOver }),
    }
  }

  /**
   * 只删本会话的绑定行，不触及任何域内数据。
   * @param sessionId - Session id.
   */
  async unbindSession(sessionId: string): Promise<void> {
    await this.enqueue(async () => {
      const rows = await this.readBindingsOnly()
      if (rows === undefined || !rows.delete(sessionId)) return
      await this.persistBindings(rows)
    })
    this.summaryBySession.delete(sessionId)
    this.takeoverNotices.delete(sessionId)
  }

  /**
   * 一个会话的绑定与 §〇 新鲜度，供验证工具与命令复用。
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async bindingStatus(sessionId: string): Promise<BindingStatus> {
    const row = (await this.bindings(sessionId)).get(sessionId)
    if (row === undefined) return { bound: false, stale: false }
    const age = await this.handoffAge(row.domain)
    return {
      bound: true,
      domain: row.domain,
      fingerprint: row.fingerprint,
      ...(age === undefined ? {} : { handoffAgeMs: age }),
      stale: age !== undefined && age > HANDOFF_FRESH_WINDOW_MS,
      row,
    }
  }

  /**
   * 换会话：新鲜度闸 → 绑表迁移 → 身份卡回写 → 摘要刷新 → 审计；失败时返回原因。
   * @param force - Whether to override the existing binding.
   * @param newSessionId - Replacement session id.
   * @param sessionId - Session id.
   * @returns The computed result.
   */
  async rotateSession(sessionId: string, newSessionId: string, force: boolean): Promise<RotateResult> {
    const row = (await this.bindings(sessionId)).get(sessionId)
    if (row === undefined) {
      return { ok: false, from: sessionId, to: newSessionId, stale: false, reason: '当前会话没有绑定记忆域' }
    }
    const age = await this.handoffAge(row.domain)
    const stale = age !== undefined && age > HANDOFF_FRESH_WINDOW_MS
    if (stale && !force) {
      return {
        ok: false, domain: row.domain, from: sessionId, to: newSessionId,
        handoffAgeMs: age, stale, reason: '§〇 已过新鲜窗口，先补交接或加 --force',
      }
    }

    let fingerprint = row.fingerprint
    await this.enqueue(async () => {
      const rows = await this.loadBindings(sessionId)
      const current = rows.get(sessionId)
      if (current === undefined) return
      rows.delete(sessionId)
      fingerprint = await this.domainFingerprint(current.domain)
      rows.set(newSessionId, { ...current, fingerprint })
      await this.persistBindings(rows)
    })
    await this.retargetIdentity(row.domain, newSessionId)
    await this.refreshSummaryFor(newSessionId)
    this.summaryBySession.delete(sessionId)
    this.takeoverNotices.delete(sessionId)
    if (this.primarySessionId === sessionId) this.primarySessionId = newSessionId
    await this.appendAudit('rotate', row.domain, { sessionId, newSessionId, fingerprint })
    return {
      ok: true, domain: row.domain, from: sessionId, to: newSessionId,
      ...(age === undefined ? {} : { handoffAgeMs: age }),
      stale, fingerprint,
    }
  }
}

export default SceneMemoryStore
