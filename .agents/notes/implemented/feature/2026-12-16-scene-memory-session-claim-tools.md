# Agent Note: Scene-memory session claim tools

Status: implemented

English | [中文](2026-12-16-scene-memory-session-claim-tools.zh.md)

## Problem

The scene-memory packages require shell commands before any domain attaches to a session: `/memory init` to create a skeleton, `/memory stamp --session` to bind an identity card, `/memory use` to bind the process. The user cannot be expected to remember this sequence per session; the workbench deployment this skeleton came from had the model claim its identity by itself at conversation start.

## Decision

`@deepseek-ai/dsh-tool-memory` adds two model tools and one system-prompt section, mounted by the `dsh-base` bundle.

`memory_claim` takes no parameters. It calls `SceneMemoryStore.claimBySession(sessionId)`, which returns the already-bound domain unchanged, otherwise binds the first domain whose identity card carries the caller's session id (`exec.agent.id`, the same session identity workbench deployments expose as `$env:DSH_SESSION_ID`), and stamps a `claim` row into the audit log. A claim returns the identity card (title, duties, boundaries) and the full §〇 handoff; the miss path returns the domain list and identity index so the model reports the options instead of guessing ownership. The binding refreshes the summary projection, so the `context-memory` injection section carries the domain from the same turn.

`memory_setup` creates a domain in one call for a user who asks for a new scene: `initialize` (which never touches an existing handoff), `stamp` with the current session id, and `useDomain`. Supplied duties require at least three entries — the structural check treats fewer as a problem; omitted duties become flagged placeholder text.

The fixed guidance section tells the model to claim in the opening turn, to use `memory_setup` only on an explicit request, and to report the domain list on a miss.

## Alternatives considered

**Session-level binding in the store.** The store contract binds one domain per process, which multi-panel deployments with concurrent sessions would need changed. That rework touches `useDomain`, the persisted marker, and the injection projection, so it is deferred until that deployment shape lands on this harness; the limitation is recorded in the tool package README.

**Bind automatically in the injection layer.** A binding without an explicit tool call would leave no claim evidence in the session log and could not ask the user on a miss.

## Consequences

A user opens a session and the model attaches to its domain with zero commands, provided the domain's identity card was stamped with that session id. Domains stamped without a session still require `/memory use`. One harness process still shares one bound domain across its sessions, so concurrent multi-session deployments can cross-bind until session-level binding lands. `memory_setup` restamps identity cards on existing domains, which is by design: the card is tool-generated, and hand edits fail validation anyway.
