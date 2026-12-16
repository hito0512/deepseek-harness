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
  renderHandoff,
  summarizeHandoff,
  validateHandoffBytes,
  validateIdentity,
  validateWriteBack,
} from './handoff.ts'
import type {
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
} from './types.ts'
import {
  HANDOFF_FILE_MAX_BYTES,
  HANDOFF_FRESH_WINDOW_MS,
  HANDOFF_MAX_BYTES,
  PROJECT_MEMORY_MAX_BYTES,
} from './types.ts'

/** Directory names inside one domain. */
const FILES = {
  handoff: 'handoff.json',
  handoffView: '交接.md',
  decisions: 'decisions.md',
  identity: 'identity.json',
  index: 'index.md',
  projects: 'projects',
  archive: 'archive',
} as const

/** Shared-layer file names, rooted at the memory root, outside every domain. */
const SHARED = {
  dir: '_shared',
  notices: '跨场景通知.md',
  exceptions: '例外.json',
} as const

const AUDIT_DIR = '_audit'
const AUDIT_FILE = '写入日志.jsonl'

const INJECTION_MAX_BYTES = 512

/** Filesystem failure with a stable code for command rendering. */
export type StoreErrorCode =
  | 'DOMAIN_INVALID'
  | 'DOMAIN_EXISTS'
  | 'DOMAIN_MISSING'
  | 'DOMAIN_FOREIGN'
  | 'HANDOFF_INVALID'
  | 'WRITEBACK_INVALID'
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
}

/** Result of claiming a domain by the current session id. */
export interface ClaimResult {
  readonly domain: string
  readonly identity: Identity | undefined
  readonly handoff: Handoff
  readonly stale: boolean
  /** true when this call performed the binding; false when the domain was already bound. */
  readonly claimed: boolean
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

/** Whether a domain id is a safe single path segment, allowing Unicode letters and digits. */
export function isDomainId(value: string): boolean {
  return value.length > 0 && /^[\p{L}\p{N}_-]+$/u.test(value) && value !== '.' && value !== '..'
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

/** UTF-8 byte size of a file; missing files count as zero. */
async function byteSize(path: string): Promise<number> {
  const info = await stat(path).catch(() => undefined)
  return info?.size ?? 0
}

/** Stable sha256 fingerprint over the canonical identity fields. */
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
  /** Synchronous projection of the current §〇 summary, refreshed on write paths. */
  private summaryCache: HandoffSummary | undefined

  constructor(ctx: Context) {
    super(ctx, 'sceneMemory')
    this.summaryCache = undefined
  }

  /** Absolute root for one domain's directory. */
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

  /** List domain ids that exist on disk. Underscore-prefixed roots are shared-layer, not domains. */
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
   * the notice board, never a direct write.
   */
  private async assertWritable(domain: string): Promise<void> {
    const current = await this.currentDomain()
    if (current !== undefined && current !== domain) {
      throw new SceneMemoryError('DOMAIN_FOREIGN', `domain ${domain} is not the bound domain ${current}; post a notice instead of writing`)
    }
  }

  /** Create a domain skeleton. An existing handoff is left untouched. */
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
    return { domain, created, root }
  }

