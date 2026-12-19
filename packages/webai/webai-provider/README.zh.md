---
description: "把五个网页版 AI 站点注册成模型目录里的可选模型；选中后提问直接发给对应站点，回答原样流回。"
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-provider

[English](README.md) | 中文

## 概述

这个包把五个网页版 AI 站点放进模型目录，成为可选模型。选中其中一个——比如「豆包（网页版）」——之后，每轮对话通过网页 AI 桥发出：最后一条用户消息写进该站的输入框，站点回答原样流回模型回复。回答不消耗 API token，桥上的机密闸、每站串行队列、等待口径照常生效。

## 目录

- [使用方式](#use-this-package)
- [实现要点](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>

## 使用方式

无需配置。挂载 `webai` 组后，模型目录多出「网页版 AI」分组，每个站点一条。在模型选择器里选中站点即切换；切回普通模型照常。

在 `cordis.patch.yml` 里挂载：

```yaml
- id: webai-provider
  name: '@deepseek-ai/dsh-webai-provider'
```

<a id="understand-the-implementation"></a>

## 实现要点

适配器在 `ctx.llm` 上注册 `webai` 路由。`listModels` 把已注册站点描述符映射成模型条目；`stream` 取最后一条用户消息，调 `ctx.webai.ask(siteId, text)`，把回答按文本块流出。最后一问之前的历史不会重放给站点——站点在持久 profile 上自己带着上下文。

| 文件 | 职责 |
| --- | --- |
| `src/index.ts` | 插件入口、适配器、最后一问提取 |
| `tests/provider.spec.ts` | 目录形状、流式、空问题拦截 |

<a id="model-experience"></a>

## 模型体验

### 通过选中的网页站点回答

#### What the model sees

请求里的 harness 系统提示和工具清单不会被使用——站点只收到问题文本（对 `options.messages` 调 `lastUserText`）。网页版站点不会向 harness 循环发起任何工具调用。

#### Token effect

回答消耗零 API token；请求不经过任何模型 API。回答在 harness 侧的会话存储不变。

#### KV Cache effect

站点会话没有任何缓存——每次提问都是对网页桥的一次性请求。站点自己的上下文由持久 profile 承担。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 会话上下文在站点的网页会话里，不在 harness 会话里；中途切换模型会让站点的对话线索断开。
- 回答要等站点写完才返回，没有真正的逐字流式。

<a id="dev-note"></a>

### 开发备注

<details>
<summary>维护者工作背景 — 点击展开</summary>

适配器按 160 字符定长切片流出；空问题在任何浏览器动作之前抛 `SITE_INVALID`。入口注入 `webaiSites`，保证 `listModels` 运行前站点已注册。
</details>
