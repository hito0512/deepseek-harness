# Browser use

English | [中文](browser-use.zh.md)

Browser use lets a model inspect and operate web pages through a configured backend. DSH owns the task loop; the provider supplies browser operations and keeps browser state across turns of one live Session.

## Choose a provider

Mount [`dsh-browser-use`](../../packages/browser-use/browser-use/README.md) and one provider in the same composition. The providers are experimental public npm packages and require explicit activation. Their initial browser engine is Chromium.

| Provider | Integration |
|---|---|
| [Playwright MCP](../../packages/experimental/browser-use-playwright-mcp/README.md) | Playwright's browser-control MCP tools |
| [Chrome DevTools MCP](../../packages/experimental/browser-use-chrome-devtools-mcp/README.md) | Chrome DevTools inspection and control through MCP |
| [Stagehand](../../packages/experimental/browser-use-stagehand-native/README.md) | Native browser operations with AI-assisted actions, observation, and extraction |

The shared service registers only a name and rejects any second provider, including another instance with the same name. It has no common browser-operation methods, browser resources, or model-controlled selector. Provider configuration in a profile or preset selects launch or attachment for that activation.

## Session ownership

A launched browser belongs to the exact live Agent and Session that uses it. Calls across turns reuse that browser. Disposing the Session runtime closes its launched resources; reloading or forking a Session starts fresh browser state. Browser profiles and login state are not restored from the Session log.

An attached browser remains externally owned. The provider reserves it for one Session within that provider instance, preserves its existing browser state, and rejects simultaneous attachment by another Session. Teardown disconnects and leaves the external browser running. Separate DSH processes and other clients remain outside this reservation.

Provider shutdown stops tool admission and waits for owned work and resource cleanup before releasing the shared provider registration. Cancellation cannot undo a browser action already delivered.

## MCP initialization

An MCP provider initializes one client for each live Agent created after the provider loads. The existing serial `agent/created` event awaits connection and discovery before creation or resume completes and queued input runs. The client remains with the Session across turns. Startup failure or cancellation rejects creation or resume and triggers client cleanup.

If an attachment is busy, that activation continues without the browser and does not retry on later turns. After release, a newly created or resumed activation can acquire it. Loading or reloading the provider does not adopt already active Sessions; the [shared runtime](../../packages/experimental/browser-use-runtime/README.md) owns these initialization rules.

## Tools and recorded results

Provider tools use the normal DSH execution pipeline and Session log. The providers own their tool schemas, result rendering, image support, configuration, and upstream limitations; the shared service adds no model-visible content. Stagehand's AI-assisted operations use its explicitly configured native model while DSH retains the task loop. DSH model routing, credential reuse, underlying inference request/response capture, and integration into Session usage accounting are deferred; returned SDK data and metadata remain ordinary logged tool results.

Browser MCP connections also expose [resources and server instructions](mcp.md). Resource calls addressed to a browser server use its Session queue and reject other Sessions; server instructions are assembled only for its owning Session.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxbrowseruse--browseruseregistry"></a>

### `ctx.browserUse` — `BrowserUseRegistry`

Owns one optional provider registration in the shared browser-use service.

```ts cordis-catalog
/**
 * Reserve the sole provider slot until the contribution is disposed.
 * A second registration fails even when it repeats the current name. Providers
 * must stop their tools and await owned work before releasing this registration.
 * @param name - provider-owned name used in registration diagnostics.
 * @returns the effect disposer for this exact registration.
 */
register(name: BrowserUseProviderName): () => Promise<void>
```

Source: [`packages/browser-use/browser-use/src/index.ts`](../../packages/browser-use/browser-use/src/index.ts)

<a id="ctxwebai--webaistore"></a>

### `ctx.webai` — `WebAiStore`

The bridge service: sites registry, browser profiles, serial queues, flows.

