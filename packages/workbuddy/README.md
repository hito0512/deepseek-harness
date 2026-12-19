---
description: "The WorkBuddy group map: a local bridge service for WorkBuddy models, per-site probes, and model-facing tools, for users and maintainers navigating the local model capability."
kind: "package-group"
---

# packages/workbuddy

English | [中文](README.zh.md)

## Summary

The WorkBuddy group connects the harness to a local WorkBuddy model bridge. A core service tracks bridge state, lists available models, asks one question at a time, and probes site availability with named failures. A tools package exposes the same capabilities to the model with bounded outputs. Configuration and login stay with the local WorkBuddy runtime; this group only projects its state and routes requests.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`workbuddy-core`](workbuddy-core/README.md) | Bridge service: state, models, ask, probe, model availability | `ctx.workbuddy` |
| [`workbuddy-tools`](workbuddy-tools/README.md) | Model tools: list models, ask, probe | registers on `ctx.tools` |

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
