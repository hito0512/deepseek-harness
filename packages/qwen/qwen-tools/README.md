---
description: "Model-facing tools over the QwenWork desktop bridge: ask, status, and probe, with answers landing on disk as Markdown and results carrying a bounded preview, for maintainers composing the desktop bridge."
kind: "package-reference"
---

# @deepseek-ai/dsh-qwen-tools

English | [中文](README.zh.md)

## Summary

`dsh-qwen-tools` registers three tools on `ctx.tools` over the QwenWork desktop bridge: `qwen_ask` injects a command and reads back exactly the turn it sent, `qwen_status` reports bridge state, and `qwen_probe` checks the injection and per-turn read-back path. An ask writes the clean answer to a timestamped Markdown file under `$DSH_HOME/data/qwen/产物/` and returns the path with a 600-character preview, so long answers never enter the conversation. The ask description warns that secret-bearing commands are rejected before injection, and that the answer is always the fresh turn — never an older session's.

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

Mount the function plugin after the bridge; it injects `qwen` and `tools`.

### Tools

| Tool | Purpose |
|---|---|
| `qwen_ask` | Inject one command; the matching turn's answer lands on disk and the result carries path + preview |
| `qwen_status` | Bridge busy/idle state, last answer's session log and size, last error |
| `qwen_probe` | One shortest command; pass/fail with timing and a Markdown report on disk |

### Configuration

No configuration. All tuning lives in the bridge service (Python path, hard timeout, reserved default model).

### Compose it

```yaml
- id: qwen
  name: '@deepseek-ai/dsh-qwen-core'
- id: qwen-tools
  name: '@deepseek-ai/dsh-qwen-tools'
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

Each tool is a `defineTool` registration. The ask tool calls `store.ask`, writes the answer through `resolveTextOut` and `stripFence`, and returns bounded metadata rather than the full text.

### Design

- **Bounded results.** The tool result carries a 600-character preview plus the output file path; the full answer goes to disk, so answer length never floods the conversation.
- **Fresh-turn guarantee.** The read-back matches the sent text, so the tool result always reflects this round's answer.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Tool family registration over the bridge |
| [`src/constants.ts`](src/constants.ts) | Preview bound and tool timeout headroom |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Core service](../qwen-core/README.md) — the bridge service these tools call into.

-----

<a id="model-experience"></a>
## Model Experience

### QwenWork bridge tools

#### What the model sees

The model sees `qwen_ask`, `qwen_status`, and `qwen_probe`. An ask result carries the output file path, character count, elapsed time, source session log, and a 600-character preview. The description warns against sending secrets and explains the reserved `model` parameter.

#### Token effect

The three descriptions enter the tool manifest; each ask result is bounded to the preview plus file metadata, so answer length does not grow the conversation.

#### KV Cache effect

Tool descriptions are fixed at registration; ask results append new text without rewriting earlier conversation.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current tool contract, not a task backlog.

- **No model listing or switching** — the app's model catalog is encrypted, so there is no `qwen_models` tool and the ask keeps the client's current model.
- **One-shot text** — the tools inject plain text only; file uploads and in-app session selection are out of scope.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
