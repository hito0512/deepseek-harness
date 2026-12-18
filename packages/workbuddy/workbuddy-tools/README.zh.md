---
description: "基于 WorkBuddy 桌面桥的面向模型工具：提问、模型列表、状态与体检；回答落盘为 Markdown，结果只回有界预览，供维护者组装桌面桥。"
kind: "package-reference"
---

# @deepseek-ai/dsh-workbuddy-tools

[English](README.md) | 中文

## 摘要

`dsh-workbuddy-tools` 在 `ctx.tools` 上注册四个基于 WorkBuddy 桌面桥的工具：`workbuddy_ask` 注入命令并回读回答，`workbuddy_models` 列出可用模型，`workbuddy_status` 报告桥状态，`workbuddy_probe` 体检注入与回读链路。提问会把干净回答写入 `$DSH_HOME/data/workbuddy/产物/` 下带时间戳的 Markdown 文件，只返回路径和 600 字预览，长回答不进对话。提问描述会提示：带机密内容的命令在注入前就被拒掉。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与待办工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在桥之后挂载该功能插件，它注入 `workbuddy` 与 `tools`。

### 工具

| 工具 | 作用 |
|---|---|
| `workbuddy_ask` | 注入一条命令（可选模型）；回答落盘，结果带路径与预览 |
| `workbuddy_models` | 应用里当前可用的模型 id 与名称 |
| `workbuddy_status` | 桥忙/闲状态、上次回答的会话日志与模型、上次错误 |
| `workbuddy_probe` | 发一条最短命令；带用时的通过/失败结果与落盘报告 |

### 配置

无需配置。所有调参在桥服务里（Python 路径、硬超时、默认模型）。

### 组装方式

```yaml
- id: workbuddy
  name: '@deepseek-ai/dsh-workbuddy-core'
- id: workbuddy-tools
  name: '@deepseek-ai/dsh-workbuddy-tools'
```

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

每个工具都是一次 `defineTool` 注册。提问工具调用 `store.ask`，经 `resolveTextOut` 与 `stripFence` 写入回答，只返回有界元数据而非全文。

### 设计

- **结果有界。** 600 字预览加文件元数据，长回答不进模型上下文。
- **回答落盘为 Markdown。** 回答经桥的路径规则写成 Markdown；工具从不返回整篇回答。
- **机密闸在上游。** 桥在注入前拒掉带机密内容的命令；工具描述把这个行为告诉模型。

### 源码映射

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 四个工具注册 |
| [`src/constants.ts`](src/constants.ts) | 预览长度、超时余量 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [核心包](../workbuddy-core/README.zh.md) — 这些工具调用的桥服务。

-----

<a id="model-experience"></a>
## 模型体验

### WorkBuddy 桌面桥工具

#### 模型看到什么

模型看到四个工具：`workbuddy_ask`、`workbuddy_models`、`workbuddy_status` 与 `workbuddy_probe`。一次提问结果携带输出文件路径、字数、用时、模型名、来源会话日志和 600 字预览；完整回答留在磁盘的 Markdown 文件里。

#### Token 影响

四个工具描述加入工具清单。每次提问结果限定为预览加文件元数据，回答长度不会撑大对话。

#### KV 缓存影响

工具描述在注册时固定。提问结果追加新文本，不改写此前对话，缓存复用不变。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


这些限制描述当前工具契约，不是任务清单。

- **一次性文本命令** — `workbuddy_ask` 发送纯文本并读取最新回答，无法驱动应用内多轮状态。
- **依赖桌面客户端** — 每个工具都需要 WorkBuddy 桌面客户端运行；没有无头回退。
- **体检用于校准** — 显示器或界面变化后，运行 `workbuddy_probe` 确认链路仍可用。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景 — 点击展开</summary>

无。

</details>
