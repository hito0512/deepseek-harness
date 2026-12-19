# Agent Note: 场景记忆剩余待实现清单

Status: proposed

English | [中文](2026-12-17-scene-memory-remaining-worklist.zh.md)

## Problem

淋雨家工作台拓扑总纲（`E:\workspace\github\luanyujia-workbench\配图\拓扑-总纲-完整版.svg`，v1.1 对外脱敏版）画了六层与 C1~C10 连线。DSH 已按[移植评估笔记](2026-12-16-workbench-mechanism-porting-assessment.md)完成 #1~#22，并落了会话级绑定（[交接笔记](2026-12-16-scene-memory-session-binding-implementation.md)）。拿这张总纲图逐节点对照当前代码后，还有若干节点没有对应实现；这些项不在已完成的 25 项清单覆盖范围内，需要一个明确的待实现清单，避免散落在对话里丢失。

本清单只列未实现项。已实现项与明确不移植项（个人层 L3、运行时 L4、#23~#25）不在本文范围。

第九至十二项来自另一份外部参照：DeepSeek Harness 团队放出的研究原型 `dsh-superagent`（本机 `G:\dsh-superagent-prototype`，README 自述 research prototype、非官方产品）。四项只取制度层机制，不取它绑定 GitHub / 飞书的 Source 实现与运行时代码。

## Proposal

以下每项给出：图上出处、DSH 现状、要新增的东西、落点、验收。实现顺序按依赖排，前几项是后几项的地基。

### 第一组 · 共享层补齐（图 L1）

**1. areas 场景区域表**

- 图上位置：共享层「场景区域表」，C3 注入、C4 上行。
- 现状：`_shared/` 无 areas 文件；`SHARED` 常量无对应项。原仓库有真实数据 `_共享记忆/areas/` 下 4~15 份，每份写场景 id / 负责 / 记忆路径，另有 `索引.json`、`记忆地图.json` 建索引。
- 实现：`_shared/areas/<域>.md` 一份一域，内容含域 id、职责、记忆路径；`SHARED` 常量加 `areasDir`；store 加 `readArea(domain)` / `writeArea(domain, text)`；按域主权校验（只有本域能写自己的 area）。索引视图可选，参考原仓库 `索引.json` 的 memory 字段路由。
- 验收：建域后 areas 文件存在；跨域写 area 被 `DOMAIN_FOREIGN` 拒绝；注入段能读到本域 area。

**2. 宿主画像**

- 图上位置：共享层「宿主画像（唯一）」，C3 注入、C4 画像参考。
- 现状：`_shared/` 无画像文件。原仓库只有 `发消息.mjs:52` 把它列为发布排除项，无实体文件、无读写代码。
- 实现：`_shared/宿主画像.md` 一份，权威单写（参考原仓库口径：只有指定维护方能改，其余读或写参考件）；`SHARED` 常量加 `ownerProfile`；store 加 `readOwnerProfile()` / `writeOwnerProfile()`，写权限走「规则只认机主」同源的宿主闸，而非普通域主权。
- 验收：非宿主来源的写入被拒；画像内容进注入段；修改有审计。

### 第二组 · 场景内结构（图 L2）

**3. §一 §二 骨架与注入**

- 图上位置：场景节点「读：开场 §〇 + §一 + §二」；C3 明确写「场景开场读 §〇 + §一 + §二」。
- 现状：`initialize()` 只建 `handoff.json` / `交接.md` / `decisions.md` / `index.md`；`交接.md` 渲染为项目/变更/下一步/卡点/全貌，没有 §一（我管什么/不管什么）、§二（干活入口）命名。注入层 `context-memory` 只读 `summaryFor` 的 next/blockers + 指纹/新鲜度。
- 实现：`initialize()` 增加 `定位卡.md`（§一 管/不管、§二 干活入口、专属技能、归档/索引路径）；`context-memory` 的 `sectionText` 在 §〇 摘要之外拼入 §一 §二 的有界文本（保持 `INJECTION_MAX_BYTES` 硬上限）；check 把这两节列为结构项。
- 验收：新域骨架含 §一 §二；注入段包含两节内容且总长不超预算；缺节时 check 报 problem 或 warn。

**4. 专属技能字段**

