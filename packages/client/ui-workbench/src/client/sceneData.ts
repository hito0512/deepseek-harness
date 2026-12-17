/**
 * Build-time snapshot data for the three built-in workbench views.
 *
 * The browser cannot read local memory files: the Host RPC only projects
 * bindings and the notice board. These constants are a faithful snapshot of
 * the real files on the author's machine, embedded as read-only projection —
 * the same framing the workbench already uses for live scene data. They are
 * declared in a `.ts` module (not JSX) so product copy stays in locale files:
 * the views render these through typed fields, never as literal UI text.
 * @module @deepseek-ai/dsh-client-ui-workbench/client/sceneData
 */

/**
 * Chrome labels for the three built-in views. Kept beside the snapshot data
 * in this `.ts` module so the read-only projection stays self-contained;
 * presentation code references fields, never literal product copy.
 */
export const CHROME = {
  cmd: {
    board: '派单板 · 我发出的',
    boardStat: '进行 1 · 待接 1 · 已回执 1',
    notice: '通知板 · 共享层',
    noticeStat: '只落盘',
    inbox: '收件箱',
    inboxStat: '2 待回',
    pending: '待确认 · 规则只认机主',
    pendingStat: '1 待确认',
    ai: 'AI · 命令台',
    bound: 'command 域 · 已绑定',
    placeholder: '说一句要办的事，我路由到对应场景（派单 / 通知 / 查收件箱）',
    hint: '「通知所有场景，让他们收到回复」',
    readonly: '只读 + 路由 · 不写其他域记忆',
  },
  plan: {
    list: '待实现清单 · 按批次',
    listStat: '12 项 · six 组 · 取自 proposed note',
    gates: '验收 / 门禁动态',
    gatesStat: '取自 Acceptance criteria',
    pointers: '清单指针',
    pointersStat: '详细决策留 Agent Note',
    ai: 'AI · 规划台',
    todo: 'planning 域 · 待绑定',
    placeholder: '问规划：进展、批次、某项验收口径',
    hint: '「按批次列出待实现项」',
    injection: '注入上限 512 B · 待补写入口',
  },
  mem: {
    title: '记忆库 · 全部已保存记忆',
    content: '记忆内容',
    click: '点节点看原文',
    empty: '点一个节点，看它真实保存的内容',
    all: '全部',
    size: '大小',
  },
  state: { run: '进行', wait: '待接', done: '已回执' },
  field: { criteria: '判据', store: '落盘', ack: '回执' },
} as const

/** One dispatch row on the command board. */
export interface DispatchRow {
  readonly id: string
  readonly to: string
  readonly title: string
  readonly criteria: string
  readonly store: string
  readonly ack: string
  readonly state: 'run' | 'wait' | 'done'
}

/** One notice row on the shared notice board. */
export interface NoticeRow {
  readonly id: string
  readonly time: string
  readonly text: string
}

/** One card in the inbox or the pending-confirmation list. */
export interface InboxCard {
  readonly id: string
  readonly glyph: string
  readonly title: string
  readonly subtitle: string
  readonly tag: string
}

/** Command view snapshot: dispatch, notices, inbox, pending, and the routed demo turn. */
export const COMMAND = {
  dispatch: [
    { id: 'd1', to: '记忆库', title: '归档 A 方案要点', criteria: '结论+数字+风险齐全', store: 'projects/A方案-要点.md', ack: '写完调 ack 附路径', state: 'run' },
    { id: 'd2', to: '行情盯盘', title: '核对今日涨跌口径', criteria: '涨红跌绿', store: 'projects/涨跌口径.md', ack: '核对后 ack 附结论', state: 'wait' },
    { id: 'd3', to: '记忆库', title: '通知模板归档', criteria: '附落盘路径', store: '交接.md', ack: '已归档并附路径', state: 'done' },
  ],
  notices: [
    { id: 'n1', time: '10:42', text: '行情盯盘：今日盯盘结论已写入交接区' },
    { id: 'n2', time: '09:58', text: '记忆库：A 方案要点已归档' },
    { id: 'n3', time: '09:30', text: '系统：会话绑定刷新完成' },
  ],
  inbox: [
    { id: 'i1', glyph: '🧠', title: '记忆库 · 回执', subtitle: 'A 方案要点已归档，待 ack', tag: '待回' },
    { id: 'i2', glyph: '📈', title: '行情盯盘 · 派单', subtitle: '请求核对涨跌口径', tag: '待回' },
  ],
  pending: [
    { id: 'p1', glyph: '📜', title: '派单回执需附落盘路径', subtitle: 'pending · 等机主升格为 ruled', tag: '待确认' },
  ],
  ask: '通知所有场景，让他们收到回复',
  route: '通知走 notify 落共享层，只落盘、无回执。要回执得改成逐域派单：现有派单一次只能发一个域，逐个发。',
} satisfies {
  dispatch: readonly DispatchRow[]
  notices: readonly NoticeRow[]
  inbox: readonly InboxCard[]
  pending: readonly InboxCard[]
  ask: string
  route: string
}

