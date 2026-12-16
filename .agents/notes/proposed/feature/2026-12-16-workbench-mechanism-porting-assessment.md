# Agent Note: 淋雨家工作台机制移植评估

Status: proposed

## Problem

淋雨家工作台（`E:\workspace\github\luanyujia-workbench`）运行在 DSH 引擎之上，其机制沉淀在部署层的外壳脚本与规矩文档中。机主（涛哥）要求把可移植的机制移植进 DSH，移植前逐项评估。DSH 已移植部分：场景记忆三包（`packages/memory/`，提交 a49fb4bfcd、4fd0d70133）与 webai 组（提交 da99895697、82530960c1）。

## Proposal

逐项清单如下。状态含义：✅ 已移植　⬜ 未移植（建议移植）　❓ 讨论后定　⛔ 不移植。

### 总表

| # | 机制 | 工作台出处 | 状态 | DSH 落点 / 去向 |
|---|---|---|---|---|
| 1 | §〇 交接（≤4 KB、覆盖写、写前归档快照） | 记忆机制 §3 | ✅ | `scene-memory`：`handoff.json` + `archive/` |
| 2 | 项目记忆（一项目一份 ≤8 KB） | 记忆机制 §3 | ✅ | `scene-memory`：`projects/` |
| 3 | 身份卡（工具生成、手改即校验失败） | 记忆机制 §11 | ✅ | `scene-memory`：`identity.json` + sha256 指纹 |
| 4 | 定位卡改动检测（CARD_STALE） | 记忆机制 §11 | ✅ | `scene-memory`：`cardFingerprint` 盖章 |
| 5 | 场景主权（只写自己域，别域报错） | 协作机制 §2 | ✅ | `scene-memory`：`DOMAIN_FOREIGN` |
| 6 | 跨场景通知板（公告只落盘） | 记忆机制 §4 | ✅ | `scene-memory`：`_shared/跨场景通知.md` |
| 7 | 写盘审计日志 | 记忆机制 §11 | ✅ | `scene-memory`：`_audit/写入日志.jsonl` |
| 8 | 结构检查（problem/warn 两级） | 记忆机制 §6 | ✅ | `command-memory`：`/memory check` |
| 9 | 开场注入摘要（下一步/卡点，有界） | 记忆机制 §2 | ✅ | `context-memory`：注入 section |
| 10 | 身份索引聚合视图 | 场景体系 §3⑥ | ✅ | `command-memory`：`/memory map` |
| 11 | 待办板（全机唯一落点，一件事一行） | 记忆机制 §4 | ✅ | `scene-memory` `_shared/待办.json`+`待办.md`；`/memory todo` 与 `memory_board(todo_*)` |
| 12 | 总索引/文档台账（活/常备/留档/待清） | 记忆机制 §4 | ✅ | `scene-memory` `_shared/总索引.json`+`总索引.md`；`/memory index` 与 `memory_board(index_*)` |
| 13 | 体检结果板（只留最新一份） | 记忆机制 §4 | ✅ | `scene-memory` `_shared/体检.json`+`体检报告.md`；`/memory health` 与 `memory_board(health_*)` |
| 14 | 跨会话投递唤醒（派单必须真投递） | 协作机制 §4 | ✅ | `scene-memory` 派单体系：`dispatchOrder` 落 `_shared/dispatch/台账.json` + 按域渲染 `收件箱-<域>.md`；`memory_dispatch` / `/memory dispatch` |
| 15 | 派单状态机（含「未回执」状态） | 派单机制 §1 | ✅ | `dispatched → acknowledged → closed`；超 24 小时未回执按「未回执」口径列；越权/乱序/重复回执拒绝 |
| 16 | 派单台账与销账（我发出没回的 / 在等我回的） | 派单机制 §6 | ✅ | `ledgerFor` 两张单；`/memory ledger` 与 `memory_board(ledger)`；`close` 销账后本线结束 |
| 17 | 回执上限（≤3 条、≤200 字、【结束】、知悉不回） | 协作机制 §5 | ✅ | `board.ts`：`DISPATCH_MAX_MESSAGES=3`、`DISPATCH_TEXT_MAX_CHARS=200`、纯确认语拒绝、末行【结束】协议写入工具与命令说明 |
| 18 | 模型侧「认领身份」工具（查表→读卡→读 §〇 一次返回） | 场景体系 §5 | ✅ | 已拆出单独决策：[会话认领工具](../../implemented/feature/2026-12-16-scene-memory-session-claim-tools.md)（`tool-memory` 包，`memory_claim`/`memory_setup`/`memory_check`）；绑定已随 #19 改为会话级 |
| 19 | 换会话协议钩子（换前验 §〇 新鲜度、换后同步 sessionId） | 记忆机制 §7 | ✅ | 已实现：[会话级绑定与换会话交接](2026-12-16-scene-memory-session-binding-implementation.md)（绑定表以会话 id 为键、`rotate` 命令、写路径按绑定表判主权，提交 555bebdcb4） |
| 20 | 分诊出口（无主活扫成有主/无主两张单） | 协作机制 §6 | ✅ | `scene-memory` `_shared/分诊.json`+`分诊单.md`：扫四源（待办板 / 派单台账 / 体检 ⛔ / 身份卡），出有主/无主两张单，每件活带「派单/自己做/问机主」建议；`/memory triage` 与 `memory_board(triage)` |
| 21 | 消息九环自检（产生→…→进化） | 消息与交付 | ✅ | `scene-memory` `_shared/九环.json`+`九环自检.md`：6 环由派单台账实测、3 环人工声明，`ringsReport` 指出断环并捞三类事故线索；`/memory rings` 与 `memory_board(rings)` |
| 22 | 「规则只认机主」固化为注入文案 | 协作机制 §1 | ✅ | `scene-memory` `_shared/待确认.json`+`待确认清单.md`：八种依据来源，非机主来源强制停 pending、存储层不自行升格，只有 `confirmRule`/`rejectRule` 能拍板；`/memory rules` 与 `memory_board(rule_*)`；注入文案进 `MEMORY_POLICY` |
| 23 | 会话绑定三字段（pinTarget/sessionTitle/sessionId） | 会话绑定 | ⛔ | 壳内嵌网页专用；DSH 前端原生选会话 |
| 24 | GPU 优先与负载闸 | GPU 优先 | ⛔ | 本机负载判断，属部署层脚本 |
| 25 | 修改权分档 A–E 档表 | 协作机制 §2 | ⛔ | 规矩层；写权限内核已在 #5 落地 |

