---
description: "Service that drives logged-in web AI sites through Playwright Chromium persistent contexts: ask flow with two-stage waits, per-site serial queues, human login, probe reports, and image capture, for maintainers composing the free web-AI bridge."
kind: "package-reference"
---

# @deepseek-ai/dsh-webai-core

English | [中文](README.zh.md)

## Summary

`dsh-webai-core` provides `ctx.webai`, a service that drives free web AI chat sites (DeepSeek, Doubao, Tongyi, ChatGLM, Kimi) as local capabilities: ask a question in the site's own input box, wait for the answer to appear and settle, and return the final text. Each site keeps its own browser profile under the harness data home, so a login survives restarts. Questions pass a secret gate before sending; empty answers raise an error instead of returning a guess. Long answers stay out of the conversation — consumers write them to disk and carry a preview.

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

Mount the service in a host that runs a desktop Chromium and can write the harness data home, then either register site descriptors or call it directly.

### Layout on disk

All state lives under `$DSH_HOME/data/webai/`:

| Path | Content |
|---|---|
| `profiles/<site id>/` | Per-site Chromium persistent profile (cookies, login state) |
| `产物/` | Markdown answers and captured images written by consumers |
| `体检/` | Probe reports, one Markdown file per run |

### The ask flow

`ask(siteId, text)` enqueues the question on that site's serial queue, opens or reuses the site's persistent context, and drives one round: check the login state, check the input selector, read a baseline snapshot of the answer area before sending (so a previous answer can never be returned), fill and send, wait for the first token to appear, wait until the text stops changing, and return the final text. A text equal to the baseline raises `ANSWER_EMPTY`. Each step carries a named error code (`NOT_LOGGED_IN`, `FIRST_TOKEN_TIMEOUT`, `STABLE_TIMEOUT`, `SELECTOR_MISSING`), and a site-wide hard timeout clamped by `maxAskTimeoutMs` bounds the whole round.

### Waiting policy

Every site descriptor declares a `WaitPolicy`: `firstTokenMs` (how long the first new text may take), `stableMs` (how long the text must stay unchanged to count as finished), and `hardTimeoutMs` (the ceiling for the whole round). Sites that think for a long time before writing anything declare larger values; the defaults are 20 s / 1.2 s / 180 s.

### Login and probe

`login(siteId)` closes any cached context, opens a headed window on the site's profile, and polls the descriptor's `loggedIn` predicate until it passes or `loginTimeoutMs` expires. `logout(siteId)` closes that site's context, drops its cached login answer, and deletes only that site's profile directory, leaving other sites untouched. Scan-code and captcha steps belong to the human at the window. `probe(sites?)` asks each site one shortest sentence, records per-site pass/fail with timing and error text, and writes a Markdown report under `体检/` for day-over-day comparison.

### Images and secrets

`saveAnswerImage(siteId, dir)` captures the image in the latest answer: the direct link is fetched first, a page screenshot is the fallback, and the file extension follows the bytes' magic number, not the URL. `assertNoSecrets` and `assertNoSecretShapes` reject questions that carry passwords, tokens, ID numbers, bank-card numbers, phone numbers, or verification codes before anything is sent.

### Compose it

```yaml
- id: webai
  name: '@deepseek-ai/dsh-webai-core'
- id: webai-sites
  name: '@deepseek-ai/dsh-webai-sites'
- id: webai-tools
  name: '@deepseek-ai/dsh-webai-tools'
```

The sites package registers descriptors and publishes the `webaiSites` availability marker; the tools package registers the model-facing tool family.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The store owns the browser lifecycle, the per-site queues, and the ask state machine. Pure functions — markdown naming, fence stripping, secret shapes, image format sniffing — live in their own modules and take no service state.

### Design

- **Real browser, real login state.** Each site gets a `chromium.launchPersistentContext` over its own profile directory; the channel defaults to `msedge` and headless is the default for asks. A logged-in profile is the only session state.
- **Baseline before send.** The answer area is read before the question is filled, so the flow can never return the previous round's answer or the question echo.
- **Per-site serial, cross-site parallel.** Each site's asks chain on one promise; different sites proceed independently.
- **Structured seams for tests.** The flow consumes `PageLike`/`ElementLike` structural interfaces, so the whole state machine runs against fake pages without a browser.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service registration and public exports |
| [`src/store.ts`](src/store.ts) | Browser lifecycle, queues, ask/login/logout/probe/image operations |
| [`src/flow.ts`](src/flow.ts) | Ask state machine and image capture over `PageLike` |
| [`src/text.ts`](src/text.ts) | Markdown output naming and fence stripping |
| [`src/secrets.ts`](src/secrets.ts) | Secret keyword and digit-shape gates |
| [`src/errors.ts`](src/errors.ts) | `WebAiError` codes |
| [`src/types.ts`](src/types.ts) | Descriptors, wait policies, structural page interfaces |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Sites package](../webai-sites/README.md) — the built-in site descriptors and how to add a site.
- [Tools package](../webai-tools/README.md) — the model-facing tool family over this service.

-----

<a id="model-experience"></a>
## Model Experience

### Web AI ask tools

#### What the model sees

The service itself constructs no model request and registers no tool. When `dsh-webai-tools` is composed, the model sees one ask tool per registered site plus the shared `webai_list` / `webai_login` / `webai_probe` / `webai_image` tools. A tool result carries the output file path, the character count, the elapsed time, and a 600-character preview of the answer; the full text stays in the Markdown file on disk.

#### Token effect

The service contributes no tokens by itself. The composed tools add their descriptions to the tool manifest; each ask result is bounded to the preview plus file metadata, so answer length does not grow the conversation.

#### KV Cache effect

The service contributes no request tokens and does not change cache reuse. Tool descriptions are fixed at registration; ask results append new text without rewriting earlier conversation.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits describe the current service contract, not a task backlog.

- **Human-only login** — scan-code and captcha steps run in a headed window by the human; there is no headless login path.
- **Selector-coupled** — input and answer selectors follow each site's current DOM; a site redesign breaks that site until the descriptor is recalibrated (probe reports show which site).
- **One-shot text questions** — the flow sends plain text and reads the answer area; multi-turn in-page conversations, file uploads, and site-side session history are out of scope in this version.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