  /** Read one domain's §〇 handoff. */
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
   */
  async writeHandoff(domain: string, handoff: Handoff): Promise<HandoffWriteResult> {
    await this.assertWritable(domain)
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
    if (await this.currentDomain() === domain) this.summaryCache = summarizeHandoff(domain, stamped, INJECTION_MAX_BYTES)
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

  /** Append one line to the file index; existing lines are never rewritten. */
  async appendIndexEntry(domain: string, entry: IndexEntry): Promise<void> {
    const path = join(this.domainRoot(domain), FILES.index)
    const current = (await readIfPresent(path)) ?? '# 文件索引\n'
    const next = `${current.trimEnd()}\n- ${entry.path}（${entry.state}）\n`
    await atomicWrite(path, next)
  }

  /** Append one write-back payload to the durable decisions log. */
  async appendDecision(domain: string, text: string): Promise<Decision> {
    await this.assertWritable(domain)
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
   * Regenerate identity.json with fresh fingerprints. When `cardPath` points
   * at an existing navigation card, its content hash is stamped so a later
   * card edit makes the identity stale and `check` reports it.
   */
  async stamp(domain: string, input: Omit<Identity, 'fingerprint'>): Promise<Identity> {
    await this.assertWritable(domain)
    const root = this.domainRoot(domain)
    let cardFingerprint: string | undefined
    if (input.cardPath !== undefined && input.cardPath.length > 0) {
      const card = await readIfPresent(input.cardPath)
      if (card === undefined) {
        throw new SceneMemoryError('IO_ERROR', `navigation card not found: ${input.cardPath}`)
      }
      cardFingerprint = createHash('sha256').update(card, 'utf8').digest('hex')
    }
    const identity: Identity = {
      ...input,
      ...(cardFingerprint === undefined ? {} : { cardFingerprint }),
      fingerprint: identityFingerprint(input),
    }
    await atomicWrite(join(root, FILES.identity), `${JSON.stringify(identity, null, 2)}\n`)
    await this.appendAudit('stamp', domain, { fingerprint: identity.fingerprint.slice(0, 12) })
    return identity
  }

  /** Read the current identity card. */
  async readIdentity(domain: string): Promise<Identity | undefined> {
    const raw = await readIfPresent(join(this.domainRoot(domain), FILES.identity))
    if (raw === undefined) return undefined
    return JSON.parse(raw) as Identity
  }

  /** Overwrite the file index with the supplied entries. */
  async writeIndex(domain: string, entries: readonly IndexEntry[]): Promise<void> {
    const lines = ['# 文件索引', '']
    for (const entry of entries) lines.push(`- ${entry.path}（${entry.state}）`)
    await atomicWrite(join(this.domainRoot(domain), FILES.index), `${lines.join('\n')}\n`)
  }

  /** One exception entry from the shared exception list. */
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

  /** Structural check over one domain, or every domain when none is given. */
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
      for (const file of [FILES.handoff, FILES.handoffView, FILES.decisions, FILES.identity, FILES.index]) {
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
      reports.push({
        domain: name,
        ok: findings.every(finding => finding.severity !== 'problem'),
        findings,
      })
    }
    return reports
  }

  /** One row per domain, listing missing required files. */
  async list(): Promise<DomainRow[]> {
    const rows: DomainRow[] = []
    for (const domain of await this.domains()) {
      const root = this.domainRoot(domain)
      const missing: string[] = []
      for (const file of [FILES.handoff, FILES.handoffView, FILES.decisions, FILES.identity, FILES.index]) {
        const info = await stat(join(root, file)).catch(() => undefined)
        if (info === undefined) missing.push(file)
      }
      rows.push({ domain, missing })
    }
    return rows
  }

  /**
   * Bind the current domain for this harness process and persist the marker.
   * Returns the age of the domain's §〇; a stale handoff means the domain was
   * left without a fresh handover and the caller should say so.
   */
  async useDomain(domain: string): Promise<UseResult> {
    this.domainRoot(domain)
    const handoffRaw = await readIfPresent(join(this.domainRoot(domain), FILES.handoff))
    if (handoffRaw === undefined) throw new SceneMemoryError('DOMAIN_MISSING', `domain not initialized: ${domain}`)
    await mkdir(this.controlRoot(), { recursive: true })
    await atomicWrite(join(this.controlRoot(), 'current-domain'), `${domain}\n`)
    const bound = await this.readHandoff(domain)
    this.summaryCache = summarizeHandoff(domain, bound, INJECTION_MAX_BYTES)
    const age = await this.handoffAge(domain)
    return { domain, handoffAgeMs: age, stale: age !== undefined && age > HANDOFF_FRESH_WINDOW_MS }
  }

  /** Age in milliseconds of the domain's current §〇 file, or undefined when absent. */
  async handoffAge(domain: string): Promise<number | undefined> {
    const info = await stat(join(this.domainRoot(domain), FILES.handoff)).catch(() => undefined)
    return info === undefined ? undefined : Date.now() - info.mtimeMs
  }

  /**
   * Claim a domain for the caller's session without a shell command: the
   * identity card stamped with this session id wins, and the domain is bound
   * as by `useDomain`. An already-bound process returns its domain unchanged.
   * Returns undefined when nothing is bound and no identity card matches, so
   * the caller can offer the domain list instead of guessing.
   */
  async claimBySession(sessionId: string): Promise<ClaimResult | undefined> {
    const current = await this.currentDomain()
    if (current !== undefined) {
      const use = await this.useDomain(current)
      return {
        domain: current,
        identity: await this.readIdentity(current).catch(() => undefined),
        handoff: await this.readHandoff(current),
        stale: use.stale,
        claimed: false,
      }
    }
    for (const domain of await this.domains()) {
      const identity = await this.readIdentity(domain).catch(() => undefined)
      if (identity?.sessionId !== sessionId) continue
      const use = await this.useDomain(domain)
      await this.appendAudit('claim', domain, { sessionId })
      return { domain, identity, handoff: await this.readHandoff(domain), stale: use.stale, claimed: true }
    }
    return undefined
  }

  /** Read the shared exception list; entries are data, never scattered in code. */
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

  /** Post one notice to the shared cross-domain board, latest on top. */
  async postNotice(fromDomain: string, text: string): Promise<void> {
    const findings = validateWriteBack(text, SHARED.notices)
    if (findings.length > 0) {
      throw new SceneMemoryError('WRITEBACK_INVALID', findings.map(finding => finding.message).join('; '))
    }
    const path = join(this.sharedRoot(), SHARED.notices)
    const current = (await readIfPresent(path)) ?? '# 跨场景通知\n\n'
    const entry = `- ${new Date().toISOString()}（来自 ${fromDomain}）：${text.trimEnd()}\n`
    const heading = current.indexOf('\n')
    const head = heading >= 0 ? current.slice(0, heading + 1) : `${current}\n`
    const body = heading >= 0 ? current.slice(heading + 1) : ''
    await mkdir(this.sharedRoot(), { recursive: true })
    await atomicWrite(path, `${head}\n${entry}${body}`.replace(/\n{3,}/u, '\n\n'))
    await this.appendAudit('notice', fromDomain)
  }

  /** Read the shared notice board verbatim. */
  async readNotices(): Promise<string | undefined> {
    return readIfPresent(join(this.sharedRoot(), SHARED.notices))
  }

  /**
   * Aggregate identity view across domains: the "who am I" index rendered from
   * the per-domain identity cards. A view, never a second registry.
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

  /** Read the current domain marker, when one was set. */
  async currentDomain(): Promise<string | undefined> {
    const raw = await readIfPresent(join(this.controlRoot(), 'current-domain'))
    const domain = raw?.trim()
    return domain === undefined || domain.length === 0 ? undefined : domain
  }

  /** Synchronously readable §〇 summary for the injection layer. */
  currentSummary(): HandoffSummary | undefined {
    return this.summaryCache
  }

  /**
   * Recompute the summary projection from disk. Call once at plugin start so a
   * domain bound in an earlier process is visible before the first write path.
   */
  async refreshSummary(): Promise<HandoffSummary | undefined> {
    const domain = await this.currentDomain()
    if (domain === undefined) {
      this.summaryCache = undefined
      return undefined
    }
    const handoff = await this.readHandoff(domain).catch(() => undefined)
    this.summaryCache = handoff === undefined
      ? undefined
      : summarizeHandoff(domain, handoff, INJECTION_MAX_BYTES)
    return this.summaryCache
  }

  /** Short §〇 summary for callers that can await; returns the refreshed projection. */
  async summary(): Promise<HandoffSummary | undefined> {
    return this.refreshSummary()
  }
}

export default SceneMemoryStore
