/**
 * Domain types for the scene-memory store.
 * @module @deepseek-ai/dsh-scene-memory/types
 */

/** Structural budgets inherited from the source skeleton. These are shape limits, not performance claims. */
export const HANDOFF_MAX_BYTES = 4096
/**
 * Maximum byte size of a handoff file.
 */
export const HANDOFF_FILE_MAX_BYTES = 25 * 1024
/**
 * Maximum byte size of a project memory file.
 */
export const PROJECT_MEMORY_MAX_BYTES = 8 * 1024
/**
 * Minimum number of core duties in an identity card.
 */
export const MIN_CORE_DUTIES = 3
/**
 * Maximum line count for a handoff write.
 */
export const HANDOFF_WRITE_MAX_LINES = 10
/**
 * Maximum byte size of a handoff write.
 */
export const HANDOFF_WRITE_MAX_BYTES = 2 * 1024
/** Active notice board red line; older entries move to `_shared/archive/` once a post would exceed it. */
export const NOTICE_BOARD_MAX_BYTES = 16 * 1024
/** A §〇 older than this window is stale; binding to its domain warns first. */
export const HANDOFF_FRESH_WINDOW_MS = 2 * 60 * 60 * 1000

/** Agent family that carries follow-up tasks for one scene domain. */
export type SceneExecutor = 'workbuddy' | 'qwen'

/** Persisted executor choice for one scene domain; null means the owner has not chosen yet. */
export interface SceneExecutorView {
  /** Domain whose preference was read or written. */
  readonly domain: string
  /** Chosen executor, or null when no choice is recorded. */
  readonly executor: SceneExecutor | null
}

/** Severity of a check finding: problems fail the gate, warnings only report. */
export type FindingSeverity = 'problem' | 'warn'

/** One check finding; findings are data, not thrown errors. */
export interface CheckFinding {
  readonly code: string
  readonly path: string
  readonly message: string
  readonly severity: FindingSeverity
}

/** Lifecycle state of a file registered in the index. */
export type IndexState = 'active' | 'standing' | 'archived' | 'pending-cleanup'

/** One entry in the file index. */
export interface IndexEntry {
  readonly path: string
  readonly state: IndexState
}

/** One project note reference in the handoff. */
export interface HandoffProjectRef {
  readonly id: string
  readonly title: string
  readonly state: IndexState
}

/** A pending next step carried in §〇. */
export interface HandoffNext {
  readonly text: string
}

/** A blocker carried in §〇. */
export interface HandoffBlocker {
  readonly text: string
}

/** A change carried in §〇. */
export interface HandoffChange {
  readonly text: string
}

/**
 * §〇 handoff: the single latest handover record. Structurally authoritative;
 * Markdown is a render product, never a second source of truth.
 */
export interface Handoff {
  readonly lastHandover: string
  readonly projects: readonly HandoffProjectRef[]
  readonly changes: readonly HandoffChange[]
  readonly next: readonly HandoffNext[]
  readonly blockers: readonly HandoffBlocker[]
  /** ISO timestamp of the latest write; the handover signature required by the rotation protocol. */
  readonly updatedAt?: string
}

/** A durable decision or pitfall appended to §五. */
export interface Decision {
  readonly text: string
  readonly at: string
}

/** Tool-generated identity card for a domain. */
export interface Identity {
  readonly id: string
  readonly title: string
  readonly duties: readonly string[]
  readonly boundaries: string
  /** sha256 fingerprint over the canonical identity fields. */
  readonly fingerprint: string
  /** Bound session id, kept in sync by the rotation protocol. */
  readonly sessionId?: string
  /** Path of the navigation card this identity stamps; the card is user-owned. */
  readonly cardPath?: string
  /** sha256 of the card file at stamp time; a changed card makes this stale. */
  readonly cardFingerprint?: string
}

/** Aggregate result of a structural check over one domain. */
export interface CheckReport {
  readonly domain: string
  readonly ok: boolean
  readonly findings: readonly CheckFinding[]
}

