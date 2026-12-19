---
description: "Model-facing tools over the QwenWork desktop bridge: ask, status, and probe, with answers landing on disk as Markdown and results carrying a bounded preview, for maintainers composing the desktop bridge."
kind: "package-reference"
---

# @deepseek-ai/dsh-qwen-tools

[English](README.md) | 中文

## Summary

`dsh-qwen-tools` 在千问办公桌面桥之上的 `ctx.tools` 注册三个工具：`qwen_ask` 注入一条命令并只读回「自己发出去的那一轮」，`qwen_status` 报告桥状态，`qwen_probe` 验证注入与当轮回读链路。提问把干净回答写到 `$DSH_HOME/data/qwen/产物/` 下按时间命名的 Markdown 文件，返回文件路径和 600 字预览，长回答永不进对话。ask 描述里写明：带机密的命令会在注入前被拒发，回答永远是当轮新产生的——不是旧会话的。

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

在桥之后挂载函数插件；它注入 `qwen` 和 `tools`。

### Tools

| Tool | Purpose |
|---|---|
| `qwen_ask` | 注入一条命令；匹配轮次的回答落盘，结果带路径 + 预览 |
| `qwen_status` | 桥忙/闲状态、上次回答的会话日志和大小、上次错误 |
| `qwen_probe` | 一条最短命令；带耗时的通过/失败判定和落盘 Markdown 报告 |

### Configuration

无配置。所有调参都在桥服务里（Python 路径、硬超时、保留的默认模型）。

### Compose it

```yaml
- id: qwen
  name: '@deepseek-ai/dsh-qwen-core'
- id: qwen-tools
  name: '@deepseek-ai/dsh-qwen-tools'
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

每个工具都是一次 `defineTool` 注册。ask 工具调 `store.ask`，经 `resolveTextOut` 和 `stripFence` 落盘回答，返回有界元数据而非全文。

### Design

- **Bounded results.** 工具结果带 600 字预览加输出文件路径；回答全文落盘，回答长度永不淹没对话。
- **Fresh-turn guarantee.** 回读按发送文本匹配，工具结果永远反映本轮的回答。

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Tool family registration over the bridge |
| [`src/constants.ts`](src/constants.ts) | Preview bound and tool timeout headroom |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Core service](../qwen-core/README.zh.md) — the bridge service these tools call into.

-----

<a id="model-experience"></a>
## Model Experience

### QwenWork bridge tools

#### What the model sees

模型看到 `qwen_ask`、`qwen_status`、`qwen_probe`。提问结果带输出文件路径、字数、耗时、来源会话日志和 600 字预览。描述里警告不要发机密，并解释了保留的 `model` 参数。

#### Token effect

三条描述进入工具清单；每次提问结果只含预览加文件元数据，回答长度不进对话。

#### KV Cache effect

工具描述在注册时固定；提问结果追加新文本，不改写之前的对话。

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


这些限制描述当前工具契约，不是任务清单。

- **No model listing or switching** — 应用的模型目录是加密的，所以没有 `qwen_models` 工具，提问保持客户端当前模型。
- **One-shot text** — 工具只注入纯文本；文件上传和应用内会话选择不在范围内。

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
