---
description: "webai 组地图：驱动已登录网页版 AI 站点的桥服务、五个内置站点描述符，以及面向模型的工具族，供使用与维护免费网页 AI 能力的人导航。"
kind: "package-group"
---

# packages/webai

[English](README.md) | 中文

## Summary

webai 组把已登录的网页版 AI 对话站点变成不花 API token 的本地能力。核心服务用真实 Chromium profile 驱动每个站点：填问题、等第一段文本、等文本稳定、返回最终回答，配上按站串行队列、发送前的机密闸，以及空回答和超时的具名错误。五个内置站点描述符——DeepSeek、豆包、通义千问、ChatGLM、Kimi 网页版——携带各站 URL、选择器和等待策略；加站是一个文件加一行。工具包给每个站暴露一个问答工具，外加列表、登录、体检、取图工具；回答一律落盘为 Markdown，结果带 600 字预览。

## Table of Contents

- [包](#packages)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 职责 | ctx key |
|---|---|---|
| [`webai-core`](webai-core/README.zh.md) | 桥服务：问答流、等待、按站队列、登录、体检、图片抓取 | `ctx.webai` |
| [`webai-sites`](webai-sites/README.zh.md) | 内置站点描述符（五个站）与 `webaiSites` 可用性标记 | provide `webaiSites` |
| [`webai-tools`](webai-tools/README.zh.md) | 模型工具：按站问答、列表、登录、体检、取图 | 注册到 `ctx.tools` |
| [`webai-provider`](webai-provider/README.zh.md) | WebAI 回答的模型提供方适配器 | 注册到 `ctx.llm` |
| [`webai-remote`](webai-remote/README.zh.md) | 站点与登录的类型化 Host RPC | `ctx.webaiRemote` |

-----

<a id="related-documentation"></a>
## 相关文档

- [工具服务](../core/tools/README.zh.md) — 工具包注册其上的工具注册表契约。
- [Home paths](../util/home-paths/README.zh.md) — harness 数据根目录的解析方式。
- [浏览器使用子系统](../../docs/subsystems/browser-use.zh.md) — 站点驱动使用的具名浏览器提供方归属。

-----

<a id="dev-note"></a>
## 开发注记

<details>
<summary>维护者工作背景——点开查看</summary>

移植自源项目的免费 AI 桥（webai.mjs + Electron 桥 + 页面注入脚本，约 2,300 行）：HTTP 桥、版本闸、CLI 因 Playwright 直接驱动真实浏览器而机制性消失；16 条源机制（两段式等待、取最后一条回答、空回答报错、落盘一律 Markdown、机密闸、每站独立 profile、体检报告、每站独立开关）全部落在核心问答流与工具层。五个站选择器的首次真机校准在人工登录后通过 `webai_probe` 完成。

</details>
