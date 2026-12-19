---
description: "Web header icons for web AI sign-in: one site icon at the page's top right with login, login-state probe, and sign-out, for maintainers composing the Web client."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-webai

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-webai` puts one icon per registered site in the page's top-right header seat. A signed-out icon calls `ctx.remote.webai.login(siteId)` to open that site's headed Edge window; `loginState(siteId)` self-checks the result before a green dot appears. A signed-in icon opens a small menu with `ctx.remote.webai.logout(siteId)`. The icons never change model selection, and per-site profiles are reused by later headless asks.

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

Mount the browser plugin alongside `ui-conversation` and the typed remotes; the Host side needs `dsh-webai-remote`.

### Header icons

Each site contributes one glyph button to `conversation.header.trailing`, available in ordinary Sessions and in scene mode. The seat flows in the header grid's last column beside the Session title row, so the icons never overlap the title, utilities, More menu, or right-sidebar opener. Page load probes every site with `loginState(siteId)`; the green dot appears only when that check passes. Signing in opens a headed window, re-checks the state, and shows a localized error on failure or timeout. Signing out calls `logout(siteId)` and clears just that site's dot.

### Compose it

```yaml
- id: ui-webai
  name: '@deepseek-ai/dsh-client-ui-webai'
```

Sign-in itself runs on the Host. The human completes scan-code or captcha in the opened Edge window.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin registers locale dictionaries and one header slot contribution. The component owns the site rows and calls typed remotes for probing, login, and logout.

### Design

- **No model mutation** — the icons only drive web AI sign-in; `ModelSelection` is untouched.
- **Probe-gated dot** — the green dot follows `loginState(siteId)`, never the raw login promise.
- **Structured RPC results** — login and logout return timing or error text, and failures surface as an inline alert.

### Source map

| File | Role |
|---|---|
| [`src/client/index.ts`](src/client/index.ts) | Browser entry and exports |
| [`src/client/mount.ts`](src/client/mount.ts) | Locale dictionaries and slot registration |
| [`src/client/WebAiHeader.tsx`](src/client/WebAiHeader.tsx) | Site icons, green dots, and sign-out menu |
| [`src/client/WebAiHeader.module.css`](src/client/WebAiHeader.module.css) | Icon, dot, menu, and alert styles |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Host RPC package](../../webai/webai-remote/README.md) — the `ctx.remote.webai` service behind the icons.
- [Conversation package](../ui-conversation/README.md) — the header slot this plugin occupies.

-----

<a id="model-experience"></a>
## Model Experience

### Web sign-in entry

#### What the model sees

The model sees no new tool or prompt text from this package. The header icons are human-facing controls that call `ctx.remote.webai.login(siteId)` and `ctx.remote.webai.logout(siteId)`; the model's tool catalog and system prompt are unchanged.

#### Token effect

The package contributes no tokens. It renders header icons from the site list fetched from the Host.

#### KV Cache effect

The package contributes no request tokens and does not change cache reuse. Icon and green-dot state lives in the browser and never enters conversation content.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current UI contract, not a task backlog.

- **Web only** — the plugin declares `platform: web` and is composed only into Web profiles.
- **Human sign-in** — the icon opens the Host's headed window; scan-code and captcha are completed by the human.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
