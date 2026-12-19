---
description: "Web 工作台面板：把场景记忆域渲染成带实时绑定诊断条的卡片，并展示跨场景通知板，供组合 Web 客户端的维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-workbench

[English](README.md) | 中文

## 概述

`dsh-client-ui-workbench` 提供 Web 客户端顶部场景条与空白首页场景舞台。每个场景记忆域——包括 `command`（总览）、`项目`、`memory`——都是 Host `memory.scenes()` 的域，没有写死的内置视图。场景条读取 `memory/scenes`，舞台按域分派：`command`（总览）、`项目`、`memory` 渲染各自的功能卡片，其它域渲染通用的职责/交接卡片——每个域都有自己的 AI 对话。在打开的会话里，场景条保持可见，所选域的数据卡片留在会话正文旁边。工作台自身不写记忆数据，适用于挂载 `dsh-memory-remote` 的 Web profile。

## 目录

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
| 场景条 | `memory/scenes()`——每个记忆域一个按钮（鲸鱼主页 + 全部域） |
| 交接并新开 | 场景舞台上，按钮位于 AI 面板标题栏（`AI · <标题>`）右侧；已打开会话时仍在场景条里。它先让旧会话的 agent 通过 `memory_handover` 写回本域 §〇，再新建会话、绑定到同一域，并把场景聊天切到新会话；交接失败或超时会中止且不新建会话 |
| `command` 舞台（总览） | 派单板、通知板、收件箱、仅机主可确认的待确认规则，取自 `memory/commandBoard()` + `memory/notices()`；并按批次的待实现清单、验收门禁、清单指针，取自 proposed note 快照 |
| `项目` 舞台 | 项目清单与项目详情卡片，取自该域 `projects/项目清单.md` 七列表格（`memory/scenes()` → `projects`） |
| `memory` 舞台 | 可点击的记忆库浏览器，浏览真实保存的记忆投影 |
| 其它域 | 该域的职责/收件箱卡片、交接卡与它的 AI 对话 |
| 场景 AI 对话 | 每个域的场景聊天在绑定会话挂载后，统一渲染共享的会话内容与输入框，经统一的 `sceneChat(domain)` 桥接、`ctx.sessions`；挂载前面板只显示加载或空态提示，不再有单独的本地输入框；打开场景时会事件驱动地等待会话列表就绪，瞬态打开失败在有限超时内短暂重试几次；仅当场景没有可用的绑定会话（未绑定，或绑定的 id 不在已就绪的会话目录里）时才新建会话并绑定到该域；列表未就绪或已有存活但暂时打不开的会话时不会抢绑定 |

`command`（总览）、`项目`、`memory` 都是场景条上的普通记忆域，不是写死的内置视图，但舞台按域分派，各自渲染自己的功能卡片；其它域走通用的职责/交接舞台。在 `WorkbenchEntry.tsx` 的舞台注册表里给某个域加一项，即可为它配专属卡片。每个场景 AI 面板都为自身保留的会话渲染 Conversation 内容（`conversation.content`），因此 Markdown、工具调用、推理与流式输出与主对话一致。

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

插件注册四个 slot：顶部场景条（`conversation.header.leading`）、空白首页场景舞台（`conversation.hero.frame`）、内嵌场景对话（`workbench.conversation`）与执行方控件（`conversation.input.right`）。快照存储保存最近一次 Host 响应，场景条与舞台通过 slot 的 inject 面订阅。

### 设计

- **状态只来自 Host。** 诊断条颜色取自 `SceneView.state`，由场景记忆根据绑定表和新鲜窗口只算一次。
- **复用 Host 主题变量。** CSS 使用共享的 `--dsw-alias-*` 变量，工作台自动跟随应用的浅色与深色主题。
- **八语言文案。** 面板所有文字都在 locale 命名空间里，随内置语言一起发布。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/client/mount.ts`](src/client/mount.ts) | slot 注册、Host RPC 读取、会话绑定、快照存储 |
| [`src/client/WorkbenchEntry.tsx`](src/client/WorkbenchEntry.tsx) | 顶部场景条、按域舞台分派、会话内数据卡片 |
| [`src/client/SceneViews.tsx`](src/client/SceneViews.tsx) | 平铺面板舞台、各域卡片构建器、内嵌对话、场景 AI 输入框 |
| [`src/client/sceneData.ts`](src/client/sceneData.ts) | 各域专属卡片背后的只读快照 |
| [`src/client/activeScene.ts`](src/client/activeScene.ts) | 当前域持久化与旧视图迁移 |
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
### 开发备注

<details>
<summary>维护者工作背景——点开查看</summary>

无。

</details>
