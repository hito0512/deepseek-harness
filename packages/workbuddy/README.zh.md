---
description: "WorkBuddy 组地图：连接本地 WorkBuddy 模型桥的服务、按站探测与面向模型的工具，供浏览本地模型能力的用户与维护者使用。"
kind: "package-group"
---

# packages/workbuddy

[English](README.md) | 中文

## 概述

WorkBuddy 组把 harness 接到本地 WorkBuddy 模型桥。核心服务跟踪桥状态、列出可用模型、一次问一个问题，并用具名错误报告站点探测结果。工具包把同样的能力以有界输出暴露给模型。配置与登录由本地 WorkBuddy 运行时持有；本组只投影其状态并转发请求。

## 目录

- [包](#packages)
- [延伸阅读](#related-documentation)
- [开发注记](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 职责 | ctx key |
|---|---|---|
| [`workbuddy-core`](workbuddy-core/README.zh.md) | 桥服务：状态、模型、问答、探测、模型可用性 | `ctx.workbuddy` |
| [`workbuddy-tools`](workbuddy-tools/README.zh.md) | 模型工具：列模型、问答、探测 | 注册到 `ctx.tools` |

-----

<a id="related-documentation"></a>
## 延伸阅读

- [扩展子系统](../../docs/subsystems/extensions.zh.md) — 运行时服务检查与扩展归属。

-----

<a id="dev-note"></a>
## 开发注记

<details>
<summary>维护者工作背景 — 点击展开</summary>

无。

</details>
