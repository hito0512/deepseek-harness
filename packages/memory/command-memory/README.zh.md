---
description: "面向人的 /memory 命令族：建域、绑定、生成身份、写交接、结构检查与域一览。"
kind: "package-reference"
---

# @deepseek-ai/dsh-command-memory

[English](README.md) | 中文

## Summary

`dsh-command-memory` 让人用 `/memory` 命令在交互界面里直接维护按域划分的场景记忆，不占用模型轮次。它建域骨架、为进程绑定一个域、重生成身份卡、追加交接变更并归档旧版、运行结构检查、列出各域缺什么。命令及其直接输出停留在 UI 命令平面，不进入模型请求。在带命令适配器、`ctx.sceneMemory` 可用的交互部署中使用。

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

把命令与命令适配器、`scene-memory` 服务一起挂载。

### 命令参考

| 输入 | 结果 |
|---|---|
| `/memory` | 显示用法 |
| `/memory init <domain>` | 建域骨架；已有交接不动 |
| `/memory use <domain>` | 为进程绑定一个域并刷新注入摘要；§〇 超过新鲜窗口时给出提示 |
| `/memory stamp <domain> [--session <id>] [--card <path>] [职责A/职责B/职责C]` | 重生成 `identity.json`，更新 sha256 指纹；带 `--card` 时同时盖定位卡内容指纹 |
| `/memory 交接 [--force] <文本>` | 向已绑定域的 §〇 追加一条变更，并归档前一版交接；§〇 过期时需要 `--force` |
| `/memory notify <文本>` | 向共享的跨场景通知板写入一条通知 |
| `/memory map` | 渲染跨域聚合的身份索引 |
| `/memory check [<domain>|--all]` | 对一个域或全部域运行结构检查；problem 级发现不通过，warn 级只报告 |
| `/memory rotate [--go] [--new-session <id>] [--force]` | 默认空跑换会话计划；`--go --new-session <id>` 才真正迁移域绑定、回写身份卡并跑自检 |
| `/memory list` | 列出各域及其缺失的必需文件 |
| `/memory todo add <文本>` | 在共享待办板登记一行待办 |
| `/memory todo done <id>` / `todo archive <id>` | 把待办标记完成或挂起归档；行保留不删 |
| `/memory todo list` | 列出未完成待办 |
| `/memory index set <path> <活|常备|留档|待清> [备注]` | 按路径 upsert 一条文档登记 |
| `/memory index list` | 列出总索引 |
| `/memory health` | 显示最近一次体检结果 |
| `/memory dispatch <域> <四件套正文>` | 向另一个域派单（≤200 字四件套）；落对方收件箱并记台账 |
| `/memory ack <hash> <回执>` | 以受单域名义发回执（只有受单绑定域能发） |
| `/memory close <hash> <知悉>` | 以发起域名义收尾销账；每条线最多一条收尾 |
| `/memory inbox [<域>]` | 渲染一个域的收件箱（派给我的、我发出的回执、我收到的知悉） |
| `/memory ledger` | 显示两张单台账：我发出没回的 / 在等我回的 |
| `/memory rules add <内容> --why <为什么> --source <来源>` | 把一条规矩提议记入待确认清单；只有机主来源立即生效 |
| `/memory rules confirm <id> [原话]` / `rules reject <id> [理由]` | 机主拍板：把待确认升为规矩，或带理由驳回 |
| `/memory rules list` | 分栏列出待确认 / 已立规矩 / 已驳回 |
| `/memory rings` | 跑消息九环自检，指出断在第几环 |
| `/memory triage [--save]` | 扫四源打印有主/无主两张单；`--save` 落盘到 `_shared/分诊单.md` |

### 输入语法

子命令不区分大小写。`init`、`use`、`stamp` 的第一个词是域 id；`stamp` 后面用斜杠分隔的列表作为职责，并接受 `--session <id>` / `--card <path>` 标志。`交接` 原样取剩余文本，可带前置 `--force`。`check` 可带一个域 id 或 `--all`，不带参数时检查所有域。`todo`、`index`、`dispatch`、`ack`、`close`、`inbox`、`rules`、`rings`、`triage` 在子命令后取一个动作或目标词；`dispatch`、`ack`、`close`、`rules add` 以调用会话绑定的域名义执行。`rules add` 的标志值取到下一个标志为止，因此可以带空格。无法识别的子命令和缺少必填参数会返回带用法行的直接错误。

### 组合

```yaml
- id: commands
  name: '@deepseek-ai/dsh-commands'
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
- id: command-memory
  name: '@deepseek-ai/dsh-command-memory'
```

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

命令是薄适配层：解析闭合的命令联合，调用持有持久化的存储。

### 设计

- **只认语法，不认自由文本。** 只识别列出的子命令，其他输入是直接错误。
- **存储错误变成稳定消息。** `SceneMemoryError` 的 code 被渲染成直接命令错误，意外失败仍让分派失败。
- **交接写入保持只增。** 存储在 `交接` 写入前归档前一版交接，命令路径不删除任何记录。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 命令语法、分派与注册 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [存储包](../scene-memory/README.zh.md) — 命令所修改的域。
- [命令服务](../../interaction/commands/README.zh.md) — 注册契约。

-----

<a id="model-experience"></a>
## 模型体验

### 人工记忆维护

#### 模型看到什么

斜杠输入、存储变更和直接的状态或错误输出都不进入模型请求；呈现文本不作为模型消息记录。`use` 或 `交接` 命令会刷新存储的摘要投影，单独组合的上下文包可在后续系统提示中呈现它。命令本身不增加 Session 事件。

#### Token 影响

执行任何 `/memory` 命令并收到直接输出不增加模型 token。组合了上下文包时，后续系统提示可能反映变化后的摘要，受该包有界 section 约束。

#### KV Cache 影响

命令发现、变更和直接输出不影响缓存。绑定域或 §〇 的变化会通过上下文包改变注入 section 的文本，可能使先前缓存前缀失效。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


这些限制描述命令不适用的场景，不是任务清单。

- **仅 Web 命令适配器** — 没有命令注册表的 headless、ACP、JSON-RPC 适配器不消费此命令。
- **仅文本输入** — 命令注册表没有表单；`stamp` 职责是行内斜杠分隔列表。
- **每进程一个绑定域** — `交接` 写入唯一的绑定域，没有按会话切换域。

<a id="dev-note"></a>
### 开发注记

<details>
<summary>维护者工作背景 — 点击展开</summary>

无。

</details>