- 图上位置：场景节点「专属技能（可执行细则与坑位）」。
- 现状：原仓库 `场景记忆.mjs:173,217` 把 `ident.skill` 写进画像模板；DSH 的 `Identity` 无 skill 字段。
- 实现：`Identity` 加 `skill?: string`（路径或技能名），随身份卡指纹一起盖章；画像视图渲染该字段。
- 验收：stamp 后画像含专属技能；手改身份卡触发 CARD_STALE。

### 第三组 · 归档与审计（图 L5 / C7 / C9）

**5. 归档恢复**

- 图上位置：归档「只进不改、可恢复」，C7 换会话前写 §〇 旧版进归档。
- 现状：DSH 的 `archive/` 只写不读，`store.ts` 无 restore 路径。原仓库 `场景记忆.mjs:248-268` 有完整安全收敛：正本 >200B 绝不被覆盖；正本缺失/空时从候选选最大的恢复；冲突副本进 `归档/冲突副本-*`；硬链接兼容旧前缀名。
- 实现：store 加 `restoreFromArchive(domain, snapshot?)`；复用上述收敛规则；恢复写审计；不删任何现有文件（只复制/回写正本）。
- 验收：正本存在时 restore 不改正文；正本空时选出最大候选恢复；冲突副本进归档；全程无删除路径。

**6. 审计覆盖面**

- 图上位置：C9「结构 / 记忆 / 索引 / 共享 / 技能 / 宪法 自检」。
- 现状：`check` 覆盖域内文件、§〇、身份卡、定位卡、例外、项目记忆大小；不覆盖共享层内容、技能、宪法/规则层。
- 实现：check 增加三类——共享层文件存在性与格式、技能目录/字段、规则层（待确认清单）结构；分级沿用 problem/warn；报告只覆盖写，不改数据。
- 验收：`--all` 报告能看到三类新段；每类带一个应当失败的反例；报告不写业务数据。

### 第四组 · 宪法机制（图 L0 / C1 / C2）

**7. 宪法版本与留档**

- 图上位置：L0「版本化；改一次 +1，旧版留档，只有宿主能改」，C1 宿主→宪法。
- 现状：原仓库正文是 `05-协作与规矩/一-全局铁律.md` 等四份规短文；版本 +1 与旧版留档靠 `宪法.mjs --check`（`机制清单.md:128`），但该脚本未随脱敏仓库发布。DSH 侧已有规则层 `待确认.json`（`RuleSource`/`RuleState` + `confirmRule`/`rejectRule`，只有宿主能升格），无版本号、无改动前归档。
- 实现：规则文档加 `version` 与 `updatedAt`；每次规则变动前把旧文档复制进 `_shared/archive/`（对应域归档目录的共用机制）；升格仍只走 `confirmRule`/`rejectRule`，不加新的写路径。宪法正文沿用现有 `MEMORY_POLICY` + 待确认清单，不整篇搬原仓库 md，避免两个真相源。
- 验收：一次 confirm 后 version +1；旧版归档可读；非宿主来源不能升格；`MEMORY_POLICY` 与规则层仍单一来源。

### 第五组 · 跨场景广播（C10 扩展）

**8. 广播派单与汇总回执**

- 图上位置：C10 场景↔场景「通知 / 派单 / 回执」。
- 现状：`/memory notify` 只把文本追加到 `_shared/跨场景通知.md`，无收件人、无投递、无回执（`scene-memory/src/store.ts:909` postNotice、`command-memory/src/index.ts:93` notify 分支）。`dispatchOrder(from, to, text)` 的 `to` 是单个域，校验不存在即拒绝（`:1084-1115`）。「通知所有场景并让他们回复」在现有代码里做不到。
- 实现：新增广播入口——`dispatchBroadcast(from, text, targets?)`，`targets` 省略时取 `domains()` 全部，内部对每个目标各写一条派单行、共享一个 `broadcastId`；`ledgerFor` 增一张广播回执汇总视图（谁回、谁没回）；`memory_board` 与 `/memory dispatch` 各加一个广播动作。保留现有点对点派单行为与数据不变。
- 验收：一次广播对 N 个域生成 N 条派单行；各域收件箱可见自己的那条；汇总视图按 broadcastId 聚回执；重复广播由 hash 去重；既有单发派单用例全绿。

### 第六组 · superagent 原型对照补充