/** One item in a planning batch. */
export interface PlanItem {
  readonly id: string
  readonly title: string
  readonly store: string
}

/** One batch of pending work. */
export interface PlanBatch {
  readonly id: string
  readonly name: string
  readonly note: string
  readonly items: readonly PlanItem[]
}

/** One acceptance gate row. */
export interface GateRow {
  readonly id: string
  readonly text: string
  readonly state: 'wait' | 'ok' | 'pending'
}

/** Planning view snapshot: batches, gates, and note pointers. */
export const PLANNING = {
  batches: [
    { id: 'b1', name: '批次 1', note: '共享层补齐 + 场景骨架（地基）', items: [
      { id: '1', title: 'areas 场景区域表', store: '_shared/areas/' },
      { id: '2', title: '宿主画像', store: '_shared/宿主画像.md' },
      { id: '3', title: '§一 §二 骨架与注入', store: '定位段' },
      { id: '4', title: '专属技能入口', store: 'Identity.skill' },
    ] },
    { id: 'bp', name: '并行', note: '宪法机制（独立）', items: [
      { id: '7', title: '宪法版本与留档', store: '待确认.json + version' },
    ] },
    { id: 'b2', name: '批次 2', note: '归档与审计', items: [
      { id: '5', title: '归档恢复', store: 'restoreFromArchive' },
      { id: '6', title: '审计覆盖面', store: 'check 扩三类' },
    ] },
    { id: 'b3', name: '批次 3', note: '跨场景广播', items: [
      { id: '8', title: '广播派单与汇总回执', store: 'dispatchBroadcast' },
    ] },
    { id: 'b4', name: '批次 4', note: '授权与订阅', items: [
      { id: '9', title: '授权强度分级与 observe 观察模式', store: 'strength' },
      { id: '10', title: '规则变更在途工单与复检', store: 'Policy version' },
      { id: '11', title: '工单按「在等谁」分 stage', store: '七类 stage' },
      { id: '12', title: '订阅扇出：来源线程后续消息到工单', store: 'Subscription' },
    ] },
  ],
  gates: [
    { id: 'T1', text: '第 1–12 项各自验收通过行为测试，含 4 条负向路径', state: 'wait' },
    { id: 'T2', text: 'npx vitest run packages/memory 全绿', state: 'wait' },
    { id: 'T3', text: 'pnpm run verify-agent-note-format 通过', state: 'wait' },
    { id: 'T4', text: '契约不变：域布局 / 审计 / check 分级 / 只增历史兼容', state: 'wait' },
    { id: 'T5', text: '不新增删除用户数据路径；归档只复制或回写正本', state: 'ok' },
    { id: 'G1', text: 'verify-translation-pairing 会拦单中文笔记，处理方式待机主定', state: 'pending' },
  ],
  pointers: [
    { id: 'note1', path: '.agents/notes/proposed/feature/2026-12-17-scene-memory-remaining-worklist.md', note: '清单全文：每项的图上出处、DSH 现状、实现、落点、验收、风险。' },
    { id: 'note2', path: '.agents/notes/proposed/feature/2026-12-17-plan-scene-for-roadmap-injection.md', note: '规划台交接：清单不自动进上下文，靠 planning 域把 next / blockers 注入开场。' },
  ],
  ask: '按批次列出待实现项',
  route: '1→2→3→4 是地基；7 并行；5→6 归档审计；8 广播；9→10、11→12 依次为授权与订阅。',
  injection: '§〇 只放「当前批次 + 下一步指针」；注入上限 512 B，超长按条截断。',
  isolation: 'planning 域按场景主权隔离；认领后开场可见，其他域看不到。',
} satisfies {
  batches: readonly PlanBatch[]
  gates: readonly GateRow[]
  pointers: readonly { id: string; path: string; note: string }[]
  ask: string
  route: string
  injection: string
  isolation: string
}

