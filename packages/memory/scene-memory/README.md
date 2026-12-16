---
description: "Per-domain scene memory store with a handoff projection, append-only decisions, additive archives, and a synchronously readable injection summary, for users and maintainers composing durable memory."
kind: "package-reference"
---

# @deepseek-ai/dsh-scene-memory

English | [中文](README.zh.md)

## Summary

`dsh-scene-memory` provides `ctx.sceneMemory`, a store that keeps one memory domain per directory under the harness data home. Each domain holds a §〇 handoff as structured JSON, an append-only decisions log, a tool-stamped identity card, a file index, and an archive. Writes archive the previous handoff before replacing it and never delete a snapshot or a decision line. A bounded summary projection is maintained synchronously for the injection layer. Use this service when work returns across sessions and needs a durable handoff that people can inspect and maintain directly.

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

Mount the service under a host that can write the harness home, then drive it from a human command or another plugin.

### Domain layout

Each domain lives at `$DSH_HOME/data/memory/<domain>/` and holds `handoff.json`, a rendered `交接.md`, `decisions.md`, `identity.json`, `index.md`, a `projects/` directory, and an `archive/` directory. A domain id is one safe path segment of Unicode letters, digits, `_`, or `-`; separators and `.` are rejected.

### Handoff and archives

`writeHandoff` copies the current handoff into `archive/handoff-<timestamp>.json` before writing the new one, unless the current content is still the empty template from `initialize`. Snapshot names carry an increasing suffix on collision, so a write never overwrites an earlier snapshot. `appendDecision` adds a timestamped block to `decisions.md` without touching earlier lines. Both paths keep a single structural source of truth: the JSON handoff is authoritative and the Markdown view is rendered from it.

### Binding and summary

`useDomain` binds one domain for the harness process and persists the marker under `$DSH_HOME/state/scene-memory/`. `refreshSummary` recomputes a bounded §〇 projection from disk, and `currentSummary` reads it synchronously for the injection layer. Handoff writes to the bound domain refresh the projection immediately.

### Scene sovereignty and shared layer

Once a domain is bound, write paths accept only that domain and reject others with `DOMAIN_FOREIGN`; reads stay open. Corrections to another domain go through the shared notice board (`$DSH_HOME/data/memory/_shared/跨场景通知.md`, latest entry on top) instead of a direct write. Every write appends one line to the audit log `$DSH_HOME/data/memory/_audit/写入日志.jsonl`; audit failures never block the write. Domains that keep their memory outside the standard layout are declared in `_shared/例外.json` and checked against their declared roots instead of crashing the gate. `/memory map` renders the aggregate identity index from the per-domain identity cards; it is a view, not a second registry.

### Structural check

`check` separates `problem` findings from `warn` findings. Problems: missing files or directories, §〇 over 4 KB, an identity fingerprint that does not match its fields, a changed navigation card (`CARD_STALE`), fewer than three duties. Warnings: an empty handoff skeleton, `decisions.md` over 25 KB, a project note over 8 KB, an empty project table while project notes exist, an identity without a bound session id. Only problems fail the gate.

### Compose it

```yaml
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
```

The command and context packages consume this service and register on `ctx.commands` and `ctx.systemPrompt` respectively.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The store owns one data set and exposes CRUD, snapshot, and check operations. Structural validation lives in pure functions; the store owns all filesystem I/O.

### Design

- **Structure limits, not performance claims.** The §〇 budget is 4096 bytes, the main handoff budget is 25 KiB, a project note is 8 KiB, and a write-back is 10 lines / 2 KiB. These are shape constraints inherited from the source skeleton.
- **Single source of truth.** The structured handoff is authoritative; `交接.md` is a render product. No format migration replaces or deletes older content.
- **Additive history.** Archive snapshots use an exclusive copy with a collision-safe name, and decisions append. No code path deletes a user record.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service registration and public exports |
| [`src/store.ts`](src/store.ts) | Filesystem-backed store, identity stamping, structural check, summary projection |
| [`src/handoff.ts`](src/handoff.ts) | Pure validation, rendering, and summary functions |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Command package](../command-memory/README.md) — the human `/memory` family over this store.
- [Context package](../context-memory/README.md) — the injection section that reads the summary projection.
- [Home paths](../../util/home-paths/README.md) — how the harness data root is resolved.

-----

<a id="model-experience"></a>
## Model Experience

### Bounded §〇 summary

#### What the model sees

The service itself constructs no model request. When `dsh-context-memory` is composed, the model sees one short system-prompt section naming the bound domain and listing only its current next steps and blockers, bounded to 512 bytes; a truncation notice is added when the budget is exceeded. Full handoffs and decisions stay on disk and are reached only by direct user commands or other consumers.

#### Token effect

The store contributes no tokens by itself. The composed injection section adds a fixed, bounded prefix whose length depends on the current next steps and blockers, capped at the summary budget. Reading or writing handoffs through this service adds no model tokens.

#### KV Cache effect

The store contributes no request tokens and does not change cache reuse. The composed injection section keeps a stable section name and a stable prefix while the bound domain's next steps and blockers are unchanged; changing the bound domain or its §〇 replaces that section's text.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current service contract, not a task backlog.

- **One bound domain per process** — a single harness process binds one domain; concurrent domains in one session are not modeled.
- **No model write path** — this package exposes no model tool; decision writes are owned by human commands and other consumers.
- **Local filesystem only** — records live under the harness home on the local machine; there is no remote backend in this version.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
