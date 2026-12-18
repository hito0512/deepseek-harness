---
description: "Model-facing tools over the WorkBuddy desktop bridge: ask, models, status, and probe, with answers landing on disk as Markdown and results carrying a bounded preview, for maintainers composing the desktop bridge."
kind: "package-reference"
---

# @deepseek-ai/dsh-workbuddy-tools

English | [中文](README.zh.md)

## Summary

`dsh-workbuddy-tools` registers four tools on `ctx.tools` over the WorkBuddy desktop bridge: `workbuddy_ask` injects a command and reads the answer back, `workbuddy_models` lists available models, `workbuddy_status` reports bridge state, and `workbuddy_probe` checks the injection and read-back path. An ask writes the clean answer to a timestamped Markdown file under `$DSH_HOME/data/workbuddy/产物/` and returns the path with a 600-character preview, so long answers never enter the conversation. Ask descriptions warn that secret-bearing commands are rejected before injection.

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

Mount the function plugin after the bridge; it injects `workbuddy` and `tools`.

### Tools

| Tool | Purpose |
|---|---|
| `workbuddy_ask` | Inject one command with an optional model; the answer lands on disk and the result carries path + preview |
| `workbuddy_models` | Model ids and names currently available in the desktop app |
| `workbuddy_status` | Bridge busy/idle state, last answer's session log and model, last error |
| `workbuddy_probe` | One shortest command; pass/fail with timing and a Markdown report on disk |

### Configuration

No configuration. All tuning lives in the bridge service (Python path, hard timeout, default model).

### Compose it

```yaml
- id: workbuddy
  name: '@deepseek-ai/dsh-workbuddy-core'
- id: workbuddy-tools
  name: '@deepseek-ai/dsh-workbuddy-tools'
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

Each tool is a `defineTool` registration. The ask tool calls `store.ask`, writes the answer through `resolveTextOut` and `stripFence`, and returns bounded metadata rather than the full text.

### Design

- **Bounded results.** A 600-character preview plus file metadata keeps long answers out of the model context.
- **Markdown on disk.** Answers are written as Markdown through the bridge's path rules; the tool never returns the whole answer.
- **Secret gate upstream.** The bridge rejects secret-bearing commands before injection; the tool description tells the model this.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | The four tool registrations |
| [`src/constants.ts`](src/constants.ts) | Preview length, timeout headroom |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Core package](../workbuddy-core/README.md) — the bridge service these tools call.

-----

<a id="model-experience"></a>
## Model Experience

### WorkBuddy desktop bridge tools

#### What the model sees

The model sees four tools: `workbuddy_ask`, `workbuddy_models`, `workbuddy_status`, and `workbuddy_probe`. An ask result carries the output file path, character count, elapsed time, model name, source session log, and a 600-character preview; the full answer stays in the Markdown file on disk.

#### Token effect

The four tool descriptions add to the tool manifest. Each ask result is bounded to the preview plus file metadata, so answer length does not grow the conversation.

#### KV Cache effect

Tool descriptions are fixed at registration. Ask results append new text without rewriting earlier conversation, so cache reuse is unchanged.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current tool contract, not a task backlog.

- **One-shot text commands** — `workbuddy_ask` sends plain text and reads the newest answer; it cannot drive in-app multi-turn state.
- **Desktop-dependent** — every tool needs the WorkBuddy desktop client running; there is no headless fallback.
- **Probe for calibration** — after a display or UI change, run `workbuddy_probe` to confirm the path still works.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