/** One memory file excerpt behind a graph node. */
export interface MemoryFile {
  readonly id: string
  readonly label: string
  readonly path: string
  readonly size: string
  readonly text: string
}

/** One of the seven real memory sources. */
export interface MemoryGroup {
  readonly id: string
  readonly label: string
  readonly color: string
  readonly summary: string
  readonly files: readonly MemoryFile[]
}

/** Memory library snapshot: seven sources, sixteen real files. */
export const MEMORY_ROOT = {
  label: 'DSH 记忆',
  path: '（四处落盘）',
  size: '7 类 · 16 份',
  text: [
    'DSH 已保存的记忆分散在四处：',
    '',
    '1. 域记忆  .dsh/data/memory/<域>/',
    '2. 项目笔记  .agents/notes/',
    '3. 执行总结  .workbuddy/memory/',
    '4. 会话记录  session_projcache/sessions/',
    '',
    '点任一节点查看它真实保存的内容。',
  ].join('\n'),
  color: '#3370ff',
}

export const MEMORY_GROUPS: readonly MemoryGroup[] = [
  { id: 'proj', label: '项目笔记', color: '#8b6ff0',
    summary: '路径：.agents/notes/\n方案、评估、待实现清单按状态分 proposed / implemented / archived / rejected，中英双语成对。',
    files: [
      { id: 'p1', label: '场景记忆剩余待实现清单', path: '.agents/notes/proposed/feature/2026-12-17-scene-memory-remaining-worklist.md', size: '16 312 B · 节选',
        text: ['# Agent Note: 场景记忆剩余待实现清单', '', 'Status: proposed', '', '## Problem', '', '拓扑总纲画了六层与 C1~C10 连线。DSH 已按移植评估笔记完成 #1~#22，并落了会话级绑定。拿这张总纲图逐节点对照当前代码后，还有若干节点没有对应实现。', '', '本清单只列未实现项。已实现项与明确不移植项不在本文范围。'].join('\n') },
      { id: 'p2', label: '会话级绑定 · 跨机交接', path: '.agents/notes/proposed/feature/2026-12-16-scene-memory-session-binding-implementation.md', size: '11 201 B · 节选',
        text: ['# Agent Note: 场景记忆会话级绑定与换会话协议', '', 'Status: proposed', '', '## Problem', '', '场景记忆三包与认领工具已落地，但绑定是进程级：useDomain 把域名写进标记文件，summaryCache 全进程单份。一个服务进程跑多条会话时必然串台。', '', '机主已拍板：绑定改会话级。'].join('\n') },
      { id: 'p3', label: '工作台机制移植评估', path: '.agents/notes/proposed/feature/2026-12-16-workbench-mechanism-porting-assessment.md', size: '8 273 B · 节选',
        text: ['# Agent Note: 工作台机制移植评估', '', 'Status: proposed', '', '逐项清单如下。状态含义：✅ 已移植　⬜ 未移植　❓ 讨论后定　⛔ 不移植。', '', '| # | 机制 | 状态 |', '|---|---|---|', '| 1 | §〇 交接 | ✅ |', '| 2 | 项目记忆 | ✅ |', '| 3 | 身份卡 | ✅ |'].join('\n') },
    ] },
  { id: 'session', label: '会话记录', color: '#3370ff',
    summary: '路径：.dsh/storages/session_projcache/sessions/\n每场会话一份 JSON，版本 7，记录 identity 与 rows。',
    files: [
      { id: 's1', label: 'session-050ab2e7', path: '.dsh/storages/session_projcache/sessions/session-050ab2e7-….json', size: '5 931 B · 节选',
        text: ['{', '  "version": 7,', '  "record": {', '    "identity": {', '      "formatVersion": 4,', '      "isSeeded": false,', '    },', '    "rows": {', '      "sandboxMode": { "ver": 1, "val": "workspace-write" },', '      …'].join('\n') },
      { id: 's2', label: 'session-99109c78', path: '.dsh/storages/session_projcache/sessions/session-99109c78-….json', size: '37 576 B · 节选',
        text: ['{', '  "version": 7,', '  "record": {', '    "identity": {', '      "formatVersion": 4,', '      "isSeeded": false,', '    },', '    "rows": {', '      "sandboxMode": { "ver": 1, "val": "danger-full-access" },', '      …'].join('\n') },
    ] },
  { id: 'summary', label: '执行总结', color: '#34b37e',
    summary: '路径：.workbuddy/memory/\n长期备注 MEMORY.md 按主题积累；YYYY-MM-DD.md 是每日工作日志，只追加不覆盖。',
    files: [
      { id: 'm1', label: 'MEMORY.md · 项目长期备注', path: '.workbuddy/memory/MEMORY.md', size: '6 363 B · 节选',
        text: ['# deepseek-harness 项目长期备注', '', '## 仓库语言：双语', '', '文档、README、locale、注释恢复按仓库既有双语规范产出。', '', '## 场景概念辨析', '', '场景 = 一类会反复回来的活，不是工作台、不是文件夹、不是标签页。DSH 代码里场景 = domain，落盘 data/memory/<域>/。'].join('\n') },
      { id: 'm2', label: '2026-12-16 · 工作日志', path: '.workbuddy/memory/2026-12-16.md', size: '25 191 B · 节选',
        text: ['# 2026-12-16 工作日志', '', '## 本地运行环境启动（Web）', '', '流程：pnpm install → pnpm run build → pnpm dsh web。', '', '## 场景记忆骨架移植实现', '新建 packages/memory/ 组：scene-memory、command-memory、context-memory。单测 39/39。'].join('\n') },
      { id: 'm3', label: '2026-12-17 · 工作日志', path: '.workbuddy/memory/2026-12-17.md', size: '14 688 B · 节选',
        text: ['# 2026-12-17 工作日志', '', '## 场景记忆：拓扑总纲对照与剩余待实现清单', '', '按全景图还差七块，另加一块 C10 广播派单。', '', '## 场景总览 HTML 原型', '新建 design/scene-toolbar.html：顶部场景工具栏 + 面板网格。'].join('\n') },
    ] },
  { id: 'handoff', label: '任务交接', color: '#e8912d',
    summary: '路径：data/memory/<域>/handoff.json + 交接.md\n记录 lastHandover、projects、changes、next、blockers。',
    files: [
      { id: 'h1', label: '行情盯盘 · handoff.json', path: 'data/memory/行情盯盘/handoff.json', size: '92 B',
        text: '{\n  "lastHandover": "",\n  "projects": [],\n  "changes": [],\n  "next": [],\n  "blockers": []\n}' },
      { id: 'h2', label: '行情盯盘 · 交接.md', path: 'data/memory/行情盯盘/交接.md', size: '26 B', text: '# 交接\n\n上次交接：' },
    ] },
  { id: 'domain', label: '场景域记忆', color: '#34b37e',
    summary: '路径：.dsh/data/memory/<域>/\n域 = 一类反复回来的活；一个域内可装多个项目。当前真实域：行情盯盘。',
    files: [
      { id: 'g1', label: 'identity.json · 职责卡', path: 'data/memory/行情盯盘/identity.json', size: '278 B',
        text: '{\n  "title": "行情盯盘职责卡",\n  "duties": ["盯盘上证与深证收盘", "异常波动时推送提醒", "每早归档昨日行情"],\n  "sessionId": "demo-session-hq"\n}' },
      { id: 'g2', label: 'index.md · 文件索引', path: 'data/memory/行情盯盘/index.md', size: '15 B', text: '# 文件索引' },
      { id: 'g3', label: 'decisions.md · 决策', path: 'data/memory/行情盯盘/decisions.md', size: '0 B', text: '（空文件，尚未写入决策）' },
    ] },
  { id: 'shared', label: '共享层', color: '#ff8a65',
    summary: '路径：data/memory/_shared/\n跨场景的通知与会话绑定表都落在这里；一个域不写另一个域的记忆。',
    files: [
      { id: 'c1', label: 'session-bindings.json', path: 'data/memory/_shared/session-bindings.json', size: '694 B · 节选',
        text: ['{', '  "bindings": {', '    "demo-session-hq": {', '      "domain": "行情盯盘",', '      "boundAt": "2026-12-16T14:08:37.992Z",', '      "fingerprint": "0a3966b8f444"', '    }', '  }', '}'].join('\n') },
      { id: 'c2', label: '跨场景通知.md', path: 'data/memory/_shared/跨场景通知.md', size: '134 B · 历史行已过滤',
        text: '# 跨场景通知\n\n- 2026-12-16T14:08:23.455Z（来自 行情盯盘）：派单演示，等回执。' },
    ] },
  { id: 'audit', label: '写入审计', color: '#e8912d',
    summary: '路径：data/memory/_audit/写入日志.jsonl\n每行一条，记 ts、action、domain、fingerprint / sessionId。',
    files: [
      { id: 'a1', label: '写入日志.jsonl', path: 'data/memory/_audit/写入日志.jsonl', size: '9 条 · 展示 6 条',
        text: ['{"ts":"2026-12-16T14:08:23.452Z","action":"stamp","domain":"行情盯盘"}', '{"ts":"2026-12-16T14:08:23.456Z","action":"notice","domain":"行情盯盘"}', '{"ts":"2026-12-16T14:08:37.994Z","action":"stamp","domain":"行情盯盘"}', '{"ts":"2026-12-16T14:08:37.997Z","action":"bind","domain":"行情盯盘"}', '{"ts":"2026-12-17T02:35:32.439Z","action":"bind","domain":"command"}', '{"ts":"2026-12-17T02:35:32.453Z","action":"stamp","domain":"command"}'].join('\n') },
    ] },
]

