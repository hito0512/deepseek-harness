---
description: "Host RPC over the web AI bridge: list registered sites and open the headed login window from the Web model menu, for maintainers composing the Web sign-in entry."
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-remote

English | [中文](README.zh.md)

## Summary

`dsh-webai-remote` exposes two Host RPC methods over `ctx.webai` for the Web model menu: `sites()` returns the registered web AI sites, and `login(siteId)` opens the site's headed Edge window so a human can sign in. The browser flow stays in `dsh-webai-core`; this service only projects the sign-in operation to the browser and returns structured success, timing, and error text. Use it when a Web client needs to trigger web AI sign-in without driving the browser itself.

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
| `sites()` | `{ id, name, description }[]` | Registered sites in registration order |
| `login(siteId)` | `{ ok, elapsedMs, error }` | Open the headed login window and wait for the descriptor's logged-in predicate |

`login` resolves when login completes or the bridge's `loginTimeoutMs` expires. Scan-code and captcha are entered by the human in the window; there is no headless login path.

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

- **Structured outcomes.** Both RPC methods return plain data; a failed login is a result with error text, not a transport rejection.
- **Public type subpath.** `WebAiSiteView` and `WebAiLoginResult` are exported from `./types`, which the Typert boundary requires for generated client types.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service, RPC methods, `webaiRemote` Context key |
| [`src/types.ts`](src/types.ts) | Client-visible site and login result types |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Core package](../webai-core/README.md) — the bridge behind the RPC.
- [Web UI package](../../client/ui-webai/README.md) — the model-menu entry that calls this service.

-----

<a id="model-experience"></a>
## Model Experience

### Web sign-in entry

#### What the model sees

This service constructs no model request and adds no tool to the model's tool catalog. A human clicks the model-menu sign-in entry, which calls the `webai/sites` and `webai/login` RPC methods through the Web client; the model is never involved in choosing a site or signing in.

#### Token effect

The service contributes no tokens. The Web UI contributes a fixed model-menu entry, and the RPC results carry only site names and short status text.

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
