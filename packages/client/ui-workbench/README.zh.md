---
description: "Web 工作台面板：把场景记忆域渲染成带实时绑定诊断条的卡片，并展示跨场景通知板，供组合 Web 客户端的维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-workbench

[English](README.md) | 中文

## Summary

`dsh-client-ui-workbench` 贡献一个 Web 客户端主面板，把每个场景记忆域渲染成一张卡片。绑定诊断条读取实时的 `memory/scenes` Host RPC：新鲜绑定显示绿色，§〇 过新鲜窗口显示琥珀色，未认领域显示红色。通知板展示 `memory/notices` 里的跨场景消息。命令台的 AI 面板是和一个独立助手会话的真实对话：输入框向该会话发 prompt，并渲染它的用户与助手消息。工作台本身不写记忆数据，只投影 Host 已有状态并驱动会话服务。在挂载了 `dsh-memory-remote` 的 Web profile 里使用它。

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

把客户端插件组合进同样挂载了 Host 服务的 Web profile。面板出现在侧栏，打开后作为主面板显示。

### 渲染内容

| 区域 | 数据源 |
|---|---|
| 场景卡片 | `memory/scenes()`——每个记忆域一张卡 |
| 绑定诊断条 | `SceneView.state`——ok / warn / err |
| 通知板 | `memory/notices()`——跨场景通知板 |
| 命令台 AI 对话 | 独立助手会话的事件流，经 `ctx.sessions`（`create` / `retain` / `prompt`）；命令台会话以 `ptc` Agent preset 创建；共用输入框支持粘贴或选择 PNG / JPEG / WebP / GIF 图片并作为图片块发送 |
| 记忆域场景 AI | 该场景绑定的会话，经 `ctx.sessions`；场景舞台复用命令台的输入框与模型选择 |
| 内置视图 AI | 规划台、记忆库同样使用 `SceneChatPanel`，各自持有独立会话 |

工作台的每个 AI 面板都为自身保留的会话渲染与主页面相同的 Conversation 内容（`conversation.content`），因此 Markdown、工具调用、推理与流式输出与主对话一致。

### 组合

```yaml
# Host side (base profile)
- id: memory-remote
  name: '@deepseek-ai/dsh-memory-remote'

# Browser side (Web profile)
- id: ui-workbench
  name: '@deepseek-ai/dsh-client-ui-workbench'
```

生成的 `./remote` contribution 由 `dsh-api-remotes` 挂载，插件不需要手写传输代码就能拿到 `ctx.remote.memory`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点开查看</summary>

插件注册两个 slot：`main` 放工作台页面，`sidebar.panellist` 放入口图标。快照存储保存最近一次 Host 响应，页面通过 slot 的 inject 面订阅。

### 设计

- **状态只来自 Host。** 诊断条颜色取自 `SceneView.state`，由场景记忆根据绑定表和新鲜窗口只算一次。
- **复用 Host 主题变量。** CSS 使用共享的 `--dsw-alias-*` 变量，工作台自动跟随应用的浅色与深色主题。
- **八语言文案。** 面板所有文字都在 locale 命名空间里，随内置语言一起发布。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/client/mount.ts`](src/client/mount.ts) | slot 注册、Host RPC 读取、快照存储 |
| [`src/client/WorkbenchPage.tsx`](src/client/WorkbenchPage.tsx) | 场景网格与绑定诊断条 |
| [`src/client/WorkbenchPanelIcon.tsx`](src/client/WorkbenchPanelIcon.tsx) | 侧栏入口图标 |
| [`src/client/locales.ts`](src/client/locales.ts) | 八语言字典 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [Host RPC 包](../../memory/memory-remote/README.zh.md) — 诊断条背后的服务。
- [场景记忆包](../../memory/scene-memory/README.zh.md) — 绑定表与新鲜度规则。

-----

<a id="model-experience"></a>
## 模型体验

### 工作台面板

#### 模型看到什么

本插件不添加工具，也不构造模型请求。它给人类在 Web 客户端里渲染记忆绑定状态。模型自己的场景记忆视图来自上下文注入段和 `memory_check` 工具，它们读取的是同一份 Host 状态。

#### Token 影响

本插件不给模型请求贡献 token。它的文字只是 UI 文案，从不进入对话。

#### KV Cache 影响

本插件不产生请求 token，也不改变缓存复用。它不读取对话内容。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


以下限制描述当前 UI 契约，不是任务清单。

- **仅 Web profile**——面板组合进挂载了 `dsh-api-remotes` 的 Web profile。
- **只读视图**——认领与换会话由模型工具和 slash 命令驱动；本面板不修改记忆。

<a id="dev-note"></a>
### 开发注记

<details>
<summary>维护者工作背景——点开查看</summary>

无。

</details>
