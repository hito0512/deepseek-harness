---
description: "免费 AI 桥上面向模型的工具族：每个已注册站点一个问答工具，外加列表、登录、体检、取图工具；回答一律落盘为 Markdown，结果只带有界预览，供组合免费网页 AI 能力的维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-tools

[English](README.md) | 中文

## Summary

`dsh-webai-tools` 在 `ctx.tools` 上注册网页版 AI 工具族：每个已注册站点一个问答工具（`webai_<站点 id>`），外加 `webai_list`、`webai_login`、`webai_probe`、`webai_image`。问答把问题送过桥，把干净回答写进 `$DSH_HOME/data/webai/产物/` 下的 Markdown 文件，返回文件路径加 600 字预览——长回答不进对话。问答工具的描述携带站点特长、耗时情况，以及"含机密的问题发送前会被拒绝"的告诫。用这个包让模型对免费网页版 AI 有一问一答的访问能力，不花 API token。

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

把函数插件挂在桥服务和站点包之后；它注入 `webai`、`tools` 和 `webaiSites`。

### 工具

| 工具 | 用途 |
|---|---|
| `webai_<站点 id>` | 问某个站一个纯文本问题；回答落盘，结果带路径加预览 |
| `webai_list` | 已注册站点、各自特长、每站当前状态 |
| `webai_login` | 打开某站的有头登录窗口；扫码或验证码由人完成 |
| `webai_probe` | 每站一句最短的话；通过与耗时加一份落盘 Markdown 报告 |
| `webai_image` | 落盘某站最近一次回答里的图；直链优先，截屏保底 |

### 配置

`Config.sites` 是可选的站点 id 白名单；缺省（或空数组）时每个已注册站点都获得问答工具。工具超时按各站 `hardTimeoutMs` 加 30 秒余量；`webai_login` 与 `webai_probe` 预算 330 秒，`webai_image` 预算 60 秒。

### 组合

```yaml
- id: webai
  name: '@deepseek-ai/dsh-webai-core'
- id: webai-sites
  name: '@deepseek-ai/dsh-webai-sites'
- id: webai-tools
  name: '@deepseek-ai/dsh-webai-tools'
  config:
    sites: [deepseek, doubao]
```

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点开查看</summary>

这个包是桥服务之上的一个注册函数；不持有浏览器状态。

### 设计

- **落盘是回答的家。** `resolveTextOut` 执行共享命名规则（一律 Markdown、代码类后缀保留、冲突时带时间戳），`stripFence` 在写入前剥掉站点返回的围栏和客套句。
- **失败是结果，不是拒绝。** 桥的错误以 `isError` 工具结果加错误文本出现，站点慢或未登录不会动摇对话循环。
- **图失败不丢文字。** 请求 `save_image` 而图片抓取失败时，文字结果照常返回；只是结果里没有图片路径。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 工具注册、配置 schema、预览 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [核心包](../webai-core/README.zh.md) — 工具背后的问答流、等待、登录与图片抓取。
- [站点包](../webai-sites/README.zh.md) — 每个注册描述符如何变成一个问答工具。

-----

<a id="model-experience"></a>
## 模型体验

### 免费网页版 AI 问答工具

#### 模型看到什么

模型看到每个注册站点一个工具——描述写明站名、特长、节奏慢，以及机密告诫——外加 `webai_list`、`webai_login`、`webai_probe`、`webai_image`。问答结果携带站点 id、输出文件路径、字数、耗时秒数、600 字预览，存了图再加图片路径；渲染文本注明这次回答没有花 API token。

#### Token 影响

每个注册站点往工具清单加一条工具描述；共享工具再加四条。每次问答的结果无论回答多长都被限制在预览加文件元信息之内，读长回答花的是一次文件读取，不是被灌满的对话。

#### KV Cache 影响

工具描述在注册时固定，跨轮稳定；问答结果只追加新文本，不改写已有对话。`sites` 配置只在启动时改变工具清单。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


以下限制描述本包当前契约，不是任务清单。

- **一次性纯文本提问**——问答工具发送纯文本并返回预览加文件；同一站点会话里的追问是一次新的问答。
- **登录与体检需要人**——`webai_login` 开有头窗口等人完成；体检只对已登录站点运行。

<a id="dev-note"></a>
### 开发注记

<details>
<summary>维护者工作背景——点开查看</summary>

无。

</details>
