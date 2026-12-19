# 存储

[English](storage.md) | 中文

存储子系统持久保存一切不属于会话事件日志的数据（会话日志有自己的 seam——见 [persistence.md](persistence.zh.md)）。它是一项可选能力，不属于 agent loop（智能体循环）主干，并按[能力 seam](../glossary.zh.md#capability-seam) 拆分：枢纽（hub）与 Service Definition（[dsh-storage](../../packages/storage/storage)，`ctx.storage`）、Service Provider（注册为 `json` 的 [dsh-storage-json](../../packages/storage/storage-json) 与注册为 `sqlite` 的 [dsh-storage-sqlite](../../packages/storage/storage-sqlite)），以及 Consumer 数据形式（[dsh-storage-domain](../../packages/storage/storage-domain)，`ctx.storageDomain`，也可经 `ctx.storage.domain` 访问）——它是后端约定的唯一 Consumer，也是其他一切所使用的类型化 API。枢纽自身不做任何 IO：后端拥有介质，数据形式拥有语义，产品包绝不直接触碰后端。设计记录：[领域 KV 存储 Agent Note](../../.agents/notes/implemented/architecture/2026-07-24-domain-kv-storage-and-workspace.zh.md)。

源码：[`packages/storage/storage/src/backend.ts`](../../packages/storage/storage/src/backend.ts) · [`packages/storage/storage-domain/src/spec.ts`](../../packages/storage/storage-domain/src/spec.ts) · [`packages/storage/storage-domain/src/events.ts`](../../packages/storage/storage-domain/src/events.ts)

## 枢纽：`ctx.storage`

`Storage`（[签名](#ctxstorage--storage)）是汇合点，不是存储本体。`ctx.storage.backend` 是一张名称 → 后端的表：多个后端并排保持挂载，哪个后端服务哪个消费方由该消费方自己的配置决定（即领域层的路由表），绝不是枢纽全局的选择。`register(name, backend)` 返回 disposer；重复名称与查找未知名称都抛出 `StorageError`。dispose（资源释放）只注销名称——由拥有它的插件在注销之后自行关闭后端。每个后端插件还会发布一个仅用于生命周期的服务键（`storageBackendServiceKey(name)`），数据形式提供方注入它，使自身激活不会与后端注册发生竞态。

数据形式以一张可合并扩展的键 map 挂载到枢纽上：

```ts type-equiv
/**
 * Data forms mountable on the hub, keyed by form name. Form owners extend
 * this map via declaration merging (the domain layer merges
 * `domain: DomainFacility`) and mount the facility in their `apply`.
 */
interface StorageForms {}
```

`mount(form, facility)` 是一个 effect，其 disposer 负责卸载；对同一键的第二次挂载抛出 `duplicate-mount`。`form(form)` 解析已挂载的 facility，在拥有插件加载之前抛出 `form-not-mounted`——组合方应据此安排插件顺序，而不是静默推迟。领域层合并 `domain: DomainFacility`，因此 `ctx.storage.domain` 与 `ctx.storageDomain` 是同一个对象。

## 后端约定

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

一个后端拥有一个介质（一棵文件树的根目录、一个数据库文件），并提供可选的操作组；`kv` 是唯一已交付的操作组。`KvFacet.open(descriptor)` 打开一个具名 unit——`KvUnitDescriptor` 携带名称、当前格式版本、可选的兼容版本、表名清单，以及是否存在全局单例 slot——并返回提供 `loadAll`、`putRecord`、`deleteRecord`、`deleteRecords`、`setGlobal` 和 `close` 的 `KvUnit`。unit 名与表名必须匹配 `UNIT_NAME_RE`（既可安全用作文件名，也可安全用作 SQL 标识符片段）；记录键在 `single` 布局中是不透明字符串，在 `per-record` 布局中则是匹配 `[a-zA-Z0-9_-]+` 的路径片段。unit 不对并发写入做串行化——顺序由调用方负责——整文档与行存储调用在介质上是原子的，而逐记录批次在完成前中断时可能只应用一部分。写入完成后即已持久化；逐记录删除会在 POSIX 上同步目录变更。`deleteRecords` 以一次调用应用整批删除：所有列出的记录都从可读状态消失且后端接受该批后才 resolve，拒绝时通常整批未应用；无法建立或恢复批次状态的批量删除会以 `unknown-state` 拒绝，之后该 unit 的所有操作都以同一错误拒绝，直到 `close()` 释放它（关闭后的调用以 `closed` 拒绝）。`single` 布局在原子替换之后失败（目录 fsync 错误）时，新文件可能已落在介质上而调用方看到拒绝；必须关闭后端及其领域，再重新打开以检查已存状态，然后决定是否重试。`single` 介质上的版本不在当前版本和已声明兼容版本内时拒绝 `version-mismatch`；`per-record` 文档的版本在接受集合之外时读作不存在。无法按该 unit 解析的介质拒绝 `malformed-medium`。[`backend.ts`](../../packages/storage/storage/src/backend.ts) 是逐条款的规范性约定，[`tests/contract.ts`](../../packages/storage/storage/tests/contract.ts) 中的共享一致性套件会针对每个后端检查共享条款。[json 后端](../../packages/storage/storage-json/README.zh.md)以原子方式为每个 unit 整文件重新发布一份人类可读文件；[sqlite 后端](../../packages/storage/storage-sqlite/README.zh.md)在单个数据库中每行存储一份文档，用于频繁更新的数据。

## 声明领域

领域由其拥有包声明一次，形式是一个 spec 对象——它是该领域的身份、布局和记录 schema 的单一来源（schema 用 zod 编写，因此 `z.infer` 让消费方类型无需重复声明）：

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

`defineDomain(spec)` 固定 spec 的字面量类型，并在拥有方的模块加载时、任何介质被触碰之前就明确报错：领域名或表名不匹配 `UNIT_NAME_RE`、版本不是非负整数、global schema 接受 `null`，这些都会抛出（`null` 是介质的「从未写入」哨兵值，可空的 global 一旦存储就无法往返还原）。`domainTable<K, V>(schema)` 声明一张表，其键类型是仅存在于编译期的 phantom 类型（通常是[品牌化 id](core.zh.md#branded-ids)）；`descriptorOf(spec)` 投影出面向后端的 unit 描述符。

<a id="domain-versioning"></a>
## 领域版本

`version` 表示当前读写格式。`compatibleVersions` 列出拥有方可用当前 schema 解码其记录和全局值的旧版本；只允许小于 `version` 的非负整数。不声明兼容版本时，读取仍要求精确版本。接受旧版本不放宽记录校验，也不允许更新的未知版本。每行已存字段必须能无歧义地确定其含义；单元版本戳无法在混合行中区分相同字段的不同含义。

普通兼容打开和读取不会重新盖戳或规范化已存值。整单元 JSON 用一次原子文件替换发布当前版本戳和修改后的数据；SQLite 将首次单元版本更新与修改放在同一事务中提交；批量删除始终使用一个事务。删除不存在的记录或空批次不会推进版本戳。版本戳标识可接受格式，不代表值规范化已经完成；读取器必须接受混合代际。采用单元级版本戳的后端会拒绝不支持的单元版本。

发布前的序列化失败或成功的 SQLite 回滚会保留原有数据与版本戳。JSON 替换后的 I/O 失败或 SQLite 回滚本身失败时，即使操作被拒绝，已存结果也可能未知。必须停止使用并关闭后端及其领域，然后重新打开检查已存状态，再决定是否重试。各后端 README 定义了这些失败情况。

JSON 的 `per-record` 布局独立检查和标记每份文档；不支持的文档读取为缺失。其已有整单元引导是只读加载的例外：它将接受的历史值复制到当前版本文档中，不转换其中的值。已有的已声明表目录（即使为空）或已声明全局文档会禁止引导。SQLite 无论布局请求为何都保持单元级版本检查。布局与恢复行为见 [JSON 后端](../../packages/storage/storage-json/README.zh.md)和 [SQLite 后端](../../packages/storage/storage-sqlite/README.zh.md)。

兼容后继版本需提升 `version`、在 `compatibleVersions` 中保留仍可读的版本戳，并扩展同一 schema 的解码和默认规则。消费者在重写选定记录时规范化值；Storage 不分配应用记录版本。验证历史版本与跨版本升级、混合值、不写入的读取、失败回滚、重启、其他单元隔离和未知版本拒绝。删表与布局变更各自需要保留及升级策略；兼容版本戳本身不定义这些策略。

v2 单元可能包含未改动的 v1 值。接受版本戳 2 的 v3 读取器仍须解码这些值；对于跳过 v2 的用户，还必须接受版本戳 1。移除旧解码逻辑前必须重写并验证全部受影响记录，包括已处于当前单元版本戳下的记录。不兼容变更需要在用新 schema 打开前执行明确且可恢复的升级；存储领域没有值迁移执行器。

如果需要回到旧读取器，必须在写入新格式前保留一致的备份：首次修改后，旧读取器可能拒绝新的版本戳。手工降低已存版本戳不会逆转值转换。领域兼容性不迁移 SQLite 物理 schema 或 JSON 外层格式，更改后端路由也不会转移已存数据。Session 格式迁移与 SQLite 物理布局版本各有拥有方，不迁移领域值。

## 打开的领域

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

读取是同步的，来自权威的内存态：`KvTable` 暴露 `get`/`entries`/`keys`/`size`（快照迭代器，在排队写入落地期间保持稳定），global 句柄的 `get()` 在第一次 `set` 将 slot 物化到介质之前一直返回 spec 的 `initial`。每次写入——`put`、`delete`、`deleteMany`、`update`、`global.set`——都在同一条逐领域写链上排队，先在后端完成持久化，再更新内存，最后发出 `domain/changed`；后端写入被拒时不会发布领域变更；持久化结果未知时必须重新打开后才能继续使用该快照；若后端报告 `unknown-state`，领域会被隔离，读取与后续写入都会拒绝，直到 `close()` 释放它。`update(key, fn)` 在其写链 slot 上是一次原子的读-改-写（键缺失时拒绝 `missing-key`）；`delete` 一个不存在的键 resolve 为 `false`，不产生写入也不产生事件。`deleteMany(keys)` 在一个写链 slot 内把存在的键作为一次后端批量删除移除，resolve 为移除数量，并为每个被移除的键发一次 `domain/changed`；后端写入被拒时所有记录保持原样，也不发事件；`unknown-state` 拒绝会隔离整个领域。返回的记录就是存储的对象本身，不是副本——请经 `put`/`update` 整体替换，绝不要就地修改。

## 领域 facility：`ctx.storageDomain`

`DomainFacility`（[签名](#ctxstoragedomain--domainfacility)）在经过路由的后端之上打开已声明的领域。路由是领域插件的配置，绝不属于枢纽：`backend` 指定必填的默认路由，`routes` 按领域名逐个覆盖。`open(spec)` 按严格顺序执行，每一步失败都使整个调用失败：拒绝已打开或仍在关闭中的名称（`already-open`），解析路由（`backend-not-found`），要求后端具备 `kv` facet（`facet-unsupported`），打开 unit（后端的 `version-mismatch`/`malformed-medium` 原样透传），并按 spec 的 zod schema 校验每条已存储记录和 global（`invalid-record`，附带出错的表与键）。调用方拥有返回的句柄，并用 `Domain.close()` 释放它；插件卸载时仍处于打开状态的领域由 facility 负责关闭，已关闭领域的名称只有在拆除完全结束后才释放出来供重新打开。`get(name)` 是无类型的诊断查找，命中的是每个类型化句柄背后包内私有的 `DomainImpl` 运行时；`closeAll()` 是卸载路径。

## 变更事件：`domain/changed`

每次持久写入都发出一个事件，严格发生在后端确认持久性之后，顺序遵循该领域的写链（[事件条目](#domainchanged--emit)）：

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

`put`（插入、覆写和 global 写入）在 `value` 中携带新快照——绝不携带旧值；需要做差异比较的消费方自行保留上一份快照。`deleted` 是不携带值的墓碑。该事件是通知，不是事务参与者：发出时提交点已经过去，因此同步抛出的监听器会被兜住并记录一条警告，而不会让已经持久的写入被拒绝；发出的值等于发出时刻的内存态。该事件仅限进程内；跨进程的变更推送是一项已记录的限制（[包 README](../../packages/storage/storage-domain/README.zh.md)）。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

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
