---
description: "Service that injects commands into the running WorkBuddy desktop client input box and reads answers back from session logs, with a serial queue, secret gate, model selection, and markdown output, for maintainers composing the desktop bridge."
kind: "package-reference"
---

# @deepseek-ai/dsh-workbuddy-core

English | [中文](README.zh.md)

## Summary

`dsh-workbuddy-core` provides `ctx.workbuddy`, a service that drives the running WorkBuddy desktop client as a local capability: it focuses the window, pastes one command into the input box, sends it, and reads the finished answer back from the app's session log. A single serial queue keeps the one input box free of concurrent commands; a secret gate rejects commands carrying credentials before anything is pasted. An optional model name switches the app's model before the ask. Empty answers raise a named error instead of returning a guess; long answers stay out of the conversation, written to disk by consumers.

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

Mount the service on a host running the WorkBuddy desktop client on Windows, with a Python 3 on PATH (standard library only) and the app signed in. The bundled driver script ships inside the package; no third-party Python modules are needed.

### Layout on disk

All bridge-owned state lives under `$DSH_HOME/data/workbuddy/`:

| Path | Content |
|---|---|
| `产物/` | Markdown answers written by consumers |
| `体检/` | Probe reports, appended per run |

The desktop app owns its own state under `~/.workbuddy/`, including `models.json` (model list) and `projects/<slug>/<session>.jsonl` (the session logs answers are read from). The bridge only reads these; it never writes or deletes them.

### The ask flow

`ask(text, model?)` enqueues the command on the single serial queue, then runs one round: bring the WorkBuddy window to the foreground, optionally switch the model, paste the command into the input box and press Enter, and poll the session logs for the first completed assistant answer dated after the send. An answer newer than the send mark and non-empty is returned with its model name and source log; an empty result raises `ANSWER_EMPTY`. Each failure stage carries a named code (`WINDOW_NOT_FOUND`, `MODEL_NOT_FOUND`, `INJECT_FAILED`, `ANSWER_TIMEOUT`).

### Geometry and calibration

The driver locates the input box, model menu, and send action by fractions of the WorkBuddy window rectangle, so a moved or resized window still works. Defaults were measured on a 2560x1440 / 125% display; other setups can override `WB_INPUT_RX`, `WB_INPUT_RY`, `WB_MODEL_RX`, `WB_MODEL_RY`, `WB_SEND_RX`, and `WB_SEND_RY` through the environment. Run `workbuddy_probe` after changing them.

### Secrets

`assertNoSecrets` and `assertNoSecretShapes` reject commands carrying passwords, tokens, ID numbers, bank-card numbers, phone numbers, or verification codes before the window is touched.

### Compose it

```yaml
- id: workbuddy
  name: '@deepseek-ai/dsh-workbuddy-core'
- id: workbuddy-tools
  name: '@deepseek-ai/dsh-workbuddy-tools'
```

The tools package registers the model-facing tool family over this service.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The store owns the serial queue, the ask state machine, and the result state. Pure functions — markdown naming, fence stripping, and secret shapes — live in their own modules and take no service state.

### Design

- **One window, one queue.** The desktop input box cannot take concurrent commands, so every ask and probe chains on a single promise.
- **Baseline by timestamp.** Answers are selected only when their session-log entry is newer than the send mark, so a previous answer is never returned.
- **Additive writes only.** Answers and reports are written under the harness home; the app's own files are read-only to the bridge.
- **Structured seams for tests.** The flow consumes a structural `Driver` interface, so the whole state machine runs against a fake desktop without starting the app.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service registration and public exports |
| [`src/store.ts`](src/store.ts) | Serial queue, ask/probe/models operations, result state |
| [`src/flow.ts`](src/flow.ts) | Ask state machine over `Driver` |
| [`src/driver.ts`](src/driver.ts) | Python driver subprocess adapter |
| [`scripts/wb_driver.py`](scripts/wb_driver.py) | Win32 focus/click/clipboard/keys and session-log reader |
| [`src/text.ts`](src/text.ts) | Markdown output naming and fence stripping |
| [`src/secrets.ts`](src/secrets.ts) | Secret keyword and digit-shape gates |
| [`src/errors.ts`](src/errors.ts) | `WorkBuddyError` codes |
| [`src/types.ts`](src/types.ts) | Driver surface, outcomes, and wait policy |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Tools package](../workbuddy-tools/README.md) — the model-facing tool family over this service.

-----

<a id="model-experience"></a>
## Model Experience

### WorkBuddy desktop bridge tools

#### What the model sees

The service itself constructs no model request and registers no tool. When `dsh-workbuddy-tools` is composed, the model sees `workbuddy_ask`, `workbuddy_models`, `workbuddy_status`, and `workbuddy_probe`. An ask result carries the output file path, character count, elapsed time, model name, source session log, and a 600-character preview; the full answer stays in the Markdown file on disk.

#### Token effect

The service contributes no tokens by itself. The composed tools add their descriptions to the tool manifest; each ask result is bounded to the preview plus file metadata, so answer length does not grow the conversation.

#### KV Cache effect

The service contributes no request tokens and does not change cache reuse. Tool descriptions are fixed at registration; ask results append new text without rewriting earlier conversation.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current service contract, not a task backlog.

- **Windows desktop only** — the driver uses Win32 calls through ctypes and needs the WorkBuddy desktop client running and signed in.
- **Geometry-coupled** — input and menu positions follow the app's current layout; a UI redesign or an unusual display scale needs coordinate recalibration through the environment overrides.
- **One-shot text commands** — the flow pastes plain text and reads the newest completed answer; in-app multi-turn context, file uploads, and app-side session selection are out of scope in this version.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
