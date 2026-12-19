---
description: "The Qwen group map: a local bridge service for the QwenWork desktop client, per-turn answer read-back, and model-facing tools, for users and maintainers navigating the local desktop capability."
kind: "package-group"
---

# packages/qwen

English | [中文](README.zh.md)

## Summary

The Qwen group connects the harness to a local QwenWork desktop bridge. A core service tracks bridge state, injects one command at a time into the running desktop client's input box, and reads back exactly the turn it sent — matched by the sent text plus the send timestamp, never an older session's answer. A tools package exposes the same capabilities to the model with bounded outputs. Configuration and login stay with the local QwenWork runtime; this group only drives the window and reads its conversation database.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`qwen-core`](qwen-core/README.md) | Bridge service: state, ask, probe, per-turn answer read-back | `ctx.qwen` |
| [`qwen-tools`](qwen-tools/README.md) | Model tools: ask, status, probe | registers on `ctx.tools` |

-----

<a id="related-documentation"></a>
## Related documentation

- [Extensions subsystem](../../docs/subsystems/extensions.md) — runtime service inspection and extension ownership.

-----

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
