# Storage

English | [中文](storage.zh.md)

The storage subsystem persists everything that is not a session event log (session logs have their own seam — [persistence.md](persistence.md)). It is one optional capability, not part of the agent-loop spine, split as a [capability seam](../glossary.md#capability-seam): the hub and Service Definition ([dsh-storage](../../packages/storage/storage), `ctx.storage`), the Service Providers ([dsh-storage-json](../../packages/storage/storage-json), registered as `json`, and [dsh-storage-sqlite](../../packages/storage/storage-sqlite), registered as `sqlite`), and the Consumer data form ([dsh-storage-domain](../../packages/storage/storage-domain), `ctx.storageDomain`, also reachable as `ctx.storage.domain`) — the backend contract's only Consumer and the typed API everything else uses. The hub performs no IO itself: backends own media, data forms own semantics, and product packages never touch backends directly. Design record: [domain KV storage Agent Note](../../.agents/notes/implemented/architecture/2026-07-24-domain-kv-storage-and-workspace.md).

Source: [`packages/storage/storage/src/backend.ts`](../../packages/storage/storage/src/backend.ts) · [`packages/storage/storage-domain/src/spec.ts`](../../packages/storage/storage-domain/src/spec.ts) · [`packages/storage/storage-domain/src/events.ts`](../../packages/storage/storage-domain/src/events.ts)

## The hub: `ctx.storage`

`Storage` ([signatures](#ctxstorage--storage)) is a meeting point, not a store. `ctx.storage.backend` is a name → backend table: multiple backends stay mounted side by side, and which backend serves which consumer is that consumer's configuration (the domain layer's route table), never a hub-global choice. `register(name, backend)` returns the disposer; duplicate names and unknown lookups throw `StorageError`. Disposal only unregisters the name — the owning plugin closes the backend after unregistering. Each backend plugin also publishes a lifecycle-only service key (`storageBackendServiceKey(name)`), which form providers inject so their activation cannot race backend registration.

Data forms mount on the hub under a merge-extensible key map:

```ts type-equiv
/**
 * Data forms mountable on the hub, keyed by form name. Form owners extend
 * this map via declaration merging (the domain layer merges
 * `domain: DomainFacility`) and mount the facility in their `apply`.
 */
interface StorageForms {}
```

`mount(form, facility)` is an effect whose disposer unmounts; a second mount of the same key throws `duplicate-mount`. `form(form)` resolves a mounted facility and throws `form-not-mounted` until the owning plugin loads — assemblies order plugins accordingly rather than silently deferring. The domain layer merges `domain: DomainFacility`, so `ctx.storage.domain` and `ctx.storageDomain` are the same object.

## The backend contract

```ts type-equiv
/**
 * One registered backend. A backend owns exactly one medium and shares its
 * lifecycle across all facets; facets are optional members — a backend that
 * cannot serve a data kind simply omits it, and resolution fails loud instead.
 */
interface StorageBackend {
  /** Key-value operations; absent when this backend cannot serve them. */
  readonly kv?: KvFacet

  /**
   * Drain in-flight writes across all open units and release the medium.
   * Idempotent; concurrent and repeated calls resolve once teardown finishes.
   * @returns resolution after the medium is released.
   */
  close(): Promise<void>
}
```

A backend owns one medium (a file-tree root, a database file) and exposes optional operation groups; `kv` is the only shipped group. `KvFacet.open(descriptor)` opens one named unit — `KvUnitDescriptor` carries the name, current format version, optional compatible versions, table names, and whether a global singleton slot exists — and returns a `KvUnit` with `loadAll`, `putRecord`, `deleteRecord`, `deleteRecords`, `setGlobal`, and `close`. Unit and table names must match `UNIT_NAME_RE` (safe as a file name and as a SQL identifier segment); record keys are opaque strings in the `single` layout and match `[a-zA-Z0-9_-]+` path segments in the `per-record` layout. A unit does not serialize concurrent writes — ordering belongs to the caller — whole-document and row-store calls are atomic on the medium, while a per-record batch interrupted before resolution can be partially applied. Resolved writes are durable; per-record deletions sync directory changes on POSIX. `deleteRecords` applies a whole batch in one call: it resolves once every listed record is absent from the readable state and the backend accepted the batch, and a rejection normally leaves the batch unapplied; a backend that cannot establish or restore the batch's state rejects with `unknown-state`, after which every later operation on that unit rejects with the same error until `close()` releases it (calls after close reject `closed`). A `single`-layout failure after the atomic replacement (a directory-fsync error) can leave the new file on the medium while the caller sees a rejection; close the backend and its domains, then reopen to inspect saved state before retrying. A `single` medium stamped outside the current and declared compatible versions rejects `version-mismatch`; a `per-record` document stamped outside the accepted set reads as absent. A medium that cannot be parsed as the unit rejects `malformed-medium`. [`backend.ts`](../../packages/storage/storage/src/backend.ts) is the normative clause-by-clause contract, and the shared conformance suite in [`tests/contract.ts`](../../packages/storage/storage/tests/contract.ts) checks the shared clauses against each backend. The [json backend](../../packages/storage/storage-json/README.md) republishes one whole human-readable file per unit atomically; the [sqlite backend](../../packages/storage/storage-sqlite/README.md) stores one document per row in one database for frequently updated data.

## Declaring a domain

A domain is declared once by its owning package as a spec object — the single source of the domain's identity, layout, and record schemas (zod, so `z.infer` keeps consumer types un-duplicated):

```ts type-equiv
/** Static declaration of one domain: identity, version, and record layout. */
interface DomainSpec {
  /** Domain name; must match `UNIT_NAME_RE` (doubles as the backend unit name). */
  readonly name: string
  /** Current domain format version; reads enforce it according to the selected layout. */
  readonly version: number
  /**
   * Document layout for the backend unit: `single` (the default) stores the
   * whole unit as one document; `per-record` stores each record as its own
   * document, for units whose records are large, sparse, or individually
   * disposable — the projection cache — with per-record version checks.
   * Row stores retain unit-wide versioning for either layout request.
   */
  readonly layout?: 'single' | 'per-record'
  /**
   * Older domain versions whose stored records the current record schemas
   * also accept (the declaring owner vouches for that, typically by
   * declaring the fields older records lack as optional). Ordinary reads admit
   * listed versions without restamping saved data; writes stamp {@link version}
   * while leaving untouched records as saved. Current schemas must therefore
   * accept mixed generations even under the current unit stamp.
   */
  readonly compatibleVersions?: readonly number[]
  /**
   * What `open` does with a stored table record that fails its zod schema.
   * Absent (the default), the whole open rejects with `invalid-record` —
   * right for authoritative data. `'backup-and-skip'` is for domains whose
   * records are disposable derived data: the backend moves the record's
   * document aside (`KvUnit.backupRecord`), the failure is logged with
   * its cause, and the open continues with the record absent. A backend
   * without `backupRecord` (no per-record document to move) falls back
   * to the rejecting default. The global slot always rejects.
   */
  readonly invalidRecords?: 'backup-and-skip'
  /** Optional global singleton slot. */
  readonly global?: DomainGlobalSpec<unknown>
  /** Table declarations keyed by table name; each name must match `UNIT_NAME_RE`. */
  readonly tables: Record<string, DomainTableSpec>
}
```

`defineDomain(spec)` pins the spec's literal types and fails loud at the owner's module load, before any medium is touched: a domain or table name outside `UNIT_NAME_RE`, a version that is not a non-negative integer, or a global schema that accepts `null` all throw (`null` is the medium's "never written" sentinel, so a stored nullable global could not round-trip). `domainTable<K, V>(schema)` declares one table with a phantom compile-time key type (typically a [branded id](core.md#branded-ids)); `descriptorOf(spec)` projects the backend-facing unit descriptor.

<a id="domain-versioning"></a>
## Domain versioning

`version` names the current read/write format. `compatibleVersions` lists older versions whose records and global value the owner can decode with its current schemas; only nonnegative integers below `version` are allowed. Without that declaration, reads stay exact-version. Acceptance does not weaken record validation or permit a newer unknown version. Each row's saved fields must determine its meaning unambiguously; a unit stamp cannot distinguish different meanings of identical fields in mixed rows.

Ordinary compatible opens and reads do not restamp or normalize saved values. Whole-unit JSON publishes the current stamp and changed data in one atomic file replacement; SQLite commits its first updated unit stamp and mutation in one transaction; batch deletes always use one transaction. Deleting missing records or an empty batch does not advance the stamp. The stamp identifies an accepted format, not completion of value normalization; readers must accept mixed generations. A backend with a unit-wide stamp rejects an unsupported unit version.

Serialization failure before publication or successful SQLite rollback preserves the previous data and stamp. An I/O failure after JSON replacement, or a failure of SQLite rollback itself, can leave the saved outcome unknown despite rejection. Stop using and close the backend and its domains, then reopen to inspect saved state before deciding whether to retry. The backend READMEs define these failure cases.

JSON's `per-record` layout checks and stamps each document independently; an unsupported document reads as absent. Its existing whole-unit bootstrap is an exception to read-only loading: it copies accepted historical values into current-stamped documents without converting them. An existing declared table directory, even when empty, or a declared global document suppresses bootstrap. SQLite retains unit-wide version checks regardless of the layout request. See the [JSON backend](../../packages/storage/storage-json/README.md) and [SQLite backend](../../packages/storage/storage-sqlite/README.md) for layout and recovery behavior.

For a compatible successor, bump `version`, keep all still-readable stamps in `compatibleVersions`, and extend the same schema's decoding/defaults. Consumers normalize values when rewriting selected records; Storage does not assign application record versions. Verify historical and skipped upgrades, mixed values, reads without writes, failure rollback, restart, other-unit isolation, and unknown-version refusal. Table removal and layout changes require their own retention and upgrade policy; a compatible stamp alone does not define either.

A v2 unit may contain untouched v1 values. A v3 reader accepting stamp 2 must still decode those values; accepting stamp 1 is also necessary for users who skipped v2 entirely. Removing old decoding requires rewriting and validating every affected record, including those already under a current unit stamp. An incompatible change needs an explicit, recoverable upgrade before opening with the new schema; the storage domain has no value-migration runner.

Keep a consistent backup before writing a new format if return to an older reader is required: that reader can refuse the new stamp after the first mutation. Lowering a saved stamp by hand does not reverse value conversion. Domain compatibility does not migrate SQLite's physical schema or JSON envelope formats, and changing a backend route does not transfer stored data. Session-format migrations and SQLite physical-layout versioning have separate owners and do not migrate domain values.

## The open domain

```ts type-equiv
/** One open domain, typed by its spec. */
interface Domain<S extends DomainSpec> {
  /** Domain name from the spec. */
  readonly name: string
  /** Global singleton handle; a spec without `global` has no usable handle (`never`). */
  readonly global: DomainGlobalHandleOf<S>
  /**
   * Resolve one declared table handle. Handles are stable — repeated calls
   * return the same instance.
   * @param name - Declared table name.
   * @returns the typed table handle.
   */
  table<N extends keyof S['tables'] & string>(name: N): KvTable<TableKeyOf<S, N>, TableValueOf<S, N>>

  /**
   * Close this domain: reject new writes immediately, drain already-queued
   * writes (their events still emit), release the backend unit, then free
   * the domain name for a later open. Idempotent — repeated calls share one
   * teardown. The consumer owns this call (typically as its own `ctx.effect`
   * disposer); the facility closes any domain left open when it unmounts.
   * @returns resolution after the unit is released.
   */
  close(): Promise<void>
}
```

Reads are synchronous from authoritative in-memory state: `KvTable` exposes `get`/`entries`/`keys`/`size` (snapshot iterators that stay stable while queued writes land), and the global handle's `get()` serves the spec's `initial` until the first `set` materializes the slot on the medium. Every write — `put`, `delete`, `deleteMany`, `update`, `global.set` — queues on one per-domain chain and reaches backend durability first, then mutates memory, then emits `domain/changed`; a rejected backend write does not publish a domain change; an unknown durable outcome requires reopening before further use of that snapshot; a backend that reports `unknown-state` instead quarantines the domain, and its reads and later writes reject until `close()` releases it. `update(key, fn)` is an atomic read-modify-write at its chain slot (a missing key rejects `missing-key`); `delete` of an absent key resolves `false` with no write and no event. `deleteMany(keys)` removes the present keys as one backend batch in one chain slot, resolves the removed count, and emits one `domain/changed` per removed key; a rejected backend write leaves every record in place and emits nothing; an `unknown-state` rejection quarantines the domain. Returned records are the stored objects themselves, not copies — replace via `put`/`update`, never mutate in place.

## The domain facility: `ctx.storageDomain`

`DomainFacility` ([signatures](#ctxstoragedomain--domainfacility)) opens declared domains over routed backends. Routing is the domain plugin's configuration, never the hub's: `backend` names the required default route and `routes` overrides it per domain name. `open(spec)` runs a strict sequence, each step failing the whole call: it rejects a name already open or still closing (`already-open`), resolves the route (`backend-not-found`), requires the backend's `kv` facet (`facet-unsupported`), opens the unit (backend `version-mismatch`/`malformed-medium` pass through), and validates every stored record and global against the spec's zod schemas (`invalid-record` with the offending table and key). The caller owns the returned handle and releases it with `Domain.close()`; domains still open when the plugin unmounts are closed by the facility, and a closed domain's name frees for reopening only after teardown fully completes. `get(name)` is an untyped diagnostic lookup onto the package-private `DomainImpl` runtime behind every typed handle; `closeAll()` is the unmount path.

## The change event: `domain/changed`

Every durable write emits one event strictly after the backend acknowledged durability, in the domain's write-chain order ([event entry](#domainchanged--emit)):

```ts type-equiv
/** Shared location fields of one durable domain change. */
interface DomainChangedBase {
  /** Owning domain name. */
  readonly domain: string
  /** Table name; `''` for a global-singleton write. */
  readonly table: string
  /** Record key; `''` for a global-singleton write. */
  readonly key: string
}
```

```ts type-equiv
/** One durable domain change; a closed union — switch on `operation`. */
type DomainChanged = DomainChangedPut | DomainChangedDeleted
```

`put` (inserts, overwrites, and global writes) carries the new snapshot in `value` — never the old value; a diffing consumer keeps its own previous snapshot. `deleted` is a tombstone with no value. The event is a notification, not a transaction participant: the commit point has passed at emission, so a synchronously throwing listener is contained with a logged warning rather than rejecting the already-durable write, and emitted values equal the in-memory state at emission. The event is in-process only; cross-process change push is a recorded limitation ([package README](../../packages/storage/storage-domain/README.md)).

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxmemoryremote--memoryremoteservice"></a>

### `ctx.memoryRemote` — `MemoryRemoteService`

Host service behind `ctx.remote.memory`.

```ts cordis-catalog
/**
 * Every initialized domain with the binding state of its AI panel. A domain
 * with a live binding and a fresh §〇 reads `ok`; one whose §〇 passed the
 * freshness window reads `warn`; an unclaimed domain reads `err`.
 * @returns one row per domain, ordered by domain id.
 */
@Remote async scenes(): Promise<SceneView[]>

/**
 * Owner-only manual confirmation: mark one duty-card task `✅ 完成` in its
 * domain's `projects/任务清单.md` and return the written status. The session
 * bound to that domain is passed to the store, so a stale global
 * current-domain marker cannot veto a legitimate owner confirmation.
 * @param domain - Domain whose task list owns the row.
 * @param id - Task id in the table's first column.
 * @returns the confirmed domain, id, and written status.
 * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
 * @throws {RemoteError} `memory/domain-unbound` when no session holds the domain.
 */
@Remote async confirmTask(domain: string, id: string): Promise<TaskConfirmationView>

/**
 * Read one scene's executor preference from the shared layer.
 * @param domain - Domain whose preference is requested.
 * @returns the stored executor, or null before the owner chooses one.
 * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
 */
@Remote async sceneExecutor(domain: string): Promise<SceneExecutorView>

/**
 * Store one scene's executor choice where the Host agent can read it. No
 * session message is changed and no extra prompt is sent for this preference.
 * @param domain - Domain whose preference is written.
 * @param executor - Agent family that will carry follow-up tasks.
 * @returns the written preference.
 * @throws {RemoteError} `memory/owner-only` for a non-owner,
 *   `memory/executor-invalid` for an unknown choice, `memory/domain-unbound`
 *   when no session holds the domain.
 */
@Remote async setSceneExecutor(domain: string, executor: SceneExecutor): Promise<SceneExecutorView>

/**
 * The cross-scene notice board, newest first as stored by scene-memory.
 * @returns the raw notice board text; empty when nothing has been posted.
 */
@Remote async notices(): Promise<NoticeView>

/**
 * Post one notice to the shared cross-domain board from the workbench
 * command console. The store validates the write budget, appends the audit
 * entry, and the return carries the refreshed board text.
 * @param text - notice body, single line.
 * @returns the refreshed board text.
 * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
 */
@Remote async postNotice(text: string): Promise<NoticeView>

/**
 * Ensure the workbench command console's session holds the `command` domain,
 * creating and seeding the domain on first use.
 * @param sessionId - Session that runs the command console assistant.
 * @returns the bound domain's fingerprint and §〇 staleness.
 * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
 */
@Remote async bindCommand(sessionId: string): Promise<CommandBindingView>

/**
 * Bind a scene's AI session to an existing memory domain, taking over the
 * domain from its previous holder.
 * @param sessionId - Session that runs the scene's AI panel.
 * @param domain - Existing memory domain id.
 * @returns the bound domain's fingerprint and §〇 staleness.
 * @throws {RemoteError} `memory/owner-only` when the caller is not the owner.
 */
@Remote async bindDomain(sessionId: string, domain: string): Promise<CommandBindingView>

/**
 * Real shared-layer data for the workbench command console: dispatch orders
 * sent from `command`, requests addressed to it, and rule proposals still
 * pending the owner's decision.
 * @returns the command console board view.
 */
@Remote async commandBoard(): Promise<CommandBoardView>
```

Source: [`packages/memory/memory-remote/src/index.ts`](../../packages/memory/memory-remote/src/index.ts)

<a id="ctxscenememory--scenememorystore"></a>

### `ctx.sceneMemory` — `SceneMemoryStore`

Scene memory service. Owns one data set under the harness home: domains, their handoffs, appended decisions, identity cards, indexes, and archives.

```ts cordis-catalog
/**
 * Absolute root for one domain's directory.
 * @param domain - Domain id.
 * @returns The computed result.
 */
domainRoot(domain: string): string

/**
 * List domain ids that exist on disk. Underscore-prefixed roots are shared-layer, not domains.
 * @returns The computed result.
 */
async domains(): Promise<string[]>

/**
 * Create a domain skeleton. An existing handoff is left untouched.
 * @param domain - Domain id.
 * @returns The computed result.
 */
async initialize(domain: string): Promise<InitializeResult>

/**
 * Read one domain's §〇 handoff.
 * @param domain - Domain id.
 * @returns The computed result.
 */
async readHandoff(domain: string): Promise<Handoff>

/**
 * Write a new §〇. The previous version is copied into `archive/` before the
 * current file changes; existing snapshots are never overwritten or removed.
 * Each snapshot is registered in the file index at write time.
 * @param domain - Domain id.
 * @param handoff - Handoff document.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async writeHandoff(domain: string, handoff: Handoff, sessionId?: string): Promise<HandoffWriteResult>

/**
 * Append one line to the file index; existing lines are never rewritten.
 * @param domain - Domain id.
 * @param entry - Index entry.
 */
async appendIndexEntry(domain: string, entry: IndexEntry): Promise<void>

/**
 * Append one write-back payload to the durable decisions log.
 * @param domain - Domain id.
 * @param sessionId - Session id.
 * @param text - Text content.
 * @returns The computed result.
 */
async appendDecision(domain: string, text: string, sessionId?: string): Promise<Decision>

/**
 * Read one domain's candidate write-backs; a missing file means none.
 * @param domain - Domain id.
 * @returns The computed result.
 */
async candidates(domain: string): Promise<readonly CandidateRecord[]>

/**
 * Record one candidate write-back extracted from a conversation. It stays
 * pending until the owner accepts or rejects it; nothing else is modified.
 * @param domain - Domain id.
 * @param input - Input payload.
 * @returns The computed result.
 */
async proposeCandidate(domain: string, input: { readonly kind?: string readonly text: string readonly evidence: string readonly sessionId?: string }): Promise<CandidateRecord>

/**
 * Owner accepts one pending candidate: append it to decisions.md and mark accepted.
 * @param by - Actor performing the change.
 * @param domain - Domain id.
 * @param id - Record id.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async acceptCandidate(domain: string, id: string, by: string, sessionId?: string): Promise<CandidateRecord>

/**
 * Owner rejects one candidate: it stays recorded as rejected, never merged.
 * @param by - Actor performing the change.
 * @param domain - Domain id.
 * @param id - Record id.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async rejectCandidate(domain: string, id: string, by: string, sessionId?: string): Promise<CandidateRecord>

/**
 * Read a domain's private skill registry; a missing file means none.
 * @param domain - Domain id.
 * @returns The computed result.
 */
async skills(domain: string): Promise<readonly SkillRecord[]>

/**
 * Read one skill version body; the current version when omitted.
 * @param domain - Domain id.
 * @param id - Record id.
 * @param version - The version argument.
 * @returns The computed result.
 */
async readSkill(domain: string, id: string, version?: number): Promise<string | undefined>

/**
 * Owner accepts a skill-kind candidate into a draft skill (v1).
 * @param by - Actor performing the change.
 * @param candidateId - Candidate id.
 * @param domain - Domain id.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async acceptSkillCandidate(domain: string, candidateId: string, by: string, sessionId?: string): Promise<SkillRecord>

/**
 * Owner activates a draft skill after its structure check passes.
 * @param by - Actor performing the change.
 * @param domain - Domain id.
 * @param id - Record id.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async activateSkill(domain: string, id: string, by: string, sessionId?: string): Promise<SkillRecord>

/**
 * Owner writes a new immutable skill version (draft) without touching older files.
 * @param by - Actor performing the change.
 * @param domain - Domain id.
 * @param id - Record id.
 * @param sessionId - Session id.
 * @param text - Text content.
 * @returns The computed result.
 */
async reviseSkill(domain: string, id: string, text: string, by: string, sessionId?: string): Promise<SkillRecord>

/**
 * Owner retires a skill: history stays, status becomes deprecated.
 * @param by - Actor performing the change.
 * @param domain - Domain id.
 * @param id - Record id.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async deprecateSkill(domain: string, id: string, by: string, sessionId?: string): Promise<SkillRecord>

/**
 * 重新生成身份卡与指纹。cardPath 指向现有定位卡时把卡内容哈希一并盖章，
 * 之后改动定位卡会让 check 报 CARD_STALE。
 * @param domain - Domain id.
 * @param input - Input payload.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async stamp(domain: string, input: Omit<Identity, 'fingerprint'>, sessionId?: string): Promise<Identity>

/**
 * Read the current identity card.
 * @param domain - Domain id.
 * @returns The computed result.
 */
async readIdentity(domain: string): Promise<Identity | undefined>

/**
 * Read one file from a domain's projects directory by bare file name.
 * `name` is a file name only — path separators and `..` are rejected — so a
 * caller cannot reach outside `<domain>/projects/`. Missing files read as
 * `undefined` instead of throwing.
 * @param domain - Domain id owning the projects directory.
 * @param name - Bare file name, e.g. `任务清单.md`.
 * @returns the UTF-8 file contents, or undefined when absent.
 * @throws {SceneMemoryError} `IO_ERROR` when the name is not a bare file name.
 */
async readProject(domain: string, name: string): Promise<string | undefined>

/**
 * Change one task's status cell in a six-column `项目/任务清单.md` table.
 * The bare file name and task id are validated, the file must exist, and the
 * read-modify-write runs inside the binding queue before an atomic rename.
 * @param domain - Domain owning the project file.
 * @param name - Bare project file name, e.g. `任务清单.md`.
 * @param id - Task id in the table's first column.
 * @param status - Replacement status for the fourth column.
 * @param sessionId - Session id used for the scene sovereignty check.
 * @returns the updated file and the written status.
 * @throws {SceneMemoryError} `IO_ERROR` for a bad file name, `BOARD_INVALID`
 * for a bad id or missing/duplicate row, `DOMAIN_MISSING` when the file is absent.
 */
async updateTaskStatus(domain: string, name: string, id: string, status: string, sessionId?: string): Promise<TaskStatusUpdateResult>

/**
 * Read one domain's executor preference from the shared layer.
 * @param domain - Domain whose preference is requested.
 * @returns the recorded executor, or null when the owner has not chosen one.
 * @throws {SceneMemoryError} `DOMAIN_INVALID` when the domain id is malformed.
 */
async sceneExecutor(domain: string): Promise<SceneExecutor | null>

/**
 * Persist one domain's executor choice in the shared layer for the Host agent.
 * The read-modify-write runs inside the binding queue before an atomic rename.
 * @param domain - Domain whose preference is written.
 * @param executor - Agent family that will carry the domain's follow-up tasks.
 * @param sessionId - Session id used for the scene sovereignty check.
 * @returns the written preference.
 * @throws {SceneMemoryError} `DOMAIN_INVALID`, `BOARD_INVALID`, or `DOMAIN_FOREIGN`.
 */
async setSceneExecutor(domain: string, executor: SceneExecutor, sessionId?: string): Promise<SceneExecutorView>

/**
 * Overwrite the file index with the supplied entries.
 * @param domain - Domain id.
 * @param entries - Index entries.
 */
async writeIndex(domain: string, entries: readonly IndexEntry[]): Promise<void>

/**
 * One exception entry from the shared exception list.
 * @param exception - Exception entry.
 * @returns The computed result.
 */
async checkException(exception: ExceptionEntry): Promise<CheckReport>

/**
 * Structural check over one domain, or every domain when none is given.
 * @param domain - Domain id.
 * @returns The computed result.
 */
async check(domain?: string): Promise<CheckReport[]>

/**
 * One row per domain, listing missing required files.
 * @returns The computed result.
 */
async list(): Promise<DomainRow[]>

/**
 * 兼容入口：把域绑定到进程主会话，并原样维护旧的 current-domain 标记。
 * 主会话取域身份卡声明的会话 id；单会话进程即该会话。
 * @param domain - Domain id.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async useDomain(domain: string, sessionId?: string): Promise<UseResult>

/**
 * Age in milliseconds of the domain's current §〇 file, or undefined when absent.
 * @param domain - Domain id.
 * @returns The computed result.
 */
async handoffAge(domain: string): Promise<number | undefined>

/**
 * 会话开场认领：绑定表命中则幂等返回；否则找身份卡盖着本会话 id 的域，
 * 抢占其绑定（旧会话留一次性提示）、重盖身份卡并审计。全未命中返回 undefined。
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async claimBySession(sessionId: string): Promise<ClaimResult | undefined>

/**
 * Read the shared exception list; entries are data, never scattered in code.
 * @returns The computed result.
 */
async readExceptions(): Promise<Map<string, ExceptionEntry>>

/**
 * Post one notice to the shared cross-domain board, latest on top. The body
 * is normalized to one line so it stays a single entry. When the board would
 * exceed its red line, the oldest entries move to an archive file under
 * `_shared/archive/`; archived entries are never removed or rewritten.
 * @param fromDomain - Sending domain.
 * @param text - Text content.
 */
async postNotice(fromDomain: string, text: string): Promise<void>

/**
 * Read the shared notice board verbatim.
 * @returns The computed result.
 */
async readNotices(): Promise<string | undefined>

/**
 * Ensure the workbench command console's domain exists and is held by the
 * given session. A new domain gets a stamped identity card and a §〇 whose
 * next steps carry the routing rules; an existing domain only changes holder.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async bindCommandConsole(sessionId: string): Promise<UseResult>

/**
 * 待办板加一行：同一件只许一行，重复文本的未完成行会拒绝。
 * @param from - Sending domain.
 * @param text - Text content.
 * @returns The computed result.
 */
async addTodo(text: string, from: string): Promise<TodoItem>

/**
 * 待办做完：填 doneAt，不删行（留档，数据一条不删）。
 * @param from - Sending domain.
 * @param id - Record id.
 * @returns The computed result.
 */
async doneTodo(id: string, from: string): Promise<TodoItem>

/**
 * 挂起太久搬归档段：行保留，只标 archived。
 * @param from - Sending domain.
 * @param id - Record id.
 * @returns The computed result.
 */
async archiveTodo(id: string, from: string): Promise<TodoItem>

/**
 * 待办板读取。
 * @returns The computed result.
 */
async listTodos(): Promise<readonly TodoItem[]>

/**
 * 总索引登记：按 path upsert，新建或移动时就登记。
 * @param from - Sending domain.
 * @param note - Entry note.
 * @param owner - Entry owner.
 * @param path - Document path.
 * @param status - Index status.
 * @returns The computed result.
 */
async setIndexEntry(path: string, status: IndexStatus, from: string, owner?: string, note?: string): Promise<LedgerEntry>

/**
 * 总索引读取。
 * @returns The computed result.
 */
async listIndex(): Promise<readonly LedgerEntry[]>

/**
 * 体检结果覆盖写：只留最新一份。
 * @param report - Health report.
 * @returns The computed result.
 */
async writeHealth(report: Omit<HealthDocument, 'at'> & { at?: string }): Promise<HealthDocument>

/**
 * 体检结果读取（只显示上一次）。
 * @returns The computed result.
 */
async readHealth(): Promise<HealthDocument | undefined>

/**
 * 派单：四件套正文写进对方收件箱并落台账。台账只增；同一条活跃线拒绝重发。
 * @param from - Sending domain.
 * @param text - Text content.
 * @param to - Receiving domain.
 * @returns The computed result.
 */
async dispatchOrder(from: string, to: string, text: string): Promise<DispatchRecord>

/**
 * 回执：受单方带证据回给发起方，台账状态 dispatched → acknowledged，自动销账一半。
 * @param from - Sending domain.
 * @param hash - Dispatch hash.
 * @param text - Text content.
 * @returns The computed result.
 */
async acknowledgeDispatch(hash: string, text: string, from: string): Promise<DispatchRecord>

/**
 * 收尾知悉：发起方可选发一条，台账 acknowledged → closed，本线结束。
 * @param from - Sending domain.
 * @param hash - Dispatch hash.
 * @param text - Text content.
 * @returns The computed result.
 */
async closeDispatch(hash: string, text: string, from: string): Promise<DispatchRecord>

/**
 * 一个域的收件箱：从台账渲染的投递消息（最新在上）。
 * @param domain - Domain id.
 * @returns The computed result.
 */
async inboxFor(domain: string): Promise<readonly DispatchRecord[]>

/**
 * 台账两张单：我发出没回的 / 别人在等我回的；派出超过窗口没回执的按「未回执」口径由展示层标注。
 * @param domain - Domain id.
 * @returns The computed result.
 */
async ledgerFor(domain: string): Promise<LedgerView>

/**
 * 提一条「该立规矩」的候选。依据来源不是机主时只能进 pending——存储层
 * 拒绝任何形式的自动升格，这是「规则只认机主」的强制力所在。
 * @param input - Input payload.
 * @returns The computed result.
 */
async proposeRule(input: { readonly text: string readonly why: string readonly source: RuleSource readonly from: string }): Promise<RuleProposal>

/**
 * 机主拍板：把一条 pending 升为 ruled。`by` 记机主原话，留痕不编造。
 * @param by - Actor performing the change.
 * @param decidedText - Decision text.
 * @param id - Record id.
 * @returns The computed result.
 */
async confirmRule(id: string, decidedText: string, by: string): Promise<RuleProposal>

/**
 * 机主驳回：留档不删，说明为什么没立。
 * @param by - Actor performing the change.
 * @param decidedText - Decision text.
 * @param id - Record id.
 * @returns The computed result.
 */
async rejectRule(id: string, decidedText: string, by: string): Promise<RuleProposal>

/**
 * 待确认清单按状态分栏；`ruled` 一栏就是当前生效的规矩集。
 * @returns The computed result.
 */
async rulesView(): Promise<RulesView>

/**
 * 补写人工环的判据答案；实测环的答案写进来也不采信，只留档。
 * @param input - Input payload.
 * @returns The computed result.
 */
async writeRingsAnswer(input: { readonly ring: RingId; readonly answer: string; readonly from: string }): Promise<RingsDocument>

/**
 * 九环自检报告：实测环按台账、人工环按已填答案，指出断在第几环。
 * @returns The computed result.
 */
async ringsReport(): Promise<RingsReport>

/**
 * 把最新一次自检结果落盘成可读视图。
 * @returns The computed result.
 */
async writeRingsView(): Promise<RingsReport>

/**
 * 扫四个源头出两张单。`owned` 是已知该谁做但对方还没动的，`orphan` 是挂着
 * 没人认领的；每件活都带一句「派单 / 自己做 / 问机主」的建议和依据。
 * @returns The computed result.
 */
async triage(): Promise<TriageReport>

/**
 * 把最新一次分诊结果落盘成可读视图；分诊本身不改写任何源。
 * @returns The computed result.
 */
async writeTriageView(): Promise<TriageReport>

/**
 * Aggregate identity view across domains: the "who am I" index rendered from
 * the per-domain identity cards. A view, never a second registry.
 * @returns The computed result.
 */
async identityMap(): Promise<IdentityMapRow[]>

/**
 * Read the current domain marker, when one was set.
 * @returns The computed result.
 */
async currentDomain(): Promise<string | undefined>

/**
 * 从进程主会话的同步投影读取摘要，保留旧调用方。
 * @returns The computed result.
 */
currentSummary(): HandoffSummary | undefined

/**
 * 刷新进程主会话的摘要投影。
 * @returns The computed result.
 */
async refreshSummary(): Promise<HandoffSummary | undefined>

/**
 * 可等待的摘要读取：返回刷新后的投影。
 * @returns The computed result.
 */
async summary(): Promise<HandoffSummary | undefined>

/**
 * 按会话同步读取摘要。被抢占会话首次读到一次性接管提示；
 * 缓存未命中时返回 undefined 并触发一次回填，正确生效由绑定时的显式刷新保证。
 * @param sessionId - Session id.
 * @returns The computed result.
 */
summaryFor(sessionId: string): HandoffSummary | undefined

/**
 * 从磁盘重算某会话的摘要投影；绑定域不存在时清掉该会话缓存。
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async refreshSummaryFor(sessionId: string): Promise<HandoffSummary | undefined>

/**
 * 读取整张绑定表；首次读取时按 current-domain 迁移到指定会话。
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async bindings(sessionId?: string): Promise<Map<string, BindingRow>>

/**
 * 查询某个会话当前绑定的域名。
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async bindingFor(sessionId: string): Promise<string | undefined>

/**
 * 把域绑定到会话。绑定表是唯一真相：同域的旧持有者行被替换，旧会话留一次性
 * 接管提示，随后重盖身份卡、刷新本会话摘要并记审计。
 * @param domain - Domain id.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async bindSession(sessionId: string, domain: string): Promise<UseResult>

/**
 * 只删本会话的绑定行，不触及任何域内数据。
 * @param sessionId - Session id.
 */
async unbindSession(sessionId: string): Promise<void>

/**
 * 一个会话的绑定与 §〇 新鲜度，供验证工具与命令复用。
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async bindingStatus(sessionId: string): Promise<BindingStatus>

/**
 * 换会话：新鲜度闸 → 绑表迁移 → 身份卡回写 → 摘要刷新 → 审计；失败时返回原因。
 * @param force - Whether to override the existing binding.
 * @param newSessionId - Replacement session id.
 * @param sessionId - Session id.
 * @returns The computed result.
 */
async rotateSession(sessionId: string, newSessionId: string, force: boolean): Promise<RotateResult>
```

Source: [`packages/memory/scene-memory/src/store.ts`](../../packages/memory/scene-memory/src/store.ts)

<a id="ctxstorage--storage"></a>

### `ctx.storage` — `Storage`

The storage hub service. Backends register under `backend`; data forms mount under their `StorageForms` key and are reached as `ctx.storage.<form>`.

```ts cordis-catalog
/**
 * Mount a data-form facility on the hub. Mounting is an effect: the
 * returned disposer unmounts the form.
 * @param form - Form key declared in {@link StorageForms}.
 * @param facility - The facility instance to expose.
 * @returns the disposer that unmounts the form.
 */
mount<K extends keyof StorageForms>(form: K, facility: StorageForms[K]): () => void

/**
 * Resolve a mounted data form.
 * @param form - Form key declared in {@link StorageForms}.
 * @returns the mounted facility.
 */
form<K extends keyof StorageForms>(form: K): StorageForms[K]
```

Source: [`packages/storage/storage/src/index.ts`](../../packages/storage/storage/src/index.ts)

<a id="ctxstoragedomain--domainfacility"></a>

### `ctx.storageDomain` — `DomainFacility`

The mounted domain facility. Opens declared domains over routed backends; one facility instance owns the open-domain table and enforces single-open per domain name.

```ts cordis-catalog
/**
 * Open one declared domain. Steps, each failing the whole call: reject a
 * name that is already open (`already-open`); resolve the backend route
 * (`backend-not-found` passes through from the hub); require its `kv` facet
 * (`facet-unsupported`); open the unit projected from the spec (backend
 * `version-mismatch`/`malformed-medium` pass through); load and validate
 * every stored record against the spec's zod schemas (`invalid-record`
 * with the offending table and key — unless the spec declares
 * `invalidRecords: 'backup-and-skip'` and the unit can move documents aside, in
 * which case the failing record is backed up, logged, and skipped);
 * construct the domain.
 *
 * Lifecycle: the CALLER owns the returned handle and closes it via
 * `Domain.close()` (typically as its own `ctx.effect` disposer) — the
 * facility does not tie the domain to any consumer fiber. Domains still
 * open when the facility unmounts are closed by the plugin disposer.
 * @param spec - The domain declaration, typically from `defineDomain`.
 * @returns the opened domain handle, typed by the spec.
 */
async open<S extends DomainSpec>(spec: S): Promise<Domain<S>>

/**
 * Look up an open domain by name, untyped. Diagnostic surface; typed
 * consumers hold the handle returned by {@link open}.
 * @param name - Domain name.
 * @returns the open domain runtime, or `undefined` when not open.
 */
get(name: string): DomainImpl | undefined

/**
 * Close every domain still open on this facility. The unmount path for
 * consumers that never called `Domain.close()` themselves; closing is
 * idempotent, so double-closing an already-closed domain is harmless.
 * @returns resolution after every unit is released.
 */
async closeAll(): Promise<void>
```

Source: [`packages/storage/storage-domain/src/index.ts`](../../packages/storage/storage-domain/src/index.ts)

<a id="domain-events"></a>

### `domain/*` events

<a id="domainchanged--emit"></a>

#### `domain/changed` — emit

A domain record or the global singleton changed, emitted once per write strictly after the backend acknowledged durability. Events of one domain arrive in its write-chain order.

```ts cordis-catalog
/**
 * A domain record or the global singleton changed, emitted once per write
 * strictly after the backend acknowledged durability. Events of one
 * domain arrive in its write-chain order.
 * @param change - domain, table (`''` for global), key (`''` for global),
 * operation discriminant, and on `put` the new snapshot.
 * @mode emit
 */
'domain/changed'(change: DomainChanged): void
```

Source: [`packages/storage/storage-domain/src/events.ts`](../../packages/storage/storage-domain/src/events.ts)
<!-- END GENERATED cordis-surface -->
