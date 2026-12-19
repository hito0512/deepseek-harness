---
description: "Host RPC over scene-memory: project scene binding states and §〇 freshness to the workbench UI, for maintainers composing the scene workbench."
kind: "package-reference"
---

# @deepseek-ai/dsh-memory-remote

English | [中文](README.zh.md)

## Summary

`dsh-memory-remote` exposes scene-memory's binding state to the Web workbench through Host RPC methods: `scenes()` returns every initialized memory domain with its AI panel's diagnostic state (fresh binding, stale handoff, or unclaimed), `notices()` returns the cross-scene notice board, `postNotice()` appends one command-console notice for the owner, `bindCommand(sessionId)` ensures the command console's session holds the `command` domain, and `commandBoard()` returns the command console's real dispatch, inbox, and pending-rule rows. The browser never reads memory files directly; it renders the plain views this service returns. Use it when a Web client shows the scene workbench and its binding diagnostic bar.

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

Mount the Host service after scene-memory; the browser side calls it through `ctx.remote.memory`.

### RPC surface

| Method | Result | Purpose |
|---|---|---|
| `scenes()` | `SceneView[]` | Every domain with its binding state, session, fingerprint, §〇 age, and parsed `tasks` / `projects` tables |
| `notices()` | `{ text }` | The cross-scene notice board, newest first |
| `postNotice(text)` | `{ text }` | Append one notice as `命令台` and return the refreshed board; owner only |
| `bindCommand(sessionId)` | `{ domain, fingerprint, stale }` | Create/seed the `command` domain if needed and bind the command console session to it; owner only |
| `bindDomain(sessionId, domain)` | `{ domain, fingerprint, stale }` | Bind a scene's AI session to an existing memory domain, taking it over from the previous holder; owner only |
| `commandBoard()` | `{ dispatches, inbox, pending }` | Dispatch orders sent by `command`, requests addressed to it, and pending rule proposals |

`SceneView.state` is `ok` for a fresh binding, `warn` when §〇 passed the freshness window, and `err` for an unclaimed domain. The workbench maps these to the green, amber, and red diagnostic bar states.

`postNotice` refuses any caller whose principal is not `owner` with `memory/owner-only`, so a shared-session viewer cannot write the board. The body is normalized to one line, and the store enforces the write budget and the board red line (old entries rotate into `_shared/archive/`).

### Compose it

```yaml
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
- id: memory-remote
  name: '@deepseek-ai/dsh-memory-remote'
```

The generated `./remote` contribution is mounted by `dsh-api-remotes`, so a Web client gets `ctx.remote.memory` without hand-written transport code.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The service is a thin `TypertRemoteService` over `ctx.sceneMemory`. It owns no durable state; `postNotice` only forwards the write to the store after the owner check.

### Design

- **Projection, not a second registry.** The binding table in scene-memory stays the single source of truth; this service only folds it into per-domain views.
- **Diagnostic states derived once.** Freshness uses scene-memory's own `HANDOFF_FRESH_WINDOW_MS`, so the bar agrees with the `memory_check` tool.
- **Public type subpath.** `SceneView` and `NoticeView` are exported from `./types`, which the Typert boundary requires for generated client types.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service, RPC methods, `memoryRemote` Context key |
| [`src/types.ts`](src/types.ts) | Client-visible scene and notice types |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Scene-memory package](../scene-memory/README.md) — the store behind the RPC.
- [Web workbench UI](../../client/ui-workbench/README.md) — the panel that calls this service.

-----

<a id="model-experience"></a>
## Model Experience

### Workbench diagnostic bar

#### What the model sees

This service constructs no model request and adds no tool. A Web client renders the workbench, which calls these `ctx.remote.memory` methods to fill its binding diagnostic bar; the model is never involved in reading memory files.

#### Token effect

The service contributes no tokens. The workbench UI renders a fixed diagnostic bar, and the RPC results carry only domain names, binding states, and short freshness values.

#### KV Cache effect

The service contributes no request tokens and does not change cache reuse. No conversation content is read or written by these RPC methods.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current service contract, not a task backlog.

- **Web profiles only** — the RPC exists for Web clients that mount `dsh-api-remotes`; CLI profiles do not call it.
- **One write path** — claiming and rotation stay in the model tools and slash commands; the only write here is the owner-only `postNotice`.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
