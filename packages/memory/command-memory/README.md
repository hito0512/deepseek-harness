---
description: "The human-facing /memory command family for creating domains, binding one, stamping identity, writing handoffs, checking structure, and listing domains."
kind: "package-reference"
---

# @deepseek-ai/dsh-command-memory

English | [中文](README.zh.md)

## Summary

`dsh-command-memory` gives people the `/memory` command to maintain per-domain scene memory directly in an interactive UI, without a model turn. It builds domain skeletons, binds one domain for the process, regenerates identity cards, appends handoff changes while archiving the prior version, runs structural checks, and lists what each domain is missing. Commands and their direct output stay in the UI command plane and do not enter model requests. Use it in interactive deployments with a command adapter over `ctx.sceneMemory`.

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

Mount the command with a command adapter and the `scene-memory` service.

### Command reference

| Input | Result |
|---|---|
| `/memory` | Shows usage |
| `/memory init <domain>` | Creates a domain skeleton; an existing handoff is left untouched |
| `/memory use <domain>` | Binds one domain for the process and refreshes the injection summary; warns when the §〇 is older than the freshness window |
| `/memory stamp <domain> [--session <id>] [--card <path>] [职责A/职责B/职责C]` | Regenerates `identity.json` with a fresh sha256 fingerprint; with `--card` it also stamps the navigation card's content hash |
| `/memory 交接 [--force] <文本>` | Appends a change to the bound domain's §〇 and archives the previous handoff; a stale §〇 requires `--force` |
| `/memory notify <文本>` | Posts one entry to the shared cross-domain notice board |
| `/memory map` | Renders the aggregate identity index across domains |
| `/memory check [<domain>|--all]` | Runs the structural check on one domain or all of them; `problem` findings fail, `warn` findings only report |
| `/memory rotate [--go] [--new-session <id>] [--force]` | Dry-runs the session-rotation plan by default; with `--go --new-session <id>` it migrates the domain binding, re-stamps the identity card, and reports the self-check |
| `/memory list` | Lists each domain with its missing required files |
| `/memory todo add <text>` | Registers one todo line on the shared todo board |
| `/memory todo done <id>` / `todo archive <id>` | Marks a todo completed or archives it; the line is kept |
| `/memory todo list` | Lists open todos |
| `/memory index set <path> <活|常备|留档|待清> [note]` | Upserts one document on the master index |
| `/memory index list` | Lists the master index |
| `/memory health` | Shows the latest health report |
| `/memory dispatch <domain> <text>` | Dispatches a task order to another domain (four-part text, ≤200 chars); lands in the recipient's inbox and the ledger |
| `/memory ack <hash> <text>` | Sends the receipt back as the recipient (only from the recipient's bound domain) |
| `/memory close <hash> <text>` | Closes the thread as the sender; at most one closing line per thread |
| `/memory inbox [<domain>]` | Renders a domain's inbox (dispatches to it, receipts it sent, acknowledgements it received) |
| `/memory ledger` | Shows the two-list ledger: sent-but-unacked and waiting-for-my-reply |
| `/memory rules add <text> --why <reason> --source <source>` | Files a rule proposal in the pending-confirmation list; only owner sources take effect immediately |
| `/memory rules confirm <id> [quote]` / `rules reject <id> [reason]` | Owner decision: promotes a pending proposal to a rule, or rejects it with a reason |
| `/memory rules list` | Lists pending, ruled, and rejected proposals |
| `/memory rings` | Runs the nine-ring message-chain self-check and reports the first broken ring |
| `/memory triage [--save]` | Sweeps four sources and prints the owned/orphan lists; `--save` persists them to `_shared/分诊单.md` |

### Input grammar

Sub-command words are matched case-insensitively. `init`, `use`, and `stamp` take one domain id as their first word; `stamp` treats a following slash-separated list as duties and accepts `--session <id>` / `--card <path>` flags. `交接` takes the remaining text verbatim and accepts a leading `--force`. `check` takes an optional domain id or `--all`, and a bare `check` checks every domain. `todo`, `index`, `dispatch`, `ack`, `close`, `inbox`, `rules`, `rings`, and `triage` take an action or target word after the sub-command; `dispatch`, `ack`, `close`, and `rules add` act as the bound domain of the invoking session. A `rules add` flag value runs to the next flag, so it may contain spaces. Unrecognized sub-commands and missing required arguments return a direct error with the usage line.

### Compose it

```yaml
- id: commands
  name: '@deepseek-ai/dsh-commands'
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
- id: command-memory
  name: '@deepseek-ai/dsh-command-memory'
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The command is a thin adapter: it parses a closed command union and calls the store that owns persistence.

### Design

- **Grammar, not free text.** Only the listed sub-commands are recognized; other input is a direct error.
- **Store errors become stable messages.** `SceneMemoryError` codes are rendered into direct command errors; unexpected failures still fail dispatch.
- **Handoff writes stay additive.** The store archives the prior handoff before a `交接` write, and no command path deletes a record.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Command grammar, dispatch, and registration |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Store package](../scene-memory/README.md) — the domain the command mutates.
- [Commands service](../../interaction/commands/README.md) — the registry contract.

-----

<a id="model-experience"></a>
## Model Experience

### Human memory control

#### What the model sees

The slash input, store mutations, and direct status or error output are absent from model requests; presentation text is never logged as a model message. A `use` or `交接` command refreshes the store's summary projection, which a separately composed context package may surface in a later system prompt. The command itself adds no Session event.

#### Token effect

Running any `/memory` command and receiving its direct output adds no model tokens. A later system prompt may reflect a changed summary when the context package is composed, subject to that package's bounded section.

#### KV Cache effect

Command discovery, mutations, and direct output do not affect the cache. A changed bound domain or §〇 changes the injected section's text through the context package, which can invalidate reuse of a previously cached prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe when the command is not the right tool, not a task backlog.

- **Web command adapter only** — headless, ACP, and JSON-RPC adapters without a command registry do not consume this command.
- **Plain-text input only** — the command registry offers no modal form; `stamp` duties are a slash-separated inline list.
- **One bound domain per process** — `交接` writes to the single bound domain; there is no per-session domain switch.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
