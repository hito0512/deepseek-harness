---
description: "The Qwen group map: a local bridge service for the QwenWork desktop client, per-turn answer read-back, and model-facing tools, for users and maintainers navigating the local desktop capability."
kind: "package-group"
---

# packages/qwen

[English](README.md) | 中文

## Summary

Qwen 组把 harness 接到本机千问办公桌面桥。核心服务维护桥状态，一次一条把命令注入运行中的桌面客户端输入框，并只读回「自己发出去的那一轮」——按发送文本加发送时刻双重匹配，绝不拿旧会话的旧回答充数。工具包把同样能力以有界输出暴露给模型。配置与登录都留在本机千问办公运行时；本组只驱动窗口并读取它的会话库。

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`qwen-core`](qwen-core/README.zh.md) | 桥服务：状态、提问、体检、当轮回读 | `ctx.qwen` |
| [`qwen-tools`](qwen-tools/README.zh.md) | 模型工具：提问、状态、体检 | registers on `ctx.tools` |

-----

<a id="related-documentation"></a>
## Related documentation

- [Extensions subsystem](../../docs/subsystems/extensions.zh.md) — runtime service inspection and extension ownership.

-----

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
