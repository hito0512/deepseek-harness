---
description: "场景记忆组地图：按域的持久记忆存储、人工命令族与有界注入 section，供浏览跨会话持久记忆的用户与维护者使用。"
kind: "package-group"
---

# packages/memory

[English](README.md) | 中文

## Summary

memory 组为会跨会话返回的工作保存持久交接。存储在 harness 数据目录下按域持有一个记忆目录，含结构化 §〇 交接、只追加的决策日志、身份卡、文件索引和只增归档。人工命令族负责建域、为进程绑定一个域、写交接、检查结构和列出缺口。注入 section 把绑定域的简短有界摘要带进系统提示。一个 harness 进程绑定一个域；存储保持单一真相源，从不删除用户记录。

## Table of Contents

- [包](#packages)
- [延伸阅读](#related-documentation)
- [开发注记](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 职责 | ctx key |
|---|---|---|
| [`scene-memory`](scene-memory/README.zh.md) | 按域存储：交接、决策、身份、索引、归档、摘要投影 | `ctx.sceneMemory` |
| [`command-memory`](command-memory/README.zh.md) | 人工 `/memory` 命令族 | 注册到 `ctx.commands` |
| [`context-memory`](context-memory/README.zh.md) | 系统提示中的有界 §〇 摘要 | 注册到 `ctx.systemPrompt` |
| [`tool-memory`](tool-memory/README.zh.md) | 面向模型的工具：按会话认领、一次调用建域 | 注册到 `ctx.tools` |
| [`memory-remote`](memory-remote/README.zh.md) | 面向场景工作台的类型化 Host RPC 投影 | `ctx.memoryRemote` |

-----

<a id="related-documentation"></a>
## 延伸阅读

- [Home 路径](../util/home-paths/README.zh.md) — harness 数据根如何解析。
- [系统提示服务](../core/system-prompt/README.zh.md) — section 注册与准入。
- [命令服务](../interaction/commands/README.zh.md) — 命令注册表契约。
- [存储子系统](../../docs/subsystems/storage.zh.md) — 场景记忆使用的非会话域持久存储。

-----

<a id="dev-note"></a>
## 开发注记

<details>
<summary>维护者工作背景 — 点击展开</summary>

无。

</details>
