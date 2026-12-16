// ---------------------------------------------------------------------------
// 共享层三块板（淋雨家工作台移植 #11 #12 #13）
// ---------------------------------------------------------------------------

/** 待办板一行；全机唯一落点，一件事一行。 */
export interface TodoItem {
  readonly id: string
  readonly text: string
  readonly from: string
  readonly at: string
  readonly doneAt?: string
  /** true 表示挂起太久搬进归档段，不再是待办。 */
  readonly archived?: boolean
}

/** 待办板 JSON 文档形状。 */
export interface TodoDocument {
  readonly todos: readonly TodoItem[]
}

/** 总索引/文档台账的四状态：活 / 常备（180 天）/ 留档 / 待清（7 天）。 */
export type IndexStatus = 'active' | 'standing' | 'archived' | 'sweep'

/** 总索引一行：新建或移动时就登记。 */
export interface LedgerEntry {
  readonly path: string
  readonly status: IndexStatus
  readonly at: string
  readonly owner?: string
  readonly note?: string
}

/** 总索引 JSON 文档形状。 */
export interface IndexDocument {
  readonly entries: readonly LedgerEntry[]
}

/** 体检 JSON 文档形状：只留最新一份。 */
export interface HealthDocument {
  readonly at: string
  readonly from: string
  readonly ok: boolean
  readonly problems: readonly string[]
  readonly warnings: readonly string[]
}

// ---------------------------------------------------------------------------
// 派单体系（淋雨家工作台移植 #14 #15 #16 #17）
// ---------------------------------------------------------------------------

/** 一条派单线的状态机：已派 → 已回执 → 已销账；超时未回执由台账查询标注。 */
export type DispatchState = 'dispatched' | 'acknowledged' | 'closed'

/** 派单台账一行（一行一条，永不删除）。 */
export interface DispatchRecord {
  /** sha256(线首派单正文) 前 12 位，同一条线的公共键。 */
  readonly hash: string
  readonly from: string
  readonly to: string
  readonly at: string
  readonly text: string
  readonly state: DispatchState
  /** 投递方式：收件箱落盘或同进程唤醒。 */
  readonly delivered: 'inbox' | 'steer'
  /** 本线已投递消息数（派单 + 回执 + 知悉），上限 3。 */
  readonly thread: number
  readonly ackAt?: string
  readonly ackText?: string
  readonly closedAt?: string
  readonly closedText?: string
}

/** 派单台账 JSON 文档形状：一行一条，永不删除。 */
export interface LedgerDocument {
  readonly records: readonly DispatchRecord[]
}

/** 一条已投递到某域收件箱的消息。 */
export interface InboxEntry {
  readonly hash: string
  readonly kind: 'dispatch' | 'ack' | 'closed'
  readonly from: string
  readonly at: string
  readonly text: string
  /** true 表示派单线已走完（知悉/结束），收件箱行可随归档清理。 */
  readonly ended?: boolean
}

/** 派单台账查询结果：两张单。 */
export interface LedgerView {
  /** 我发出、还没人回的。 */
  readonly sentUnacked: readonly DispatchRecord[]
  /** 别人在等我回的。 */
  readonly receivedWaiting: readonly DispatchRecord[]
  /** 派出后超过该窗口（毫秒）没有回执的按「未回执」标注。 */
  readonly unackWindowMs: number
}
