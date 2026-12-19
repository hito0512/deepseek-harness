---
description: "Service that injects commands into the running QwenWorkCN desktop client input box and reads the matching turn's answer back from the conversation database, with a serial queue, secret gate, and markdown output, for maintainers composing the desktop bridge."
kind: "package-reference"
---

# @deepseek-ai/dsh-qwen-core

English | [中文](README.zh.md)

## Summary

`dsh-qwen-core` provides `ctx.qwen`, a service that drives the running QwenWorkCN desktop client as a local capability: it focuses the window, pastes one command into the input box (centered home screen or bottom of an open conversation), sends it, verifies it landed in the conversation database, and reads back exactly the turn it sent. A single serial queue keeps the one input box free of concurrent commands; a secret gate rejects commands carrying credentials before anything is pasted. The answer is matched by the exact sent text plus the send timestamp and requires a completed assistant message (`finish` set or `time.completed` present) — an older session's answer can never come back as this turn's result. Empty answers raise a named error instead of returning a guess; long answers stay out of the conversation, written to disk by consumers.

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

Mount the service on a host running the QwenWorkCN desktop client on Windows, with a Python 3 on PATH (standard library only) and the app signed in. The bundled driver script ships inside the package; no third-party Python modules are needed.

### Layout on disk

All bridge-owned state lives under `$DSH_HOME/data/qwen/`:

| Path | Content |
|---|---|
| `产物/` | Markdown answers written by consumers |
| `体检/` | Probe reports, appended per run |

The desktop app owns its own state under `~/.qwenworkcn/`; answers are read from QwenWork's flash-cli conversation database `~/.qwenworkcn/.harness/flash-cli/qwenwork/qwenwork.db` (SQLite `message` / `part` tables, opened read-only). The bridge never writes or deletes it.

### The ask flow

`ask(text, model?)` enqueues the command on the single serial queue, then runs one round: bring the QwenWorkCN window to the foreground, paste the command into the input box and press Enter (the centered home input, or the bottom input when a conversation is open; the window is located by its `QwenWorkCN.exe` process because its title becomes the conversation title), then confirm in the conversation database that the user message landed (otherwise retry with the other coordinate pair). The `model` argument is reserved: the app's model catalog is stored encrypted, so the driver cannot verify or switch models today and keeps the client's current model. Each failure stage carries a named code (`WINDOW_NOT_FOUND`, `INJECT_FAILED`, `ANSWER_TIMEOUT`, `ANSWER_EMPTY`).

### Per-turn read-back safety

A turn counts only when the database holds a `role=user` message created near the send mark whose text ends with the sent text (the app prefixes user text with a host-context block); the answer is the newest completed (`finish` or `time.completed`) `role=assistant` message after it, joined from its `text` parts only (`reasoning` is excluded). Progress chunks and turns from other sessions or older asks are ignored. `tests/round-match.spec.ts` drives the bundled script against a synthetic `qwenwork.db` fixture to lock this in.

### Geometry and calibration

The driver locates the input box by fractions of the window rectangle (home `QW_INPUT_RX` / `QW_INPUT_RY`, default 0.50 / 0.52; conversation `QW_CHAT_INPUT_RX` / `QW_CHAT_INPUT_RY`, default 0.45 / 0.86), so a moved or resized window still works. Defaults were measured on a 896x803 window on the second display; `QW_PROCESS_NAME`, `QW_WINDOW_TITLE` (fallback only) and `QWENWORK_CONFIG_DIR` can be overridden through the environment. Run `qwen_probe` after changing them.

### Secrets

`assertNoSecrets` and `assertNoSecretShapes` reject commands carrying passwords, tokens, ID numbers, bank-card numbers, phone numbers, or verification codes before the window is touched.

### Compose it

```yaml
- id: qwen
  name: '@deepseek-ai/dsh-qwen-core'
- id: qwen-tools
  name: '@deepseek-ai/dsh-qwen-tools'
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
- **Match by sent text, not by recency.** The read-back accepts only the turn whose user line equals the text that was actually sent and whose send timestamp is the current one; a finished answer from an older session or a previous ask never returns.
- **Turn-end marker.** Only completed assistant messages (`finish` set or `time.completed` present) count; reasoning, progress chunks and unfinished streams are skipped.
- **Additive writes only.** Answers and reports are written under the harness home; the app's own files are read-only to the bridge.
- **Structured seams for tests.** The flow consumes a structural `Driver` interface, so the whole state machine runs against a fake desktop without starting the app.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service registration and public exports |
| [`src/store.ts`](src/store.ts) | Serial queue, ask/probe/models operations, result state |
| [`src/flow.ts`](src/flow.ts) | Ask state machine over `Driver` |
| [`src/driver.ts`](src/driver.ts) | Python driver subprocess adapter |
| [`scripts/qwen_driver.py`](scripts/qwen_driver.py) | Win32 focus/click/clipboard/keys and per-turn session-log reader |
| [`src/text.ts`](src/text.ts) | Markdown output naming and fence stripping |
| [`src/secrets.ts`](src/secrets.ts) | Secret keyword and digit-shape gates |
| [`src/errors.ts`](src/errors.ts) | `QwenError` codes |
| [`src/types.ts`](src/types.ts) | Driver surface, outcomes, and wait policy |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Tools package](../qwen-tools/README.md) — the model-facing tool family over this service.

-----

<a id="model-experience"></a>
## Model Experience

### QwenWork desktop bridge tools

#### What the model sees

The service itself constructs no model request and registers no tool. When `dsh-qwen-tools` is composed, the model sees `qwen_ask`, `qwen_status`, and `qwen_probe`. An ask result carries the output file path, character count, elapsed time, source session log, and a 600-character preview; the full answer stays in the Markdown file on disk.

#### Token effect

The service contributes no tokens by itself. The composed tools add their descriptions to the tool manifest; each ask result is bounded to the preview plus file metadata, so answer length does not grow the conversation.

#### KV Cache effect

The service contributes no request tokens and does not change cache reuse. Tool descriptions are fixed at registration; ask results append new text without rewriting earlier conversation.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current service contract, not a task backlog.

- **Windows desktop only** — the driver uses Win32 calls through ctypes and needs the QwenWorkCN desktop client running and signed in.
- **Geometry-coupled** — input and send positions follow the app's current layout; a UI redesign or an unusual display scale needs coordinate recalibration through the environment overrides.
- **No model switching** — the app's model catalog is stored encrypted, so the driver cannot list or switch models; asks keep the client's current model.
- **One-shot text commands** — the flow pastes plain text and reads the matching turn's answer; in-app multi-turn context, file uploads, and app-side session selection are out of scope in this version.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