前八项来自淋雨家工作台总纲图。本组四项来自 dsh-superagent 研究原型的机制文档（002 授权、003 执行、001 领域模型、005 面板），只取制度层机制。原型里绑定 GitHub / 飞书与 agent-loop 的部分（Source 实现、bot 名单、CI、worker 并发闸、退避投递、全局暂停、PR 合并规则）不在移植范围。每项给出：原型出处、DSH 现状、要新增的东西、落点、验收。

**9. 授权强度分级与 observe 观察模式**

- 原型出处：002 Authorization 的 Strength（explicit / inferred / not admitted 三档）与 Accept mode（off / observe / auto 三态）。observe 下推断类候选只记录"would accept"，不实际接单。
- 现状：`待确认.json` 沿用 #22 的规则只认机主，判定是二元的——机主来源放行、非机主来源强制 pending。没有 explicit / inferred 的中间档，也没有"先记录、审阅后再自动"的过渡。
- 实现：`RuleSource` / 待确认条目加 `strength` 与 `acceptMode` 字段；`confirmRule` 升格时可选模式；observe 模式的命中进结果板记录、不升格为授权；auto 模式才自动升格。拒绝与升格仍只走 `confirmRule` / `rejectRule`，不新增写路径。
- 落点：`scene-memory` 的 `board.ts` + 待确认清单；`memory_board` 与 `/memory rules` 视图。
- 验收：三档强度可查询；observe 命中只产生记录、不产生授权；auto 命中才升格；非机主来源在任一模式下都不能自行升格；既有 #22 用例语义不变。

**10. 规则变更投递在途工单与恢复前复验**

- 原型出处：002 Authorization 的 Policy version（规则变动向受影响的 live Ticket 投递一条策略变更 Input，说明哪条规则变了、不立即撤销授权）与 Revalidation before resume（恢复前按当前规则复验，失败则保持 ended、消息回评估）。
- 现状：第 7 项只做版本号与留档；第 5 项归档恢复只验 §〇 新鲜度；换会话钩子只同步 sessionId。规则改动之后，在途派单既收不到变更通知，恢复时也不复验授权。
- 实现：规则升格 / 变动时，向引用该规则的 live 派单写一条策略变更 Input（域名、变动规则、对在途工作的影响）；归档恢复与换会话恢复前加复验闸——授权依据的规则已失效则保持 ended，等待消息退回分诊。不立即撤销既有派单，不删任何记录。
- 落点：`scene-memory` 规则层与派单层的交界；复用 `archive/` + atomicWrite，不新建包。
- 验收：一次规则变动后受影响派单收到且只收到一条 Input；复验失败时派单不被恢复、消息进分诊；非宿主来源无法触发规则变动；既有派单与恢复用例语义不变。

**11. 工单按"在等谁"分 stage**

- 原型出处：003 Execution 的 Ticket stages（person / delivery、person / answer、person / review、blocked / failed、queued、idle、working，按"在等谁、需要什么"命名且互斥全覆盖）与 005 Panel 的定义原则。
- 现状：#20 分诊只出有主 / 无主两张单；#11 待办板一件事一行。没有统一的等待对象维度，看板无法直接回答"现在卡在谁那里"。
- 实现：`待办.json` 与 `分诊.json` 的条目加 `stage` 字段，取值集合对齐七类（健康态不占面板空间）；渲染按 stage 分组，标签写明等待对象与所需动作，不暴露内部状态码；定义互斥且全覆盖，检查报告列越界值。
- 落点：`scene-memory` 的 `board.ts` 视图 + `/memory todo`、`/memory triage`。
- 验收：每条活恰有一个 stage；七类标签互斥且覆盖全部条目；面板只显示需要人的 stage；越界或缺失 stage 由 check 报 warn；既有待办 / 分诊数据兼容。

**12. 订阅扇出：来源线程后续消息自动到工单**

