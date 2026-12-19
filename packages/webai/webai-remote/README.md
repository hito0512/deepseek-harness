---
description: "Host RPC over the web AI bridge: list sites, probe login state, open the headed login window, and clear one site's local sign-in, for maintainers composing the Web header icons."
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-remote

English | [中文](README.zh.md)

## Summary

`dsh-webai-remote` exposes four Host RPC methods over `ctx.webai` for the Web header icons: `sites()` lists registered sites, `loginState(siteId)` probes one site's profile, `login(siteId)` opens its headed Edge window, and owner-only `logout(siteId)` clears that site's local profile and cached login state. The browser flow stays in `dsh-webai-core`; this service projects those operations and returns structured status, timing, and error text.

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

Mount the Host service after the bridge; the browser side calls it through `ctx.remote.webai`.

### RPC surface

| Method | Result | Purpose |
|---|---|---|
| `sites()` | `{ id, name, description, loggedIn }[]` | Registered sites in registration order |
| `loginState(siteId)` | `boolean` | Probe one site's stored login state |
| `login(siteId)` | `{ ok, elapsedMs, error }` | Open the headed login window and wait for the descriptor's logged-in predicate |
| `logout(siteId)` | `{ ok, error }` | Owner-only: clear one site's profile and cached login state |

`login` resolves when login completes or the bridge's `loginTimeoutMs` expires. `logout` refuses non-owner callers with `webai/owner-only` and leaves every other site untouched. Scan-code and captcha are entered by the human in the window; there is no headless login path.

### Compose it

```yaml
- id: webai
  name: '@deepseek-ai/dsh-webai-core'
- id: webai-sites
  name: '@deepseek-ai/dsh-webai-sites'
- id: webai-remote
  name: '@deepseek-ai/dsh-webai-remote'
```

The generated `./remote` contribution is mounted by `dsh-api-remotes`, so a Web client gets `ctx.remote.webai` without hand-written transport code.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The service is a thin `TypertRemoteService` over the bridge. It owns no browser state and no profile files.

### Design

- **Structured outcomes.** Login and logout return plain data with error text; failed probes and non-owner callers fail through typed remote errors.
- **Public type subpath.** `WebAiSiteView`, `WebAiLoginResult`, and `WebAiLogoutResult` are exported from `./types`, which the Typert boundary requires for generated client types.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service, RPC methods, `webaiRemote` Context key |
| [`src/types.ts`](src/types.ts) | Client-visible site, login, and logout result types |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Core package](../webai-core/README.md) — the bridge behind the RPC.
- [Web UI package](../../client/ui-webai/README.md) — the header icons that call this service.

-----

<a id="model-experience"></a>
## Model Experience

### Web sign-in entry

#### What the model sees

This service constructs no model request and adds no tool to the model's tool catalog. A human clicks a header icon, which calls `webai/sites`, `webai/loginState`, `webai/login`, or `webai/logout` through the Web client; the model is never involved in choosing a site or changing sign-in state.

#### Token effect

The service contributes no tokens. The Web UI contributes fixed header icons, and the RPC results carry only site names and short status text.

#### KV Cache effect

The service contributes no request tokens and does not change cache reuse. No conversation content is read or written by these RPC methods.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current service contract, not a task backlog.

- **Human sign-in only** — login opens a headed window; scan-code and captcha cannot be automated here.
- **Web profiles only** — the RPC exists for Web clients that mount `dsh-api-remotes`; CLI profiles do not call it.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
