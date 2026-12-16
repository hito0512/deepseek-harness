---
description: "Injection-layer section that carries a bounded, synchronously readable §〇 handoff summary of the bound scene-memory domain into the system prompt."
kind: "package-reference"
---

# @deepseek-ai/dsh-context-memory

English | [中文](README.zh.md)

## Summary

`dsh-context-memory` registers one system-prompt section that carries the short §〇 handoff summary of the currently bound scene-memory domain. The text is read synchronously from the store's summary projection on every assembly, stays within a fixed byte budget, and names only the current next steps and blockers; full handoffs remain behind `/memory`. The section is stable and contributes nothing when no domain is bound. Use it with `scene-memory` when a durable handoff should stay visible to the model without loading the full memory into every request.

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

Mount the plugin alongside the `scene-memory` service and the system-prompt registry.

### Section content

The section name is `context:scene-memory`. When a domain is bound, the text names that domain and lists its next steps and blockers from §〇. It is bounded to 512 bytes and marks truncation when the budget is exceeded. With no bound domain the section contributes empty text.

### Refresh behavior

The plugin calls `refreshSummary` once at startup so a domain bound in an earlier process is visible before the first write path. Handoff writes to the bound domain refresh the projection immediately; the section reads the projection at assembly time without filesystem I/O.

### Compose it

```yaml
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
- id: context-memory
  name: '@deepseek-ai/dsh-context-memory'
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin is a consumer of two seams: the store owns the data and projection, and the system-prompt registry owns section admission.

### Design

- **Synchronous read.** `systemPrompt.section` text is a synchronous callback, so it reads the store's in-memory projection rather than awaiting disk.
- **Stable name, short text.** A fixed section name and a bounded summary keep the injection cost predictable.
- **No direct I/O.** The plugin never touches the filesystem; all reads go through `ctx.sceneMemory`.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Section registration, summary rendering, and startup refresh |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Store package](../scene-memory/README.md) — the summary projection this section reads.
- [System prompt service](../../core/system-prompt/README.md) — section registration and admission.

-----

<a id="model-experience"></a>
## Model Experience

### Scene-memory handoff section

#### What the model sees

The model sees one system-prompt section named by a stable source, containing the bound domain id and a bounded list of its current next steps and blockers. The text is capped at 512 bytes; an over-budget summary is truncated and marked. With no bound domain the section is empty.

##### Verbatim text for this field, when needed

```markdown
场景记忆域 <domain>：
下一步：<step>
卡点：<blocker>
```

#### Token effect

The section adds a fixed, bounded prefix on every assembly while a domain is bound. Its length grows with the current next steps and blockers up to the 512-byte cap, and is zero when no domain is bound. No tool declarations are added.

#### KV Cache effect

The section keeps a stable name and a stable prefix while the bound domain and its §〇 next steps and blockers are unchanged. Binding a different domain, changing §〇, or disposing the plugin replaces or retires the section text, which can invalidate reuse of an earlier cached prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current section contract, not a task backlog.

- **One domain per process** — the section reflects the single domain bound for the harness process; it cannot show several domains at once.
- **Projection freshness** — the section reads a synchronous projection; changes made outside `ctx.sceneMemory` are not reflected until `refreshSummary` runs.
- **No full handoff** — only next steps and blockers are injected; full handoffs require the `/memory` command.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
