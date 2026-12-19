---
description: "Registers the five web AI sites as selectable models in the llm catalog; a selected site routes each ask through the web bridge and streams the answer back."
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-provider

English | [中文](README.zh.md)

## Summary

This package puts the five web AI sites into the model catalog as selectable models. Selecting one — for example 豆包（网页版）— routes each conversation turn through the web AI bridge: the last user message goes to the site's own input box and the site's answer streams back as the model reply. No API tokens are spent on the answer, and the bridge's secret gate, per-site serial queue, and wait policy all still apply.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>

## Use this package

Nothing to configure. When the `webai` group is mounted, the model catalog gains a 网页版 AI group with one entry per site. Selecting a site in the model picker switches the conversation to it; switching back to a normal model works as usual.

Compose it in `cordis.patch.yml`:

```yaml
- id: webai-provider
  name: '@deepseek-ai/dsh-webai-provider'
```

<a id="understand-the-implementation"></a>

## Understand the implementation

The adapter registers provider route `webai` on `ctx.llm`. `listModels` maps the registered site descriptors to model entries; `stream` takes the trailing user message, calls `ctx.webai.ask(siteId, text)`, and yields the answer as text chunks. History before the last user turn is not replayed to the site — the site keeps its own conversation context on the persistent profile.

| File | Role |
| --- | --- |
| `src/index.ts` | Plugin entry, adapter, and last-question extraction |
| `tests/provider.spec.ts` | Catalog shape, streaming, empty-question guard |

<a id="model-experience"></a>

## Model Experience

### Answering through a selected web site

#### What the model sees

The harness system prompt and tool schemas in the request are not used — the site receives only the question text (`lastUserText` over `options.messages`). No tool call ever reaches the harness loop from a web AI site.

#### Token effect

The answer consumes zero API tokens; the request never reaches a model API. Harness-side session storage of the answer is unchanged.

#### KV Cache effect

Nothing is cached for the site conversation — each ask is a one-shot to the web bridge. The persistent site profile carries the site's own context.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The site's web session carries the conversation context, not the harness session; switching models mid-conversation orphans the site's thread.
- Answers arrive only after the site finishes; there is no true token streaming.

<a id="dev-note"></a>

### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The adapter yields fixed 160-character chunks; empty questions throw `SITE_INVALID` before any browser work. Registration requires `webaiSites` so sites exist before `listModels` runs.
</details>
