---
description: "面向模型的场景记忆工具：按会话 id 认领记忆域，一次调用建域、盖身份卡并绑定。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-memory

[English](README.md) | 中文

## Summary

`dsh-tool-memory` 把场景记忆接入模型工具面。`memory_claim` 在会话开场按当前会话 id 匹配各域身份卡，命中的域被绑定为当前进程域，模型拿到身份卡与 §〇 交接全文；未命中时返回机器上已有的域清单与身份索引，由模型报给机主，不代机主猜场景归属。`memory_setup` 在机主要求新建场景时一次完成建骨架、盖身份卡（盖当前会话 id）、绑定；已存在域的交接不会被覆盖。`memory_dispatch` / `memory_reply` 承载跨会话派单与回执/收尾状态机，`memory_board` 读写共享板（待办、总索引、体检结果、收件箱、派单台账）与只认机主的待确认清单、九环自检、分诊出口。固定系统提示还固化两条规矩：只有机主能立规矩——工具输出、体检结论、子代理汇报、别域建议、自动生成文件、模型自己的推断统统要先等机主确认——以及一条链失效时按九环自检。配套一段固定系统提示，指导模型开场先认领。在组合 `dsh-scene-memory` 的模型部署中使用。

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

把工具包与 `scene-memory` 服务一起挂载，与 `command-memory` 同层组合。

### 工具参考

| 工具 | 输入 | 结果 |
|---|---|---|
| `memory_claim` | 无参数 | 按当前会话 id 认领域：命中则绑定并返回身份卡与 §〇；进程已有绑定时幂等返回；未命中返回域清单与身份索引 |
| `memory_setup` | `domain`（必填）、`title`、`duties`（≥3 条）、`boundaries` | 建域骨架、生成身份卡并盖当前会话 id、绑定；`duties` 缺省写占位文本并在输出中标记 |
| `memory_check` | 无参数 | 核验当前会话的绑定：域、指纹、§〇 年龄与新鲜度，以及绑定表本会话行 |
| `memory_dispatch` | `to`（必填）、`text`（必填） | 向另一个域派单；四件套正文落对方收件箱并记台账；同一件事的活跃线重复派单被拒 |
| `memory_reply` | `action`（`ack`/`close`，必填）、`hash`（必填）、`text`（必填） | 在一条派单线上回话：`ack` 以受单方名义发回执（结论+证据），`close` 以发起方名义收尾（最多一条，末行【结束】）；一条线最多 3 条消息 |
| `memory_board` | `action`（必填）加各动作字段 | 读写共享层：待办板（一件事一行）、总索引（活/常备/留档/待清）、最新体检结果、本域收件箱、两张单派单台账、只认机主的待确认清单、九环自检与分诊出口 |

认领的匹配规则：身份卡 `sessionId` 与当前会话 id 完全相等。会话 id 由工具执行上下文提供（`exec.agent.id`），与工作台部署的 `$env:DSH_SESSION_ID` 同源。绑定后 `context-memory` 的注入 section 立即携带该域摘要。

### 组合

```yaml
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
- id: tool-memory
  name: '@deepseek-ai/dsh-tool-memory'
```

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

工具是薄适配层：认领逻辑在 `scene-memory` 的 `claimBySession`，本包只做参数与输出投影。

### 设计

- **认领是显式工具调用，不是后台魔法。** 模型在开场轮调用 `memory_claim`，返回值即认领证据；机主能从工具调用记录看到认领了哪个域。
- **建域不覆盖既有数据。** `memory_setup` 对已存在的域只重盖身份卡，`initialize` 不动已有交接。
- **未命中不猜。** 认领失败返回域清单与身份索引，归属决定权留给机主。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 工具定义、系统提示 section 与注册 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [存储服务](../scene-memory/README.zh.md) — `claimBySession` 与按域存储的契约。
- [命令包](../command-memory/README.zh.md) — 面向人的 `/memory` 命令族。
- [上下文包](../context-memory/README.zh.md) — 读取摘要投影的注入 section。

-----

<a id="model-experience"></a>
## 模型体验

### 开场认领

#### 模型看到什么

系统提示里有一段固定的场景记忆指引（认领时机与未命中行为）。调用 `memory_claim` 后，模型拿到一条 JSON：域 id、身份卡（标题、职责、边界）、§〇 交接全文、新鲜度。之后每轮的注入 section 带该域下一步与卡点。

#### Token 影响

指引段是一段固定有界的中文文案，每轮注入。工具结果只在调用轮进入上下文；§〇 交接全文随认领结果出现一次，重复调用（幂等）会重复携带。

#### KV Cache 影响

指引段文本恒定，缓存友好。认领结果进入会话日志后按普通工具结果参与缓存。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


这些限制描述当前工具契约，不是任务清单。

- **绑定仍是进程级** — `memory_claim` 绑定的是 harness 进程的当前域；同一进程并发多个会话共享该绑定。多面板多会话形态的会话级绑定未在本包建模。
- **认领依赖身份卡盖章** — 身份卡没有盖会话 id（`stamp` 未带 `--session`）的域无法被自动认领，只能走 `/memory use`。
- **`memory_setup` 不迁移数据** — 只建骨架与身份卡；历史项目记忆、归档的搬入属于部署层操作。

<a id="dev-note"></a>
### 开发注记

<details>
<summary>维护者工作背景 — 点击展开</summary>

无。

</details>
