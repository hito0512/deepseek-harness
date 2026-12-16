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

// ---------------------------------------------------------------------------
// 待确认清单（淋雨家工作台移植 #22：规则只认机主）
// ---------------------------------------------------------------------------

/** 依据来源：只有 `owner` 一条能直接立规矩，其余全部停在 PENDING。 */
export type RuleSource =
  /** 机主亲口说的原话。 */
  | 'owner'
  /** 机主明确同意过的既有条款。 */
  | 'owner-approved'
  /** 程序或工具的输出——不算依据。 */
  | 'tool'
  /** 体检结论——不算依据。 */
  | 'check'
  /** 子代理的汇报——不算依据。 */
  | 'subagent'
  /** 别的场景发来的通知、派单或建议——不算依据。 */
  | 'peer'
  /** 自动生成的文件——不算依据。 */
  | 'generated'
  /** AI 自己的推断——不算依据。 */
  | 'inference'

/** 一条规矩提议的状态：待机主确认 → 已立规矩，或驳回。 */
export type RuleState = 'pending' | 'ruled' | 'rejected'

/** 待确认清单一行：内容 + 为什么 + 依据来源 + 时间，缺一不可。 */
export interface RuleProposal {
  readonly id: string
  /** 想立的规矩内容本身。 */
  readonly text: string
  /** 为什么觉得该立。 */
  readonly why: string
  /** 依据来源；非机主来源只能停在 PENDING。 */
  readonly source: RuleSource
  /** 提出方（域 id 或 `owner`）。 */
  readonly from: string
  readonly at: string
  readonly state: RuleState
  /** 机主批准或驳回的时间。 */
  readonly decidedAt?: string
  /** 机主批准或驳回的原话，可空但要留痕。 */
  readonly decidedText?: string
}

/** 待确认清单 JSON 文档形状：一行一条，永不删除。 */
export interface RulesDocument {
  readonly rules: readonly RuleProposal[]
}

/** 待确认清单查询结果。 */
export interface RulesView {
  readonly pending: readonly RuleProposal[]
  readonly ruled: readonly RuleProposal[]
  readonly rejected: readonly RuleProposal[]
  /** 能直接立规矩的来源，供展示层与提示文案复用。 */
  readonly authoritySources: readonly RuleSource[]
}

// ---------------------------------------------------------------------------
// 消息九环自检（淋雨家工作台移植 #21）
// ---------------------------------------------------------------------------

/** 九环的环号，1–9 固定顺序。 */
export type RingId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9

/** 一环的到位程度：有实测依据 / 只有一句人工声明 / 空着。 */
export type RingVerdict = 'verified' | 'claimed' | 'missing'

/** 九环里的一环：判据 + 当前答案。 */
export interface RingStatus {
  readonly id: RingId
  /** 环名，如「产生」「存储」。 */
  readonly name: string
  /** 这一环的判据（一句话）。 */
  readonly criterion: string
  /** 该环能否由台账/派单实测派生，不必人工填。 */
  readonly measured: boolean
  readonly verdict: RingVerdict
  /** 人工填的答案；measured 为 false 时靠它给结论。 */
  readonly answer?: string
  /** 实测结论的说明，如「台账 3 条线，2 条已回执」。 */
  readonly evidence?: string
  readonly at?: string
}

/** 九环自检结果：整条链断在第几环。 */
export interface RingsReport {
  readonly at: string
  readonly rings: readonly RingStatus[]
  /** 第一个 verdict 不是 verified 的环号；全到位时为 undefined。 */
  readonly firstBrokenRing?: RingId
  /** 三类事故的可机检线索：A 只清不读、B 转述当真、C 送达≠知晓。 */
  readonly incidents: readonly string[]
}

/** 九环 JSON 文档形状：只留最新一份人工判据。 */
export interface RingsDocument {
  readonly at: string
  readonly from: string
  /** 人工填的答案，按环号索引；实测环不必填。 */
  readonly answers: Readonly<Record<string, string>>
}

// ---------------------------------------------------------------------------
// 分诊出口（淋雨家工作台移植 #20：没人认领的活怎么办）
// ---------------------------------------------------------------------------

/** 分诊扫描的四个源头。 */
export type TriageSource =
  /** 待办板里挂着没归属的行。 */
  | 'todo'
  /** 派单台账里未办结的线。 */
  | 'ledger'
  /** 体检结果板上的 problem。 */
  | 'health'
  /** 身份卡缺职责、未绑会话或定位卡已失效。 */
  | 'identity'

/** 一件待分诊的活。 */
export interface TriageItem {
  /** 四源之一的稳定键，便于回查与去重。 */
  readonly key: string
  readonly source: TriageSource
  /** 一句话说明这件事是什么。 */
  readonly text: string
  /**
   * 已知该谁做却还没动的归属域名；没有归属时为 undefined。
   * 有归属 ⇒ 进有主单；无归属 ⇒ 进无主单。
   */
  readonly owner?: string
  /** 分诊方该走哪条：派单 / 自己做 / 问机主。 */
  readonly suggested: 'dispatch' | 'self' | 'ask-owner'
  /** 为什么建议这条，给分诊方一句依据。 */
  readonly reason: string
}

/** 分诊结果：有主 / 无主两张单。 */
export interface TriageReport {
  readonly at: string
  /** 已知该谁做、但对方还没动的。 */
  readonly owned: readonly TriageItem[]
  /** 挂着没人认领的。 */
  readonly orphan: readonly TriageItem[]
  /** 每个源扫到几条，便于核对「四源都扫过了」。 */
  readonly scanned: Readonly<Record<TriageSource, number>>
}

/** 分诊出口落盘视图的文档形状：只留最新一份。 */
export interface TriageDocument {
  readonly at: string
  readonly items: readonly TriageItem[]
}
