---
description: "在 harness 数据目录下按站驱动已登录的网页版 AI：两段式等待的问答流、按站串行队列、人工登录、体检报告与图片落盘，供组合免费 AI 桥的维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-core

[English](README.md) | 中文

## 概述

`dsh-webai-core` 提供 `ctx.webai`，一个把免费网页版 AI 站点（DeepSeek、豆包、通义、ChatGLM、Kimi 网页版）当成本地能力来驱动的服务：在站点自己的输入框里提问，等回答出现并稳定下来，取回最终文本。每个站点在 harness 数据目录下有独立的浏览器 profile，登录一次重启后仍然有效。问题发送前过机密闸；空回答直接报错，不给猜测值。长回答不进对话——由使用方落盘、只带预览。当任务适合向免费网页版 AI 问一句一次性的纯文本问题、又不想花 API token 时，使用这个服务。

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

把服务挂在能启动桌面 Chromium、能写 harness 数据目录的宿主上，然后注册站点描述符或直接调用。

### 磁盘布局

全部状态位于 `$DSH_HOME/data/webai/`：

| 路径 | 内容 |
|---|---|
| `profiles/<站点 id>/` | 每站独立的 Chromium 持久化 profile（cookie、登录态） |
| `产物/` | 使用方写入的 Markdown 回答与图片 |
| `体检/` | 体检报告，每次运行一份 Markdown |

### 问答流

`ask(siteId, text)` 把问题排进该站的串行队列，打开或复用该站的持久化上下文，然后驱动一轮：检查登录态、检查输入框选择器、发送前先读正文区基线快照（保证不会拿回上一轮的回答）、填写并发送、等第一段新文本出现、等文本不再变化、返回最终文本。最终文本等于基线时报 `ANSWER_EMPTY`。每一步都有具名错误码（`NOT_LOGGED_IN`、`FIRST_TOKEN_TIMEOUT`、`STABLE_TIMEOUT`、`SELECTOR_MISSING`），全轮受按站硬超时约束，硬超时被 `maxAskTimeoutMs` 钳制。

### 等待策略

每个站点描述符声明一个 `WaitPolicy`：`firstTokenMs`（第一段新文本最多等多久）、`stableMs`（文本保持多久不变才算写完）、`hardTimeoutMs`（整轮的上限）。思考期长的站点声明更大的值；默认值是 20 秒 / 1.2 秒 / 180 秒。

### 登录与体检

`login(siteId)` 先关闭缓存的上下文，在该站 profile 上开有头窗口，轮询描述符的 `loggedIn` 谓词，通过或超过 `loginTimeoutMs` 为止。`logout(siteId)` 关闭该站上下文、丢弃登录缓存，并只删该站 profile 目录，不影响其他站点。扫码和验证码由人窗口里手动完成。`probe(sites?)` 给每个站问一句最短的话，记录每站通过与否、耗时与错误文本，并把 Markdown 报告写到 `体检/` 下，供跨天比对。

### 图片与机密

`saveAnswerImage(siteId, dir)` 落盘最近一次回答里的图：优先按页面直链下载原图，下不动退回页面截屏，文件扩展名按文件字节的魔数确定，不看 URL 后缀。`assertNoSecrets` 与 `assertNoSecretShapes` 在发送前拒绝携带密码、token、身份证号、银行卡号、手机号、验证码的问题。

### 组合

```yaml
- id: webai
  name: '@deepseek-ai/dsh-webai-core'
- id: webai-sites
  name: '@deepseek-ai/dsh-webai-sites'
- id: webai-tools
  name: '@deepseek-ai/dsh-webai-tools'
```

站点包注册描述符并发布 `webaiSites` 可用性标记；工具包注册面向模型的工具族。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点开查看</summary>

存储负责浏览器生命周期、按站队列和问答状态机。纯函数——Markdown 命名、围栏剥离、机密形状、图片格式嗅探——放在独立模块，不持有服务状态。

### 设计

- **真实浏览器，真实登录态。** 每个站点在自己的 profile 目录上跑 `chromium.launchPersistentContext`；channel 默认 `msedge`，问答默认无头。已登录的 profile 是唯一的会话状态。
- **发送前读基线。** 填问题之前先读正文区，流程不会把上一轮的回答或提问回声当成答案返回。
- **按站串行，跨站并行。** 每站的问答排在同一条 Promise 链上；不同站点互不等待。
- **结构化 seam 供测试。** 问答流消费 `PageLike`/`ElementLike` 结构化接口，整套状态机对着假 page 跑，不需要真浏览器。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 服务注册与公开导出 |
| [`src/store.ts`](src/store.ts) | 浏览器生命周期、队列、ask/login/logout/probe/image 操作 |
| [`src/flow.ts`](src/flow.ts) | 基于 `PageLike` 的问答状态机与图片抓取 |
| [`src/text.ts`](src/text.ts) | Markdown 落盘命名与围栏剥离 |
| [`src/secrets.ts`](src/secrets.ts) | 机密关键词与数字形状闸 |
| [`src/errors.ts`](src/errors.ts) | `WebAiError` 错误码 |
| [`src/types.ts`](src/types.ts) | 描述符、等待策略、结构化 page 接口 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [站点包](../webai-sites/README.zh.md) — 内置站点描述符与加站方式。
- [工具包](../webai-tools/README.zh.md) — 建在这个服务上的面向模型工具族。

-----

<a id="model-experience"></a>
## 模型体验

### 网页版 AI 问答工具

#### 模型看到什么

服务本身不构造模型请求，也不注册工具。组合了 `dsh-webai-tools` 之后，模型看到每个已注册站点一个问答工具，外加共享的 `webai_list` / `webai_login` / `webai_probe` / `webai_image` 工具。工具结果带输出文件路径、字数、耗时和回答的 600 字预览；全文留在磁盘上的 Markdown 文件里。

#### Token 影响

服务本身不产生 token。组合后的工具把描述加进工具清单；每次问答的结果被限制在预览加文件元信息之内，回答再长也不会撑大对话。

#### KV Cache 影响

服务不产生请求 token，也不改变缓存复用。工具描述在注册时固定；问答结果只追加新文本，不改写已有对话。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


以下限制描述当前的服务契约，不是任务清单。

- **登录只能人工**——扫码和验证码由人在有头窗口完成；没有无头登录路径。
- **依赖选择器**——输入框和正文选择器跟随各站当前 DOM；站点改版后对应站失效，重新校准描述符恢复（体检报告能定位是哪个站）。
- **一次性纯文本提问**——流程发送纯文本并读正文区；页面内多轮对话、文件上传、站点侧会话历史不在本版本范围内。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景——点开查看</summary>

无。

</details>
