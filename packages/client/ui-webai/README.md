---
description: "Web model-menu entry for web AI sign-in: list registered sites, open the headed login window per site, for maintainers composing the Web client."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-webai

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-webai` adds one entry to the composer's model menu: a "Web AI sign-in" pane listing the registered web AI sites. Choosing a site calls `ctx.remote.webai.login(siteId)`, which opens that site's headed Edge window for a human to sign in. The entry never changes the model selection, and per-site login profiles are reused by later headless asks. Use this package in Web profiles that compose the web AI bridge.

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

Mount the browser plugin alongside `ui-model-selection` and the typed remotes; the Host side needs `dsh-webai-remote`.

### Model-menu entry

The entry appears in `conversation.input.model.options` and opens a keyed pane in `conversation.input.model.pane`. Each row shows the site's name and specialty with a sign-in button; progress, success time, and errors stay in the pane and are also reported through the menu's toast.

### Compose it

```yaml
- id: ui-model-selection
  name: '@deepseek-ai/dsh-client-ui-model-selection'
- id: ui-webai
  name: '@deepseek-ai/dsh-client-ui-webai'
```

Sign-in itself runs on the Host. The human completes scan-code or captcha in the opened Edge window.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin registers locale dictionaries and two slot contributions. It holds a small snapshot store for the site list and calls the typed remote for login.

### Design

- **No model mutation** — the entry only opens a pane; `ModelSelection` is untouched.
- **Structured RPC results** — the login result carries timing and error text, and failures surface through the menu's own failure channel.

### Source map

| File | Role |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | Browser entry and exports |
| [`src/client/mount.ts`](src/client/mount.ts) | Locale dictionaries and slot registration |
| [`src/client/WebAiToggle.tsx`](src/client/WebAiToggle.tsx) | Model-menu entry button |
| [`src/client/WebAiPane.tsx`](src/client/WebAiPane.tsx) | Site list and sign-in rows |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Host RPC package](../../webai/webai-remote/README.md) — the `ctx.remote.webai` service behind the pane.
- [Model selection package](../ui-model-selection/README.md) — the menu slots this plugin extends.

-----

<a id="model-experience"></a>
## Model Experience

### Web sign-in entry

#### What the model sees

The model sees no new tool or prompt text from this package. The entry is a human-facing control in the model menu that calls `ctx.remote.webai.login(siteId)`; the model's tool catalog and system prompt are unchanged.

#### Token effect

The package contributes no tokens. It renders a fixed menu entry and a site list fetched from the Host.

#### KV Cache effect

The package contributes no request tokens and does not change cache reuse. Menu state lives in the browser and never enters conversation content.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current UI contract, not a task backlog.

- **Web only** — the plugin declares `platform: web` and is composed only into Web profiles.
- **Human sign-in** — the pane opens the Host's headed window; scan-code and captcha are completed by the human.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