- 原型出处：001 Domain model 的 Subscription（匹配 Trigger 扇出到所有在订阅的 Ticket，不查发送人；人停掉的工单不收；context 订阅只加上下文不授权）与 002 的两条 Trigger 路径（Eval 启动新工单 / 订阅延续既有工单）。
- 现状：通知板只落盘、无投递无回执；派单按域投递、按收件箱读取。同一线程后续消息要回到原工单，只能靠人再次点名触发新 Eval。
- 实现：派单时记录来源线程键；同一线程的新消息扇出到订阅该线程的所有在途工单收件箱，不查发送人；被机主停止的工单不接收；新增 context-only 订阅标记，此类消息只作上下文、不授权也不恢复已结束工单；Correlation 只加上下文、不参与路由。
- 落点：`scene-memory` 派单体系 + `收件箱-<域>.md`；`memory_board` 增订阅视图。
- 验收：同线程后续消息到达所有在途订阅工单；停止的工单收不到；context 订阅不产生授权；既有单发与广播派单用例语义不变。

## 实施顺序

1. 1 → 2 → 3 → 4（共享层与场景骨架是地基，注入依赖 1/2/3）
2. 7（规则层独立，可与前四组并行）
3. 5 → 6（归档与审计依赖前面的文件布局稳定）
4. 8（广播派单，复用已稳定的共享层与派单体系）
5. 9 → 10（授权分级与规则变更投递依赖 7 的规则层；10 的复验闸依赖 5 的归档恢复）
6. 11 → 12（stage 依赖 8 与 #20 分诊的稳定；订阅扇出依赖 8 的派单体系，放最后）

## Alternatives considered

**整篇搬原仓库的规矩 md 进 DSH**：否。原仓库 `05-协作与规矩/` 是脱敏后的规短文，与 DSH 现有 `MEMORY_POLICY` + 待确认清单内容重叠；搬进来形成两个真相源，且原文里大量本机工具名（通知场景.mjs、清理请求.mjs）在 DSH 无对应物。

**把宪法做成独立包**：否。规则层已在 `scene-memory` 的 `board.ts` + 待确认清单里，加版本号和归档属于扩展现有结构，不新建包。

**广播用通知板实现**：否。通知板是只落盘、无投递无回执，满足不了「让他们收到回复」；广播必须走派单体系才有回执闭环。

**按原仓库 `宪法.mjs` 照搬**：否。该脚本未随脱敏仓库发布，仓库里只有文档提到它；DSH 用现成的归档 + atomicWrite 补版本留档即可。

## Acceptance criteria

- 第 1–8 项各自的验收条目通过行为测试（参考 `packages/memory/scene-memory/tests/store.spec.ts` 写法）。
- 第 9–12 项各自的验收条目通过行为测试；第 9、10 项覆盖 observe 不升格 / 复验失败不恢复两个负向路径；第 11、12 项覆盖 stage 越界值 / context 订阅不授权两个负向路径。
- `npx vitest run packages/memory` 全绿；`pnpm run verify-agent-note-format` 通过。
- 契约不变：域布局、审计、check 两级分级、只增历史兼容。
- 不新增删除用户数据的代码路径；归档恢复只复制或回写正本，不删任何文件。
- 现有派单、绑定、注入用例不改语义；广播为新增能力。

## Risks

- **双语 gate**：本篇沿用同批 12-16 两篇笔记的单中文写法；`verify-translation-pairing` 会拦（同评估笔记 Risks），处理方式待机主定。
- **注入预算**：§一 §二 加入注入段会挤占现有 512 字节上限，超限时按有界截断，可能牺牲两节尾部内容。
- **宿主身份来源**：宿主画像的单写权限依赖「谁能证明是宿主」，当前规则层用 source 字段声明，运行时无身份签名；与真实宿主鉴别是两件事。
- **广播规模**：域数量增长时，一次广播生成的派单行线性增长；汇总视图按 broadcastId 索引，避免全表扫描。
- **第 12 项粒度差**：原型的订阅建立在消息级 Thread 上，DSH 的绑定建立在会话级域上。第 12 项落地前需确定"来源线程键"在 DSH 里的对应物——是会话 id、派单 id 还是文件线程；粒度选错会使扇出过宽或过窄。此项排在最后，待 8 与 #20 稳定后再定。
- **第 9 项模式边界**：observe 只记录不升格的口径依赖结果板对"would accept"的独立存储；若与既有授权记录混写，审阅者无法区分已授权与仅命中。
- **本地环境性失败**（与实现无关，换机器后按实际环境重新判断）：Windows `core.symlinks=false` 使 `verify-cordis-config` 误报 profile 符号链接；`verify-node-next-types`、`verify-client-package-consumer-types` 在本机 tsc 静默失败（干净 master 同样挂）；以 CI Linux 为准。
