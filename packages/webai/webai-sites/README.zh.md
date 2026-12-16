---
description: "在免费 AI 桥上注册内置站点描述符——DeepSeek、豆包、通义千问、ChatGLM、Kimi 网页版，含每站 URL、选择器与等待策略，供加站与校准的维护者使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-sites

[English](README.md) | 中文

## Summary

`dsh-webai-sites` 把内置的网页版 AI 站点描述符注册到 `ctx.webai` 上，并发布 `webaiSites` 可用性标记。每个描述符是一个普通对象，携带站点 id、名称、入口 URL、特长描述、登录谓词、输入框选择器、发送步骤、正文区选择器和等待策略。问答流、队列和登录处理只在 `dsh-webai-core` 里写一次；加一个站等于加一个描述符文件加注册列表里的一行。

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

把函数插件挂在桥服务之后；它自己没有配置项。

### 内置站点

| 站点 id | 名称 | 工具描述里注明的特长 |
|---|---|---|
| `deepseek` | DeepSeek 网页版 | 通用推理与长回答 |
| `doubao` | 豆包网页版 | 中文日常问答；思考期长 |
| `tongyi` | 通义千问网页版 | Qwen 网页对话 |
| `chatglm` | ChatGLM 网页版 | 智谱网页对话 |
| `kimi` | Kimi 网页版 | 长上下文阅读 |

### 加站

复制 `src/template.ts`（105 行，五处 TODO 注释，三条纪律），填入站点 URL、选择器和等待策略，然后在 `src/index.ts` 的 `BUILTIN_SITES` 加一行 import 加一个条目。其余——队列、等待、机密闸、Markdown 落盘——原样来自核心包。

### 校准

初始选择器来自源项目，真机由 `webai_probe` 验证：每站问一句最短的话，记录每站通过与错误文本，每次运行一份 Markdown 报告。站点改 DOM 之后，重新校准该站的 `inputSel` / `send` / `answerSel` 并重跑体检。

### 组合

```yaml
- id: webai
  name: '@deepseek-ai/dsh-webai-core'
- id: webai-sites
  name: '@deepseek-ai/dsh-webai-sites'
```

插件注入 `webai`，注册全部描述符，并 provide `webaiSites: true`，让下游工具插件按非空注册表声明依赖。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点开查看</summary>

这个包是数据加一个注册函数；不持有浏览器状态，也不写流程逻辑。

### 设计

- **描述符即数据。** 站点就是一个 `SiteDescriptor` 对象；核心包在 `registerSite` 时逐个校验，格式不对报具名错误。
- **等待策略来自实测行为。** 豆包声明 `firstTokenMs: 90_000`、`hardTimeoutMs: 240_000`，因为它的思考期让页面静止 45–60 秒，统一 20 秒等待会拿到提问回声；其他站用核心包默认值。
- **用标记代替顺序猜测。** `ctx.provide('webaiSites', true)` 让工具包在 `inject` 里声明 `webaiSites`，而不是猜插件加载顺序。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 注册与 `webaiSites` 标记 |
| [`src/template.ts`](src/template.ts) | 带 TODO 注释的站点模板 |
| [`src/deepseek.ts`](src/deepseek.ts) 等 | 每站一个描述符文件 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [核心包](../webai-core/README.zh.md) — 描述符喂进去的问答流、等待与登录处理。
- [工具包](../webai-tools/README.zh.md) — 每个描述符如何变成一个模型工具。

-----

<a id="model-experience"></a>
## 模型体验

### 按站问答工具

#### 模型看到什么

本包自身不构造模型请求。组合工具包之后，每个描述符的 `name`、`description`（站点特长）和 `wait.hardTimeoutMs`（工具预算）决定工具清单里一个 `webai_<站点 id>` 工具的形态。

#### Token 影响

本包自身不产生 token。每个注册站点往工具清单加一条工具描述；工具包的 `Config.sites` 可以裁剪集合。

#### KV Cache 影响

本包不产生请求 token，也不改变缓存复用。描述符在启动时注册一次；重新校准选择器改变工具行为，不改变工具描述。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


以下限制描述本包当前契约，不是任务清单。

- **初始选择器待真机校准**——描述符选择器按源项目写入，只通过假 page 的单元测试验证；第一次真机体检确认或修正它们。
- **五个固定站点**——内置列表覆盖源项目的五个站；更多站点走一文件一行的加站路径。

<a id="dev-note"></a>
### 开发注记

<details>
<summary>维护者工作背景——点开查看</summary>

无。

</details>
