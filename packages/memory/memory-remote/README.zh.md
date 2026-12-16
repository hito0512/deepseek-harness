---
description: "场景记忆 Host RPC：把场景绑定状态与 §〇 新鲜度投影到工作台 UI，供组合场景工作台的维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-memory-remote

[English](README.md) | 中文

## Summary

`dsh-memory-remote` 通过两个 Host RPC 把场景记忆的绑定状态暴露给 Web 工作台：`scenes()` 返回每个已初始化记忆域及其 AI 面板的诊断状态（新鲜绑定、临期交接或未认领），`notices()` 返回跨场景通知板。浏览器不直接读取记忆文件，只渲染本服务返回的纯数据视图。Web 客户端展示场景工作台与绑定诊断条时使用本服务。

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

把 Host 服务挂在场景记忆之后；浏览器侧通过 `ctx.remote.memory` 调用。

### RPC 接口

| 方法 | 返回 | 用途 |
|---|---|---|
| `scenes()` | `SceneView[]` | 每个域的绑定状态、会话、指纹与 §〇 年龄 |
| `notices()` | `{ text }` | 跨场景通知板，最新在前 |

`SceneView.state` 取值：`ok` 表示新鲜绑定，`warn` 表示 §〇 已过新鲜窗口，`err` 表示未认领。工作台把它们映射为诊断条的绿、琥珀、红三态。

### 组合

```yaml
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
- id: memory-remote
  name: '@deepseek-ai/dsh-memory-remote'
```

生成的 `./remote` contribution 由 `dsh-api-remotes` 挂载，Web 客户端不需要手写传输代码就能拿到 `ctx.remote.memory`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点开查看</summary>

本服务是 `ctx.sceneMemory` 之上的一层薄 `TypertRemoteService`，不持有持久化状态，也不写入任何数据。

### 设计

- **投影而非第二份登记。** 绑定表仍是场景记忆里的唯一真相源；本服务只把它折叠成每域视图。
- **诊断状态只算一次。** 新鲜度用场景记忆自己的 `HANDOFF_FRESH_WINDOW_MS`，保证诊断条与 `memory_check` 工具判定一致。
- **公开类型子路径。** `SceneView` 与 `NoticeView` 从 `./types` 导出，满足 Typert 对生成客户端类型的边界要求。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 服务、RPC 方法、`memoryRemote` Context 键 |
| [`src/types.ts`](src/types.ts) | 客户端可见的场景与通知类型 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [场景记忆包](../scene-memory/README.zh.md) — RPC 背后的存储服务。
- [Web 工作台 UI](../../client/ui-workbench/README.zh.md) — 调用本服务的面板。

-----

<a id="model-experience"></a>
## 模型体验

### 工作台诊断条

#### 模型看到什么

本服务不构造模型请求，也不添加工具。Web 客户端渲染工作台，工作台通过这些 RPC 填充绑定诊断条；模型不参与读取记忆文件。

#### Token 影响

本服务不产生 token。工作台渲染一条固定的诊断条，RPC 结果只带域名、绑定状态与简短新鲜度数值。

#### KV Cache 影响

本服务不产生请求 token，也不改变缓存复用。这些 RPC 不读取也不写入对话内容。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


以下限制描述当前的服务契约，不是任务清单。

- **仅 Web profile**——RPC 面向挂载了 `dsh-api-remotes` 的 Web 客户端；CLI profile 不调用它。
- **只读**——认领与换会话留在模型工具和 slash 命令里；本服务只投影状态。

<a id="dev-note"></a>
### 开发注记

<details>
<summary>维护者工作背景——点开查看</summary>

无。

</details>