/** A positioned node in the memory graph. */
export interface MemoryNode {
  readonly key: string
  readonly x: number
  readonly y: number
  readonly r: number
  readonly color: string
  readonly label: string
  readonly path: string
  readonly size: string
  readonly text: string
  readonly group: string
  readonly glyph: 'core' | 'group' | 'file'
}

/** Lay out the seven sources around a root for the SVG graph. */
export function memoryNodes(): readonly MemoryNode[] {
  const cx = 450, cy = 300, radius = 190
  const nodes: MemoryNode[] = [{
    key: 'root', x: cx, y: cy, r: 18, color: MEMORY_ROOT.color,
    label: MEMORY_ROOT.label, path: MEMORY_ROOT.path, size: MEMORY_ROOT.size,
    text: MEMORY_ROOT.text, group: 'all', glyph: 'core',
  }]
  MEMORY_GROUPS.forEach((group, index) => {
    const angle = (index / MEMORY_GROUPS.length) * Math.PI * 2 - Math.PI / 2
    const bx = cx + Math.cos(angle) * radius
    const by = cy + Math.sin(angle) * radius
    nodes.push({ key: group.id, x: bx, y: by, r: 10, color: group.color,
      label: group.label, path: group.summary.split('\n')[0] ?? '',
      size: `${group.files.length} 份`, text: group.summary, group: group.id, glyph: 'group' })
    group.files.forEach((file, fileIndex) => {
      const fileAngle = (fileIndex / group.files.length) * Math.PI * 2 + angle
      nodes.push({ key: file.id, x: bx + Math.cos(fileAngle) * 78, y: by + Math.sin(fileAngle) * 68,
        r: 5, color: group.color, label: file.label, path: file.path, size: file.size,
        text: file.text, group: group.id, glyph: 'file' })
    })
  })
  return nodes
}
