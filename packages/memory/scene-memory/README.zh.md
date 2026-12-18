---
description: "按域划分的场景记忆存储，含交接投影、只追加的决策、只增归档，以及供注入层同步读取的摘要，供组合持久记忆的用户与维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-scene-memory

[English](README.md) | 中文

## Summary

`dsh-scene-memory` 提供 `ctx.sceneMemory`，一个在 harness 数据目录下按域保存记忆的存储。每个域含一份结构化 JSON 的 §〇 交接、只追加的决策日志、工具生成的身份卡、文件索引和归档。写入前先把当前交接复制进归档，再写新版，任何路径都不删除快照或决策行。有界摘要投影同步维护，供注入层读取。`_shared/` 共享层另有三块板（待办、总索引、体检结果）、派单体系（跨会话派单，带回执/收尾状态机与两张单的台账）、只认机主的待确认清单、消息九环自检，以及把没人认领的活扫成有主/无主两张单的分诊出口。当工作会跨会话返回、需要人能直接查看和维护的持久交接时，使用这个服务。

## Table of Contents

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与待办工作](#known-limitations-and-deferred-work)
- [开发注记](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

把服务挂在能写 harness home 的宿主上，再由人工命令或其他插件驱动。

### 域布局

每个域位于 `$DSH_HOME/data/memory/<domain>/`，含 `handoff.json`、渲染出的 `交接.md`、`decisions.md`、`identity.json`、`index.md`、`projects/` 目录和 `archive/` 目录。域 id 是由 Unicode 字母、数字、`_`、`-` 组成的一段安全路径名，分隔符和 `.` 会被拒绝。

### 交接与归档

`writeHandoff` 在写新版前把当前交接复制到 `archive/handoff-<时间戳>.json`，当前内容还是 `initialize` 建的空模板时除外。快照名在冲突时带递增序号，写操作不会覆盖更早的快照。`appendDecision` 向 `decisions.md` 追加带时间戳的段落，不改动已有行。两条路径都保持单一结构真相源：JSON 交接权威，`交接.md` 由它渲染。

### 绑定与摘要

`useDomain` 为 harness 进程绑定一个域，并把标记持久化到 `$DSH_HOME/state/scene-memory/`。`refreshSummary` 从磁盘重算有界的 §〇 投影，`currentSummary` 同步读取它供注入层使用。对已绑定域的交接写入会立即刷新投影。

### 场景主权与共享层

绑定域之后，写路径只接受该域，写别的域报 `DOMAIN_FOREIGN`；读不受限。要提醒别的域，走共享通知板（`$DSH_HOME/data/memory/_shared/跨场景通知.md`，最新在上），不直接改对方的记忆。通知板红线 16 KiB：一次写入会使它超线时，最旧的条目原样移入 `$DSH_HOME/data/memory/_shared/archive/notice-<时间戳>.md`，活动板保留指针；体量有界，历史不删。每次写入会向审计日志 `$DSH_HOME/data/memory/_audit/写入日志.jsonl` 追加一行；审计失败不阻塞写入本身。按设计不建标准目录的域登记在 `_shared/例外.json`，check 按其声明的 roots 检查。`/memory map` 从各域身份卡聚合渲染身份索引，它是视图，不是第二份登记。

### 共享板

`$DSH_HOME/data/memory/_shared/` 下在通知板之外还有三块板，每块都是一份权威 JSON 加一份渲染出的 Markdown 视图。待办板（`待办.json` / `待办.md`）一件事一行，只增不删，完成与挂起只标记不删行。总索引（`总索引.json` / `总索引.md`）是按路径 upsert 的文档台账，四种状态（活 / 常备 / 留档 / 待清）。体检板（`体检.json` / `体检报告.md`）只留最新一份，任何域做完结构检查后覆盖写入。

### 派单

`dispatchOrder` 把一个任务单从一个已绑定域投递给另一个域：正文必须带四件套（现象 / 照哪做 / 怎么验 / 回一句），不超过 200 字、10 行，纯确认语会被拒。台账（`_shared/dispatch/台账.json`）是唯一真相源，每个域的收件箱（`_shared/dispatch/收件箱-<域>.md`）是按它渲染的视图。状态机走 `dispatched → acknowledged → closed`：只有受单方回执，只有发起方收尾，一条线最多 3 条消息。派单超过 24 小时没回执的，在 `ledgerFor` 的两张单里按「未回执」口径列出。

### 待确认清单

`_shared/待确认.json` / `待确认清单.md` 强制「规则只认机主」。一条提议带三件：规矩内容、为什么、依据来源（八选一种：`owner` / `owner-approved` / `tool` / `check` / `subagent` / `peer` / `generated` / `inference`）。存储层绝不自行升格——除机主两种来源外全部落在 `pending`，只有显式调用 `confirmRule` / `rejectRule` 才能转成 `ruled` 或 `rejected`。驳回留档不删，每次拍板追加审计行。一条规矩如果说不清「是谁什么时候批准的」，它就是无效的。

### 九环自检

`ringsReport` 按九环审计消息链：产生 / 存储 / 推送 / 预读 / 消费 / 回执 / 归档 / 对账 / 进化。其中六环（推送到对账）由派单台账实测并给出具体证据，另外三环要人工声明，写了才算 `claimed`。报告指出断在第几环，并从台账里捞出三类事故线索：只清不读、转述当真、送达≠知晓。自检只报告，不改写台账。

### 分诊出口

`triage` 扫四个源头——待办板未完成行、派单台账未办结线、体检 problem、缺职责或未绑会话的身份卡——出两张单。`owned` 是已知该谁做但对方还没动的，`orphan` 是挂着没人认领的。每件活都带一句建议（派单给对口域 / 自己做并落台账 / 判不出对口就问机主）和给出这条建议的依据。分诊本身不解决任何事，唯一职责是让挂着的活不许被当没看见。`/memory triage [--save]` 打印或落盘这两张单。

### 结构检查

`check` 把发现分成 `problem` 与 `warn` 两级。problem：缺文件或缺目录、§〇 超 4 KB、身份指纹与字段不一致、定位卡被改动（`CARD_STALE`）、职责不足三条。warn：§〇 还是空骨架、`decisions.md` 超 25 KB、单份项目记忆超 8 KB、项目表为空但项目记忆存在、身份卡未绑会话 id。只有 problem 会让检查不通过。

### 组合

```yaml
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
```

命令包与上下文包消费这个服务，分别注册到 `ctx.commands` 和 `ctx.systemPrompt`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

存储拥有一个数据集，提供 CRUD、快照和检查操作。结构校验放在纯函数里，存储负责全部文件系统 I/O。

### 设计

- **结构阈值，不是性能承诺。** §〇 预算 4096 字节，主交接 25 KiB，单份项目记忆 8 KiB，单次写回 10 行 / 2 KiB。这些是从源骨架继承的形状约束。
- **单一真相源。** 结构化交接权威，`交接.md` 是渲染产物。没有格式迁移会替换或删除旧内容。
- **只增历史。** 归档快照用独占复制和防冲突命名，决策只追加。没有任何代码路径删除用户记录。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 服务注册与公开导出 |
| [`src/store.ts`](src/store.ts) | 文件系统存储、身份指纹、结构检查、摘要投影、共享板、派单台账、待确认清单与九环自检 |
| [`src/board.ts`](src/board.ts) | 纯函数板解析、渲染、派单校验、规矩来源闸与九环派生 |
| [`src/board-types.ts`](src/board-types.ts) | 板与派单文档的形状定义 |
| [`src/handoff.ts`](src/handoff.ts) | 纯校验、渲染与摘要函数 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [命令包](../command-memory/README.zh.md) — 作用于本存储的 `/memory` 命令族。
- [上下文包](../context-memory/README.zh.md) — 读取摘要投影的注入 section。
- [Home 路径](../../util/home-paths/README.zh.md) — harness 数据根目录如何解析。

-----

<a id="model-experience"></a>
## 模型体验

### 有界 §〇 摘要

#### 模型看到什么

服务本身不构造模型请求。组合 `dsh-context-memory` 后，模型看到一条简短的系统提示 section，写明绑定的域，只列出当前的下一步与卡点，限制在 512 字节内；超出预算会附截断提示。完整交接与决策留在磁盘上，只通过人工命令或其他消费者读取。

#### Token 影响

存储本身不贡献 token。组合的注入 section 增加一段固定、有界的前缀，长度取决于当前下一步与卡点，上限为摘要预算。通过本服务读写交接不增加模型 token。

#### KV Cache 影响

存储不贡献请求 token，也不改变缓存复用。组合的注入 section 在绑定域的下一步与卡点不变时保持稳定的 section 名和前缀；改变绑定域或其 §〇 会替换该 section 的文本。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


这些限制描述当前服务契约，不是任务清单。

- **每进程一个绑定域** — 一个 harness 进程绑定一个域；未建模同一会话内多个并发域。
- **无模型写入路径** — 本包不提供模型工具；决策写入由人工命令和其他消费者负责。
- **仅本地文件系统** — 记录保存在本机 harness home 下，本版本没有远程后端。

<a id="dev-note"></a>
### 开发注记

<details>
<summary>维护者工作背景 — 点击展开</summary>

无。

</details>
