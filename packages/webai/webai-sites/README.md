---
description: "Built-in site descriptors for the web AI bridge — DeepSeek, Doubao, Tongyi, ChatGLM, and Kimi web versions, with per-site URLs, selectors, and wait policies, for maintainers adding or calibrating sites."
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-sites

English | [中文](README.zh.md)

## Summary

`dsh-webai-sites` registers the built-in web AI site descriptors on `ctx.webai` and publishes the `webaiSites` availability marker. Each descriptor is a plain object carrying the site's id, name, entry URL, specialty description, login predicate, input-box selector, send step, answer-area selector, and wait policy. The ask flow, queues, and login handling live once in `dsh-webai-core`; adding a site means adding one descriptor file and one line in the registration list.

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

Mount the function plugin after the bridge service; it takes no configuration of its own.

### Built-in sites

| Site id | Name | Specialty noted in the tool description |
|---|---|---|
| `deepseek` | DeepSeek 网页版 | General reasoning and long answers |
| `doubao` | 豆包网页版 | Chinese daily-life answers; long thinking period |
| `tongyi` | 通义千问网页版 | Qwen web chat |
| `chatglm` | ChatGLM 网页版 | Zhipu web chat |
| `kimi` | Kimi 网页版 | Long-context reading |

### Adding a site

Copy `src/template.ts` (105 lines, five TODO comments, three discipline notes), fill in the site's URL, selectors, and wait policy, then add one import and one entry to `BUILTIN_SITES` in `src/index.ts`. Everything else — queues, waits, secrets, markdown output — comes from the core package unchanged.

### Calibration

Initial selectors come from the source project and are verified on the real machine by `webai_probe`: one shortest sentence per site, per-site pass/fail with error text, one Markdown report per run. When a site changes its DOM, recalibrate that site's `inputSel` / `send` / `answerSel` and re-run probe.

### Compose it

```yaml
- id: webai
  name: '@deepseek-ai/dsh-webai-core'
- id: webai-sites
  name: '@deepseek-ai/dsh-webai-sites'
```

The plugin injects `webai`, registers every descriptor, and provides `webaiSites: true` so downstream tool plugins can depend on a non-empty registry.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package is data plus one registration function; it owns no browser state and no flow logic.

### Design

- **Descriptors as data.** A site is a `SiteDescriptor` object; the core validates each one at `registerSite` and rejects malformed descriptors with a named error.
- **Wait policies from measured behavior.** Doubao declares `firstTokenMs: 90_000` and `hardTimeoutMs: 240_000` because its thinking period keeps the page still for 45–60 s with a uniform 20 s wait returning the question echo; other sites use the core defaults.
- **Marker over ordering hacks.** `ctx.provide('webaiSites', true)` lets the tools package declare `webaiSites` in its `inject` instead of guessing plugin order.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Registration and the `webaiSites` marker |
| [`src/template.ts`](src/template.ts) | The site template with TODO comments |
| [`src/deepseek.ts`](src/deepseek.ts) … | One descriptor file per site |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Core package](../webai-core/README.md) — the ask flow, waits, and login handling the descriptors feed into.
- [Tools package](../webai-tools/README.md) — how each descriptor becomes one model tool.

-----

<a id="model-experience"></a>
## Model Experience

### Per-site ask tools

#### What the model sees

The package itself constructs no model request. When the tools package is composed, each descriptor's `name`, `description` (the site's specialty), and `wait.hardTimeoutMs` (the tool budget) shape one `webai_<site id>` tool in the tool manifest.

#### Token effect

The package contributes no tokens by itself. Each registered site adds one tool description to the manifest; `Config.sites` on the tools package trims the set.

#### KV Cache effect

The package contributes no request tokens and does not change cache reuse. Descriptors are registered once at startup; recalibrating a selector changes tool behavior without changing tool descriptions.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current package contract, not a task backlog.

- **Initial selectors await machine calibration** — descriptor selectors were written from the source project and verified only through unit tests with fake pages; the first real-machine probe run confirms or corrects them.
- **Five fixed sites** — the built-in list covers the five source-project sites; more sites follow the one-file-one-line path.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
