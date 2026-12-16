---
description: "Web 模型菜单里的网页版 AI 登录入口：列出已注册站点、按站打开有头登录窗口，供组合 Web 客户端的维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-webai

[English](README.md) | 中文

## Summary

`dsh-client-ui-webai` 在对话模型菜单里加一个「网页版 AI 登录」入口，点开是一个已注册站点的列表。选某个站就调 `ctx.remote.webai.login(siteId)`，打开该站的有头 Edge 窗口供人工登录。这个入口不改模型选择；每站独立的登录态会被后续无头问答复用。组合了网页版 AI 桥的 Web profile 使用本包。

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

把浏览器插件与 `ui-model-selection`、typed remotes 一起挂载；Host 侧需要 `dsh-webai-remote`。

### 模型菜单入口

入口注册在 `conversation.input.model.options`，打开 `conversation.input.model.pane` 里的一个 keyed 面板。每行显示站名、特长和登录按钮；进度、成功耗时与错误留在面板里，同时通过菜单的提示通道上报。

### 组合

```yaml
- id: ui-model-selection
  name: '@deepseek-ai/dsh-client-ui-model-selection'
- id: ui-webai
  name: '@deepseek-ai/dsh-client-ui-webai'
```

登录由 Host 执行；扫码和验证码由人在打开的 Edge 窗口里完成。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点开查看</summary>

插件注册语言字典和两个 slot 贡献，持有一个小的站点列表快照存储，登录走 typed remote。

### 设计

- **不改模型选择**——入口只打开面板，`ModelSelection` 不受影响。
- **结构化 RPC 结果**——登录结果带耗时与错误文本，失败经菜单自己的失败通道呈现。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | 浏览器入口与导出 |
| [`src/client/mount.ts`](src/client/mount.ts) | 语言字典与 slot 注册 |
| [`src/client/WebAiToggle.tsx`](src/client/WebAiToggle.tsx) | 模型菜单入口按钮 |
| [`src/client/WebAiPane.tsx`](src/client/WebAiPane.tsx) | 站点列表与登录行 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [Host RPC 包](../../webai/webai-remote/README.zh.md) — 面板调用的 `ctx.remote.webai` 服务。
- [模型选择包](../ui-model-selection/README.zh.md) — 本插件扩展的菜单 slot。

-----

<a id="model-experience"></a>
## 模型体验

### 网页版登录入口

#### 模型看到什么

本包不给模型增加任何工具或提示词。入口是模型菜单里面向人的控件，模型的工具清单和系统提示词不变。

#### Token 影响

本包不产生 token。它渲染一个固定菜单入口和一个从 Host 拉取的站点列表。

#### KV Cache 影响

本包不产生请求 token，也不改变缓存复用。菜单状态留在浏览器里，不进入对话内容。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


以下限制描述当前 UI 契约，不是任务清单。

- **仅 Web**——插件声明 `platform: web`，只挂进 Web profile。
- **人工登录**——面板打开 Host 的有头窗口；扫码和验证码由人完成。

<a id="dev-note"></a>
### 开发注记

<details>
<summary>维护者工作背景——点开查看</summary>

无。

</details>
