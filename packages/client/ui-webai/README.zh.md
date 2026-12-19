---
description: "Web 页面右上角的网页版 AI 登录图标：每站一个图标，支持登录、登录态自检与退出登录，供组合 Web 客户端的维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-webai

[English](README.md) | 中文

## 概述

`dsh-client-ui-webai` 在页面右上角为每个已注册站点放一个图标。未登录时点图标调 `ctx.remote.webai.login(siteId)`，打开该站的有头 Edge 窗口；`loginState(siteId)` 自检通过后才显示绿点。已登录时点图标弹出小菜单，可调 `ctx.remote.webai.logout(siteId)` 退出。图标不改模型选择；每站独立的登录态会被后续无头问答复用。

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

把浏览器插件与 `ui-conversation`、typed remotes 一起挂载；Host 侧需要 `dsh-webai-remote`。

### 顶部图标

每个站点向 `conversation.header.trailing` 贡献一个字形按钮，普通会话与场景模式下都可见。该座位于头部网格最后一列、会话标题行旁边，由流式布局排开，因此图标不会与会话标题、工具按钮、更多菜单或右侧边栏展开按钮重叠。页面加载时逐站 `loginState(siteId)` 自检，通过后才显示绿点。登录会打开有头窗口并再次自检，失败或超时显示本地化提示；退出调用 `logout(siteId)`，只清该站绿点。

### 组合

```yaml
- id: ui-webai
  name: '@deepseek-ai/dsh-client-ui-webai'
```

登录由 Host 执行；扫码和验证码由人在打开的 Edge 窗口里完成。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点开查看</summary>

插件注册语言字典和一个头部 slot 贡献；站点行由组件自己持有，探测、登录、退出都走 typed remote。

### 设计

- **不改模型选择**——图标只驱动网页版 AI 登录，`ModelSelection` 不受影响。
- **自检才亮灯**——绿点跟随 `loginState(siteId)`，不直接信登录 Promise。
- **结构化 RPC 结果**——登录与退出返回耗时或错误文本，失败以内联提示呈现。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | 浏览器入口与导出 |
| [`src/client/mount.ts`](src/client/mount.ts) | 语言字典与 slot 注册 |
| [`src/client/WebAiHeader.tsx`](src/client/WebAiHeader.tsx) | 站点图标、绿点与退出菜单 |
| [`src/client/WebAiHeader.module.css`](src/client/WebAiHeader.module.css) | 图标、绿点、菜单与提示样式 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [Host RPC 包](../../webai/webai-remote/README.zh.md) — 图标调用的 `ctx.remote.webai` 服务。
- [对话包](../ui-conversation/README.zh.md) — 本插件占用的头部 slot。

-----

<a id="model-experience"></a>
## 模型体验

### 网页版登录入口

#### 模型看到什么

本包不给模型增加任何工具或提示词。头部图标是面向人的控件，调用 `ctx.remote.webai.login(siteId)` 与 `ctx.remote.webai.logout(siteId)`；模型的工具清单和系统提示词不变。

#### Token 影响

本包不产生 token。它根据 Host 拉取的站点列表渲染头部图标。

#### KV Cache 影响

本包不产生请求 token，也不改变缓存复用。图标与绿点状态留在浏览器里，不进入对话内容。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


以下限制描述当前 UI 契约，不是任务清单。

- **仅 Web**——插件声明 `platform: web`，只挂进 Web profile。
- **人工登录**——图标打开 Host 的有头窗口；扫码和验证码由人完成。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景——点开查看</summary>

无。

</details>
