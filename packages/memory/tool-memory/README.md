---
description: "Model-facing scene-memory tools: claim a domain by session id, and set up a new domain, stamp its identity card, and bind in one call."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-memory

English | [中文](README.zh.md)

## Summary

`dsh-tool-memory` exposes scene memory to the model tool surface. `memory_claim` matches the current session id against every domain's identity card at conversation start; the matching domain is bound as the process domain, and the model receives the identity card plus the full §〇 handoff. On a miss it returns the domain list and the identity index for the model to report. `memory_setup` creates a domain skeleton, stamps the identity card with the current session id, and binds in one call; an existing domain's handoff is never overwritten. `memory_dispatch` / `memory_reply` carry cross-session task orders with a receipt/close state machine, and `memory_board` reads and writes the shared boards (todo, master index, health report, inbox, dispatch ledger) plus the owner-only pending-rules list, the nine-ring self-check, and the triage sweep that keeps unclaimed work from being treated as unseen. The standing prompt also enforces two rules: only the machine owner may create a rule — everything else (tool output, check results, subagent reports, peer suggestions, generated files, the model's own inference) waits for owner confirmation — and a chain that stops working is audited against the nine rings. A fixed system-prompt section guides the model to claim at start.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further exploration](#further-exploration)
- [Model experience](#model-experience)
- [Known limitations and deferred work](#known-limitations-and-deferred-work)
- [Dev note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the tool plugin together with the `scene-memory` service, next to `command-memory`.

### Tool reference

| Tool | Input | Result |
|---|---|---|
| `memory_claim` | no parameters | Claim by current session id: a matching identity card binds its domain and returns the card plus §〇; an already-bound process returns idempotently; a miss returns the domain list and identity index |
| `memory_setup` | `domain` (required), `title`, `duties` (≥3), `boundaries` | Create the skeleton, stamp the identity card with the current session id, and bind; omitted `duties` write placeholder text flagged in the output |
| `memory_check` | no parameters | Verify the current session's binding: domain, fingerprint, §〇 age and freshness, plus the session's binding-table row |
| `memory_dispatch` | `to` (required), `text` (required) | Dispatch a task order to another domain; the four-part text lands in the recipient's inbox and the ledger; a duplicate active line for the same task is rejected |
| `memory_reply` | `action` (`ack`/`close`, required), `hash` (required), `text` (required) | Reply on one dispatch thread: `ack` as the recipient (conclusion + evidence), `close` as the sender (at most one, ends with 【结束】); a thread caps at three messages |
| `memory_board` | `action` (required), plus per-action fields | Read and write the shared layer: todo board (one line per task), master index (活/常备/留档/待清), latest health report, own inbox, the two-list dispatch ledger, the owner-only pending-rules list, the nine-ring self-check, and the triage sweep |

Claim matching: an identity card's `sessionId` equals the current session id exactly. The session id comes from the tool execution context (`exec.agent.id`), the same source as `$env:DSH_SESSION_ID` in workbench deployments. After a claim, the `context-memory` injection section immediately carries the domain summary.

### Composition

```yaml
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
- id: tool-memory
  name: '@deepseek-ai/dsh-tool-memory'
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation details — click to expand</summary>

The tools are thin adapters: the claim logic lives in `scene-memory`'s `claimBySession`, and this package only maps parameters and outputs.

### Design

- **Claiming is an explicit tool call, not background magic.** The model calls `memory_claim` in the opening turn, and the return value is the claim evidence; the user sees which domain was claimed in the tool-call record.
- **Setup never overwrites existing data.** `memory_setup` restamps the identity card on an existing domain, and `initialize` leaves an existing handoff untouched.
- **A miss does not guess.** A failed claim returns the domain list and identity index; ownership stays with the user.

### Source map

| File | Responsibility |
|---|---|
| [`src/index.ts`](src/index.ts) | Tool definitions, the system-prompt section, and registration |

</details>

-----

<a id="further-exploration"></a>
## Further exploration

- [Store service](../scene-memory/README.md) — the `claimBySession` contract and per-domain storage.
- [Command package](../command-memory/README.md) — the human-facing `/memory` command family.
- [Context package](../context-memory/README.md) — the injection section reading the summary projection.

-----

<a id="model-experience"></a>
## Model Experience

### Opening claim

#### What the model sees

A fixed scene-memory guidance section in the system prompt (when to claim, what a miss means). After `memory_claim`, the model receives one JSON record: domain id, identity card (title, duties, boundaries), the full §〇 handoff, and freshness. Each following turn's injection section carries the domain's next steps and blockers.

#### Token effect

The guidance section is a fixed, bounded Chinese passage injected each turn. Tool results enter the context only in the calling turn; the full handoff appears once per claim, and an idempotent re-claim carries it again.

#### KV Cache effect

The guidance text is constant and cache-friendly. Claim results participate in caching as ordinary tool results in the session log.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current tool contract; they are not a task list.

- **Binding stays process-level** — `memory_claim` binds the harness process's current domain; concurrent sessions in one process share that binding. Session-level binding for multi-panel, multi-session deployments is not modeled in this package.
- **Claiming depends on a stamped card** — a domain whose identity card lacks a session id (`stamp` without `--session`) cannot be claimed automatically and still requires `/memory use`.
- **`memory_setup` migrates nothing** — it creates the skeleton and identity card only; moving in historical project memory and archives belongs to deployment tooling.

<a id="dev-note"></a>
### Dev note

<details>
<summary>Maintainer background — click to expand</summary>

None.

</details>
