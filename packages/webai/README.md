---
description: "The webai group map: a bridge service driving logged-in web AI sites, five built-in site descriptors, and a model-facing tool family, for users and maintainers navigating the free web-AI capability."
kind: "package-group"
---

# packages/webai

English | [中文](README.zh.md)

## Summary

The webai group turns logged-in web AI chat sites into local capabilities that cost no API tokens. A core service drives each site through a real Chromium profile: fill the question, wait for the first token, wait for the text to settle, and return the answer, with per-site serial queues, a secret gate, and named errors. Five built-in descriptors (DeepSeek, Doubao, Tongyi, ChatGLM, Kimi) carry each site's URL, selectors, and wait policy. A tools package exposes one ask tool per site plus list, login, probe, and image tools; answers land on disk as Markdown with a bounded preview.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`webai-core`](webai-core/README.md) | Bridge service: ask flow, waits, per-site queues, login, probe, image capture | `ctx.webai` |
| [`webai-sites`](webai-sites/README.md) | Built-in site descriptors (five sites) and the `webaiSites` availability marker | provides `webaiSites` |
| [`webai-tools`](webai-tools/README.md) | Model tools: per-site ask, list, login, probe, image | registers on `ctx.tools` |
| [`webai-provider`](webai-provider/README.md) | Model provider adapter for WebAI answers | registers on `ctx.llm` |
| [`webai-remote`](webai-remote/README.md) | Typed Host RPC for sites and login | `ctx.webaiRemote` |

-----

<a id="related-documentation"></a>
## Related documentation

- [Tools service](../core/tools/README.md) — the tool registry contract the tools package registers on.
- [Home paths](../util/home-paths/README.md) — how the harness data root is resolved.
- [Browser use subsystem](../../docs/subsystems/browser-use.md) — named browser-provider ownership used by the site driver.

-----

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

Ported from the source project's free-AI bridge (webai.mjs + Electron bridge + injected page script, roughly 2,300 lines): the HTTP bridge, version gates, and CLI disappeared mechanically because Playwright drives the real browser directly; the 16 source mechanisms (two-stage waits, last-answer retrieval, empty-answer errors, markdown-only outputs, secret gates, per-site profiles, probe reports, per-site toggles) all live in the core flow and the tools layer. First real-machine calibration of the five sites' selectors happens through `webai_probe` after human login.

</details>