```ts cordis-catalog
/**
 * Absolute profile directory of one site.
 * @param siteId - Site id.
 * @returns The computed result.
 */
profileDir(siteId: string): string

/**
 * Absolute default output directory for answers.
 * @returns The computed result.
 */
productsDir(): string

/**
 * Register one site descriptor. Duplicate ids and malformed descriptors fail
 * here, at registration, instead of mid-ask.
 * @param site - Site descriptor.
 */
registerSite(site: SiteDescriptor): void

/**
 * Registered site ids in registration order.
 * @returns The computed result.
 */
siteIds(): string[]

/**
 * One registered descriptor.
 * @param siteId - Site id.
 * @returns The computed result.
 */
site(siteId: string): SiteDescriptor

/**
 * Per-site queue/busy/last-result view.
 * @returns The computed result.
 */
state(): SiteState[]

/**
 * Ask one site a question: secret gate → per-site serial queue → open page →
 * ask flow. The answer text never touches disk here; the caller (tools layer)
 * owns markdown output rules and previews.
 * @param siteId - Site id.
 * @param text - Text content.
 * @returns The computed result.
 */
ask(siteId: string, text: string): Promise<AskOutcome>

/**
 * Capture the image of the last answer on a site (豆包生图/封面): original
 * URL download first, rendered screenshot as the fallback, byte-magic sniffed
 * extension. Must run inside the same per-site queue as an ask.
 * @param outPath - Destination path.
 * @param siteId - Site id.
 * @returns The computed result.
 */
async saveAnswerImage(siteId: string, outPath: string): Promise<{ out: string; how: string; bytes: number }>

/**
 * Probe a subset (default: every registered site) with the shortest possible
 * question, and write one markdown report for cross-day comparison. A probe
 * row passes when the answer is short and contains 收到.
 * @param siteIds - Site ids to probe.
 * @returns The computed result.
 */
async probe(siteIds?: readonly string[]): Promise<{ rows: ProbeRow[]; reportPath: string }>

/**
 * Open a headed window on the site and wait for a manual sign-in. Any open
 * context on the same profile closes first (the profile directory is locked
 * by a running context). The headed context stays cached, so the following
 * asks reuse it without a second launch.
 * @param siteId - Site id.
 * @returns The computed result.
 */
async login(siteId: string): Promise<{ ok: boolean; elapsedMs: number }>

/**
 * Whether the site's stored profile still passes the logged-in predicate.
 * Cached after the first check; login success sets true, login timeout and
 * NOT_LOGGED_IN ask failures set false. The first check opens a headless
 * context on the site's profile and runs on the site's serial queue.
 * @param siteId - Site id.
 * @returns The computed result.
 */
async checkLogin(siteId: string): Promise<boolean>

/**
 * Sign one site out locally: close its browser context, drop the cached
 * login answer, and remove only that site's persistent profile directory
 * (cookies, local storage, session state). Other sites' profiles and all
 * product/report files are untouched. Runs on the site's serial queue.
 * @param siteId - Registered site id.
 */
async logout(siteId: string): Promise<void>

/** Close every open browser context (teardown). */
async dispose(): Promise<void>
```

Source: [`packages/webai/webai-core/src/store.ts`](../../packages/webai/webai-core/src/store.ts)

<a id="ctxwebairemote--webairemoteservice"></a>

### `ctx.webaiRemote` — `WebAiRemoteService`

Host service behind `ctx.remote.webai`.

```ts cordis-catalog
/**
 * Registered sites for the model menu, in registration order. The login flag
 * is `null` when the session has not checked the site's profile yet; the
 * client refreshes it per row through `loginState()`.
 * @returns site id, display name, description, and cached login state.
 */
@Remote sites(): WebAiSiteView[]

/**
 * Whether one site's stored profile still passes the logged-in predicate.
 * The first call per session opens a headless browser on the profile; later
 * calls read the cached result until a login or a NOT_LOGGED_IN ask updates it.
 * @param siteId - id from `sites()`.
 * @returns the login state after any first-time check.
 */
@Remote async loginState(siteId: string): Promise<boolean>

/**
 * Open the site's headed login window. Scan-code and captcha are completed by
 * the human in that window; the returned promise settles when the descriptor's
 * logged-in predicate passes or the configured login timeout expires.
 * @param siteId - id from `sites()`.
 * @returns whether login completed, elapsed time, and an error message on failure.
 */
@Remote async login(siteId: string): Promise<WebAiLoginResult>

/**
 * Owner-only sign-out: clear one site's browser profile, cookies, and cached
 * login state in the bridge. Other sites and all product/report files stay
 * untouched.
 * @param siteId - id from `sites()`.
 * @returns whether the cleanup completed and an error message on failure.
 * @throws {RemoteError} `webai/owner-only` when the caller is not the owner.
 */
@Remote async logout(siteId: string): Promise<WebAiLogoutResult>
```

Source: [`packages/webai/webai-remote/src/index.ts`](../../packages/webai/webai-remote/src/index.ts)
<!-- END GENERATED cordis-surface -->
