---
description: "Web workbench panel that renders scene-memory domains with live binding diagnostic bars and a cross-scene notice board, for maintainers composing the Web client."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-workbench

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-workbench` contributes a Web client main panel that renders each scene-memory domain as a card. Its binding diagnostic bar reads the live `memory/scenes` Host RPC and shows green for a fresh binding, amber when §〇 passed the freshness window, and red for an unclaimed domain. A notice board shows the cross-scene messages from `memory/notices`. The command console's AI panel is a real conversation with a dedicated assistant session: the composer prompts that session and renders its user and assistant messages. The workbench writes no memory data itself; it projects what the Host already holds and prompts the session service. Use it in a Web profile that mounts `dsh-memory-remote`.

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
| Scene cards | `memory/scenes()` — one card per memory domain |
| Binding diagnostic bar | `SceneView.state` — ok / warn / err |
| Notice board | `memory/notices()` — the cross-scene notice board |
| Command console AI conversation | The dedicated assistant session's event feed via `ctx.sessions` (`create` / `retain` / `prompt`); the session is created under the `ptc` Agent preset; the shared composer accepts pasted or picked PNG / JPEG / WebP / GIF images and sends them as prompt image parts |
| Memory-domain scene AI | The scene's bound session via `ctx.sessions`; the scene stage shares the composer and model select with the command console |
| Built-in view AI | Planning and Memory views carry the same `SceneChatPanel` and an independent session per view |

Every workbench AI panel renders the shared main-page Conversation content (`conversation.content`) for its own retained Session, so Markdown, tool calls, reasoning, and streaming match the main conversation.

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

The plugin registers two slots: `main` for the workbench page and `sidebar.panellist` for its entry icon. A snapshot store holds the last Host response; the page subscribes through the slot's `inject` face.

### Design

- **State from the Host only.** Diagnostic colors come from `SceneView.state`, computed once in scene-memory from the binding table and its freshness window.
- **Host theme tokens.** The CSS uses the shared `--dsw-alias-*` variables, so the workbench follows the app's light and dark themes.
- **Eight-locale copy.** All panel strings live in the locale namespace and ship in all built-in languages.

### Source map

| File | Role |
|---|---|
| [`src/client/mount.ts`](src/client/mount.ts) | Slot registration, Host RPC load, snapshot store |
| [`src/client/WorkbenchPage.tsx`](src/client/WorkbenchPage.tsx) | Scene grid and binding diagnostic bar |
| [`src/client/WorkbenchPanelIcon.tsx`](src/client/WorkbenchPanelIcon.tsx) | Sidebar entry icon |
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
