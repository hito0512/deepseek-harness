---
description: "The scene-memory group map: a per-domain durable memory store, a human command family, and a bounded injection section, for users and maintainers navigating durable cross-session memory."
kind: "package-group"
---

# packages/memory

English | [中文](README.zh.md)

## Summary

The memory group keeps a durable handoff for work that returns across sessions. A store owns one memory domain per directory under the harness data home, with a structured §〇 handoff, an append-only decisions log, an identity card, a file index, and additive archives. A human command family builds domains, binds one for the process, writes handoffs, checks structure, and lists gaps. An injection section carries a short, bounded summary of the bound domain into the system prompt. One harness process binds one domain; the store keeps a single source of truth and never deletes a user record.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`scene-memory`](scene-memory/README.md) | Per-domain store: handoff, decisions, identity, index, archive, summary projection | `ctx.sceneMemory` |
| [`command-memory`](command-memory/README.md) | Human `/memory` command family | registers on `ctx.commands` |
| [`context-memory`](context-memory/README.md) | Bounded §〇 summary in the system prompt | registers on `ctx.systemPrompt` |
| [`tool-memory`](tool-memory/README.md) | Model-facing tools: per-session claim and one-call setup | registers on `ctx.tools` |
| [`memory-remote`](memory-remote/README.md) | Typed Host RPC projections for the scene workbench | `ctx.memoryRemote` |

-----

<a id="related-documentation"></a>
## Related documentation

- [Home paths](../util/home-paths/README.md) — how the harness data root is resolved.
- [System prompt service](../core/system-prompt/README.md) — section registration and admission.
- [Commands service](../interaction/commands/README.md) — the command registry contract.
- [Storage subsystem](../../docs/subsystems/storage.md) — durable non-session domain storage used by scene memory.

-----

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
