---
description: "Model-facing tool family over the web AI bridge: one ask tool per registered site plus list, login, probe, and image tools, with answers landing on disk as Markdown and results carrying a bounded preview, for maintainers composing free web-AI capabilities."
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-tools

English | [中文](README.zh.md)

## Summary

`dsh-webai-tools` registers the web AI tool family on `ctx.tools`: one ask tool per registered site (`webai_<site id>`), plus `webai_list`, `webai_login`, `webai_probe`, and `webai_image`. An ask sends the question through the bridge, writes the clean answer to a Markdown file under `$DSH_HOME/data/webai/产物/`, and returns the file path with a 600-character preview — long answers never enter the conversation. Ask-tool descriptions carry each site's specialty, its slowness, and the warning that secret-bearing questions are rejected before sending. Use this package to give the model one-shot access to free web AI sites without spending API tokens.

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

Mount the function plugin after the bridge and the sites package; it injects `webai`, `tools`, and `webaiSites`.

### Tools

| Tool | Purpose |
|---|---|
| `webai_<site id>` | Ask one site a plain-text question; the answer lands on disk and the result carries path + preview |
| `webai_list` | Registered sites, specialties, and current per-site state |
| `webai_login` | Open the headed login window for one site; the human passes scan-code or captcha |
| `webai_probe` | One shortest sentence per site; pass/fail with timing and a Markdown report on disk |
| `webai_image` | Save the image in a site's latest answer; direct link first, screenshot fallback |

### Configuration

`Config.sites` is an optional whitelist of site ids; when absent (or an empty array), every registered site gets its ask tool. Tool timeouts follow each site's `hardTimeoutMs` plus a 30-second headroom; `webai_login` and `webai_probe` get 330-second budgets and `webai_image` gets 60 seconds.

### Compose it

```yaml
- id: webai
  name: '@deepseek-ai/dsh-webai-core'
- id: webai-sites
  name: '@deepseek-ai/dsh-webai-sites'
- id: webai-tools
  name: '@deepseek-ai/dsh-webai-tools'
  config:
    sites: [deepseek, doubao]
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package is one registration function over the bridge service; it owns no browser state.

### Design

- **Disk is the answer's home.** `resolveTextOut` applies the shared naming rules (always Markdown, code-like suffixes preserved, timestamped names on collision) and `stripFence` removes the site's wrapping fence and courtesy sentence before the write.
- **Failures are results, not rejects.** Bridge errors surface as `isError` tool results with the error text, so a slow or logged-out site does not destabilize the conversation loop.
- **Image failure does not lose text.** When `save_image` is requested and the capture fails, the text result still returns; the image path is simply absent.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Tool registration, config schema, previews |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Core package](../webai-core/README.md) — the ask flow, waits, login, and image capture behind the tools.
- [Sites package](../webai-sites/README.md) — how each registered descriptor becomes one ask tool.

-----

<a id="model-experience"></a>
## Model Experience

### Free web-AI ask tools

#### What the model sees

The model sees one tool per registered site — the description names the site, its specialty, the slow pace, and the secret warning — plus `webai_list`, `webai_login`, `webai_probe`, and `webai_image`. Ask results carry the site id, the output file path, the character count, the elapsed seconds, the 600-character preview, and the image path when one was saved; render text states that the answer did not spend API tokens.

#### Token effect

Each registered site adds one tool description to the manifest; the shared tools add four more. Each ask result is bounded to the preview plus file metadata regardless of answer length, so reading a long answer costs one file read, not a flooded conversation.

#### KV Cache effect

Tool descriptions are fixed at registration and stable across turns; ask results append new text without rewriting earlier conversation. The `sites` config changes the manifest only at startup.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current package contract, not a task backlog.

- **One-shot text questions** — the ask tools send plain text and return a preview plus file; follow-up questions inside the same site conversation are separate asks.
- **Login and probe need a human** — `webai_login` opens a headed window and waits for the human; probe runs only against already-logged-in sites.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