### 推进批次（状态）

| 批次 | 内容 | 状态 |
|---|---|---|
| 第一批 | #11 #12 #13（共享层三块板） | ✅ 已移植（`scene-memory/src/board.ts` + `store.ts` 板方法 + `board.spec.ts`） |
| 第二批 | #14 #15 #16 #17（派单投递 + 台账 + 回执协议） | ✅ 已移植（派单台账/收件箱视图 + 状态机 + 两张单 + 上限协议；`memory_dispatch`/`memory_reply`、`/memory dispatch|ack|close|inbox|ledger`） |
| 第三批 | #18 #19（认领工具 + 换会话钩子） | ✅ 已移植（`tool-memory` 包 + 会话级绑定表 + `rotate` 命令，提交 555bebdcb4、e273597c66） |
| 第四批 | #20 #21 #22（分诊出口 + 九环自检 + 规则只认机主） | ✅ 已移植（原为 ❓ 讨论项，机主 2026-12-16 决定机制化；落在 `scene-memory` 共享层，不新建包） |

至此清单里 25 项全部有明确归宿：#1–#22 已移植，#23–#25 明确不移植。

### #22 与 DSH approval 面的边界

两者管的是不同的东西，不重复：approval 面管**单次工具调用**要不要放行（运行时逐次授权），待确认清单管**规矩本身**从哪来（谁有权立法）。规则只认机主约束的是「AI 不能自己发明规矩」，approval 约束的是「这次操作能不能执行」。因此 #22 落在 `scene-memory` 的共享层，不挂 approval 钩子；两者将来若要联动，是「机主拍板规矩时顺带调整 approval 策略」，属另一件事。

## Alternatives considered

**整包搬运**（外壳与工具脚本整体进 `apps/`）：否。外壳是部署形态不是产品面；工作台文档自注「工具名、脚本名都是本机实现，照抄不会通」。

**只写部署层文档，不进代码**：否。check 门、审计、只增路径需要强制力，纯文档没有校验抓手。

**全部不移植，等 DSH 自生长**：否。清单里每条 ⬜ 都对应工作台的真实事故（派单执行率 8/36、记忆 40 KB 没人读、互写记忆污染）。

## Acceptance criteria

- 每批移植单独走 proposed → implemented 流转，每项带行为测试（参考三包现有 `tests/`）。
- scene-memory 对外契约不变：域布局、审计、check 分级、只增历史兼容。
- 不新增删除用户记录的代码路径。
- #14 投递不绕过 session 权限面（guard、pre-tool 输入改写）。

## Risks

- **绑定粒度冲突**：~~三包契约是「每进程一个绑定域」（`/memory use`）~~ 已解决——绑定表改以会话 id 为键（提交 555bebdcb4），写路径主权按绑定表判定，`rotate` 提供换会话钩子。
- **投递失败态**：送达 ≠ 接受；失败态不进台账就复刻 8/36 事故。
- **双语 gate 冲突**：本篇按机主 2026-12-16 中文规则单写中文；`verify-agent-note-format` 通过，`verify-translation-pairing` 拦（要求双语对）。处理方式由机主定：放宽 gate / proposed 类补英文对 / 调整 manifest。
