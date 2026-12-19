---
description: "Web workbench panel that renders scene-memory domains with live binding diagnostic bars and a cross-scene notice board, for maintainers composing the Web client."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-workbench

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-workbench` contributes a Web client header scene strip and a blank-home scene stage. Every scene-memory domain — including `command` (总览), `项目`, and `memory` — is a Host `memory.scenes()` domain; there are no hard-coded built-in views. The strip reads the `memory/scenes` Host RPC, and the stage dispatches by domain: `command` (总览), `项目`, and `memory` render their own functional cards, while every other domain renders the generic duty/handoff cards — each with its own AI conversation. Inside an open Session the strip stays visible and the selected domain's data cards remain beside the Session body. The workbench writes no memory data itself and is intended for Web profiles that mount `dsh-memory-remote`.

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

Compose the client plugin into a Web profile that also mounts the Host service. The panel appears in the sidebar and opens as a main panel.

### What it renders

| Area | Data source |
|---|---|
| Scene strip | `memory/scenes()` — one button per memory domain (whale home plus every domain) |
| Handover & new | On the scene stage, the action sits at the right of the AI panel title bar (`AI · <title>`); inside an open Session it stays in the scene strip. It asks the old session's agent to write its §〇 via `memory_handover`, then creates a fresh session, binds it to the same domain, and swaps the scene chat onto it; a failed or timed-out handover aborts before creating a session |
| `command` stage (总览) | Dispatch board, notice board, inbox, and owner-only pending rules from `memory/commandBoard()` + `memory/notices()`, plus the batched worklist, acceptance gates, and note pointers from the proposed-note snapshot |
| `项目` stage | Project list and project detail cards from the scene's `projects/项目清单.md` seven-column table (`memory/scenes()` → `projects`) |
| `memory` stage | Clickable memory-library browser over the real saved-memory projection |
| Other domains | The domain's duty/inbox cards, handoff card, and its AI conversation |
| Scene AI conversation | Every domain's scene chat renders the shared conversation content and composer once its bound session is attached via `ctx.sessions`, shared through one `sceneChat(domain)` bridge; before attach the panel shows only the loading or empty hint, with no separate local composer; opening a scene waits event-driven for the session list to become ready, retries a transient open failure a few times within a bounded timeout, and creates and binds a fresh session only when the scene has no usable bound session (unbound, or the bound id is absent from the ready catalog); a pending list or a live-but-unopenable session never steals a binding |

`command` (总览), `项目`, and `memory` are ordinary memory domains on the strip, not hard-coded views, but the stage dispatches by domain so each renders its own functional cards; any other domain gets the generic duty/handoff stage. Add a domain to the stage registry in `WorkbenchEntry.tsx` to give it bespoke cards. Each scene AI panel renders the shared Conversation content (`conversation.content`) for its own retained Session, so Markdown, tool calls, reasoning, and streaming match the main conversation.

### Compose it

```yaml
# Host side (base profile)
- id: memory-remote
  name: '@deepseek-ai/dsh-memory-remote'

# Browser side (Web profile)
- id: ui-workbench
  name: '@deepseek-ai/dsh-client-ui-workbench'
```

The generated `./remote` contribution is mounted by `dsh-api-remotes`, so the plugin gets `ctx.remote.memory` without hand-written transport code.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin registers slots for the header scene strip (`conversation.header.leading`), the blank-home scene stage (`conversation.hero.frame`), the embedded scene conversation (`workbench.conversation`), and the executor control (`conversation.input.right`). A snapshot store holds the last Host response; the strip and stage subscribe through their slot's `inject` face.

### Design

- **State from the Host only.** Diagnostic colors come from `SceneView.state`, computed once in scene-memory from the binding table and its freshness window.
- **Host theme tokens.** The CSS uses the shared `--dsw-alias-*` variables, so the workbench follows the app's light and dark themes.
- **Eight-locale copy.** All panel strings live in the locale namespace and ship in all built-in languages.

### Source map

| File | Role |
|---|---|
| [`src/client/mount.ts`](src/client/mount.ts) | Slot registration, Host RPC load, session binding, snapshot store |
| [`src/client/WorkbenchEntry.tsx`](src/client/WorkbenchEntry.tsx) | Header scene strip, per-domain stage dispatch, in-Session data cards |
| [`src/client/SceneViews.tsx`](src/client/SceneViews.tsx) | Tiling panel stage, per-domain card builders, embedded conversation, scene AI composer |
| [`src/client/sceneData.ts`](src/client/sceneData.ts) | Read-only snapshots behind the domain-specific cards |
| [`src/client/activeScene.ts`](src/client/activeScene.ts) | Active-domain persistence and legacy view migration |
| [`src/client/locales.ts`](src/client/locales.ts) | Eight-language dictionaries |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Host RPC package](../../memory/memory-remote/README.md) — the service behind the diagnostic bar.
- [Scene-memory package](../../memory/scene-memory/README.md) — the binding table and freshness rule.

-----

<a id="model-experience"></a>
## Model Experience

### Workbench panel

#### What the model sees

This plugin adds no tool and constructs no model request. It renders the memory binding state for the human in the Web client. The model's own view of scene memory comes from the context injection and the `memory_check` tool, which read the same Host state.

#### Token effect

The plugin contributes no tokens to model requests. Its text is UI copy only and never enters a conversation.

#### KV Cache effect

The plugin contributes no request tokens and does not change cache reuse. It reads no conversation content.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current UI contract, not a task backlog.

- **Web profiles only** — the panel is composed into Web profiles that mount `dsh-api-remotes`.
- **Read-only view** — claiming and rotation are driven by model tools and slash commands; this panel does not mutate memory.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