/**
 * A domain that by design keeps its memory outside the standard directory
 * layout. Declared in the shared exception list instead of scattered in code.
 */
export interface ExceptionRoot {
  readonly path: string
  readonly label: string
  readonly kind: 'file' | 'dir'
}

/**
 * One exception recorded for a memory domain.
 */
export interface ExceptionEntry {
  readonly id: string
  readonly title?: string
  readonly roots: readonly ExceptionRoot[]
  readonly card?: string
  readonly why?: string
}

/** Compact summary used by the injection layer. */
export interface HandoffSummary {
  readonly domain: string
  readonly next: readonly string[]
  readonly blockers: readonly string[]
  readonly truncated: boolean
  /** 域指纹前 12 位，注入段据此展示绑定域的可核验身份。 */
  readonly fingerprint?: string
  /** 当前 §〇 的年龄（毫秒），注入段据此展示新鲜度。 */
  readonly handoffAgeMs?: number
  /** 被抢占会话首次读到的接管提示，读出后即清除。 */
  readonly notice?: string
  /** §一/§二 excerpt of the domain's 定位卡, injected ahead of §〇 lines. */
  readonly positioning?: string
}

/** Kinds a candidate write-back may carry. */
export type CandidateKind = 'decision' | 'handoff' | 'rule' | 'skill' | 'project'

/** Lifecycle of one candidate write-back. */
export type CandidateState = 'pending' | 'accepted' | 'rejected'

/** One candidate write-back extracted from a conversation, awaiting the owner. */
export interface CandidateRecord {
  /** Stable id derived from kind, text and evidence. */
  readonly id: string
  /** What sort of memory the candidate is. */
  readonly kind: CandidateKind
  /** Candidate memory text. */
  readonly text: string
  /** Evidence from the conversation that justifies it. */
  readonly evidence: string
  /** Domain that submitted it. */
  readonly from: string
  /** Time it was recorded. */
  readonly at: string
  /** Pending until the owner accepts or rejects it. */
  readonly state: CandidateState
  /** Owner's confirmation text, once decided. */
  readonly decidedBy?: string
  /** Decision time, once decided. */
  readonly decidedAt?: string
}

/** Lifecycle of one per-domain skill. */
export type SkillStatus = 'draft' | 'active' | 'deprecated'

/** Registry row of one private skill owned by a memory domain. */
export interface SkillRecord {
  /** Kebab-case skill id (also its directory name). */
  readonly id: string
  /** Display name taken from the skill's first heading. */
  readonly name: string
  /** Short routing description. */
  readonly description: string
  /** Draft until the owner activates it; deprecated keeps history. */
  readonly status: SkillStatus
  /** Current version; each revision writes a new immutable file. */
  readonly version: number
  /** Domain that owns the skill. */
  readonly from: string
  /** Creation time. */
  readonly at: string
  /** Last revision time. */
  readonly updatedAt: string
  /** Evidence carried from the accepted candidate. */
  readonly evidence?: string
}

/** 绑定表中的一行：一个会话在某一时刻只持有一个域。 */
export interface BindingRow {
  readonly domain: string
  readonly boundAt: string
  /** 绑定时的域指纹（身份卡 sha256 前 12 位，无身份卡时为域名哈希）。 */
  readonly fingerprint: string
}

/** 一个会话当前绑定的域与 §〇 新鲜度。 */
export interface BindingStatus {
  readonly bound: boolean
  readonly domain?: string
  readonly fingerprint?: string
  readonly handoffAgeMs?: number
  readonly stale: boolean
  readonly row?: BindingRow
}

/** 换会话执行结果；失败时 reason 给出原因。 */
export interface RotateResult {
  readonly ok: boolean
  readonly domain?: string
  readonly from: string
  readonly to: string
  readonly handoffAgeMs?: number
  readonly stale: boolean
  readonly fingerprint?: string
  readonly reason?: string
}
