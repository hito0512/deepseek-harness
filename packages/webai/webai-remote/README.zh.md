---
description: "网页版 AI 登录 Host RPC：列站点、探测登录态、打开有头登录窗口、清理单站本地登录态，供组合 Web 头部图标的维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-remote

[English](README.md) | 中文

## 概述

`dsh-webai-remote` 在 `ctx.webai` 上给 Web 头部图标暴露四个 Host RPC：`sites()` 列出已注册站点，`loginState(siteId)` 探测单站登录态，`login(siteId)` 打开有头 Edge 窗口供人工登录，机主专用的 `logout(siteId)` 清理该站本地 profile 与登录缓存。浏览器流程仍在 `dsh-webai-core` 里，本服务投影这些操作，返回结构化状态、耗时与错误文本。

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

把 Host 服务挂在桥服务之后；浏览器侧通过 `ctx.remote.webai` 调用。

### RPC 接口

| 方法 | 返回 | 用途 |
|---|---|---|
| `sites()` | `{ id, name, description, loggedIn }[]` | 按注册顺序返回站点 |
| `loginState(siteId)` | `boolean` | 探测单站已存登录态 |
| `login(siteId)` | `{ ok, elapsedMs, error }` | 打开有头登录窗口，等描述符的登录判定通过 |
| `logout(siteId)` | `{ ok, error }` | 机主专用：清理单站 profile 与登录缓存 |

登录成功或桥的 `loginTimeoutMs` 到期时，`login` 返回。`logout` 对非机主抛 `webai/owner-only`，且不触碰其他站点。扫码和验证码由人在窗口里完成；没有无头登录路径。

### 组合

```yaml
- id: webai
  name: '@deepseek-ai/dsh-webai-core'
- id: webai-sites
  name: '@deepseek-ai/dsh-webai-sites'
- id: webai-remote
  name: '@deepseek-ai/dsh-webai-remote'
```

生成的 `./remote` contribution 由 `dsh-api-remotes` 挂载，Web 客户端不需要手写传输代码就能拿到 `ctx.remote.webai`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点开查看</summary>

本服务是桥服务之上的一层薄 `TypertRemoteService`，不持有浏览器状态，也没有 profile 文件。

### 设计

- **结构化结果。** 登录与退出返回带错误文本的纯数据；探测失败与非机主调用走类型化远程错误。
- **公开类型子路径。** `WebAiSiteView`、`WebAiLoginResult` 与 `WebAiLogoutResult` 从 `./types` 导出，满足 Typert 对生成客户端类型的边界要求。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 服务、RPC 方法、`webaiRemote` Context 键 |
| [`src/types.ts`](src/types.ts) | 客户端可见的站点、登录与退出结果类型 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [核心包](../webai-core/README.zh.md) — RPC 背后的桥服务。
- [Web UI 包](../../client/ui-webai/README.zh.md) — 调用本服务的头部图标。

-----

<a id="model-experience"></a>
## 模型体验

### 网页版登录入口

#### 模型看到什么

本服务不构造模型请求，也不添加工具。人工点击头部图标，Web 客户端通过 `webai/sites`、`webai/loginState`、`webai/login` 或 `webai/logout` 调用它；选择站点和变更登录态都与模型无关。

#### Token 影响

本服务不产生 token。Web UI 贡献固定的头部图标，RPC 结果只带站点名和简短状态文本。

#### KV Cache 影响

本服务不产生请求 token，也不改变缓存复用。这些 RPC 不读取也不写入对话内容。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


以下限制描述当前的服务契约，不是任务清单。

- **只能人工登录**——登录打开有头窗口；扫码和验证码无法在这里自动完成。
- **仅 Web profile**——RPC 面向挂载了 `dsh-api-remotes` 的 Web 客户端；CLI profile 不调用它。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景——点开查看</summary>

无。

</details>
