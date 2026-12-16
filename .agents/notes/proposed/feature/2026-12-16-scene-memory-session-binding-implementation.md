# Agent Note: 场景记忆会话级绑定与换会话协议 · 跨机实现交接

Status: proposed

## Problem

场景记忆三包（`packages/memory/`）与认领工具（`packages/memory/tool-memory/`）已落地，但绑定是**进程级**：`SceneMemoryStore.useDomain` 把域名写进 `controlRoot()/current-domain` 标记文件，`summaryCache` 全进程单份，注入层 `context-memory` 读的也是这份单缓存。一个服务进程跑多条会话时必然串台。

机主（涛哥）已拍板：绑定改**会话级**，设计照原项目（淋雨家工作台）搬。本笔记是完整交接——任何一台机器 clone 本仓库后，只读这一篇即可独立实现，不依赖原工作台仓库（`E:\workspace\github\luanyujia-workbench`，本机路径，别处不存在）。逐项机制评估见[移植评估笔记](2026-12-16-workbench-mechanism-porting-assessment.md)；前端外壳原型已定稿在 `design/workbench-shell.html`（场景配置结构与本文实现同构）。

## Proposal

### 〇 · 设计原则（机主已拍板，实现时不重新讨论）

1. **认领 = 抢占**。一个域同时只被一条会话持有；新会话认领即接管，旧会话收到一次性提示。工作台原话依据：「凡是全局唯一的东西，都不许被两个面板共用」。
2. **绑定的真相源落盘**。绑定表是唯一事实；认领、换会话后回写。对应工作台的场景 json 三字段 + 换会话回写。
3. **换会话是原子操作**：空跑预览 → 新鲜度闸 → 四步 → 自检报告。工作台教训：「只要有一处没做，下次开场就会对不上号」。
4. **验证闭环**。绑定成功 ≠ 生效；注入段与工具输出必须带域指纹、会话 id、§〇 新鲜度——把「我以为绑上了」变成「能看到绑上了」。
5. **仓库只写中文**（机主 2026-12-16 规则）；commit message 中文。
6. **数据一条不删**（机主铁律）：旧 `current-domain` 文件迁移时**只复制、原样保留**；`unbindSession` 只能删调用会话自己的绑定行，不得波及任何域内数据。

### 一 · 现状接口（已核对，2026-12-16 代码）

`packages/memory/scene-memory/src/store.ts`：

| 接口 | 现状 | 会话级改造后 |
|---|---|---|
| `useDomain(domain): Promise<UseResult>` | 写 `current-domain` 标记 + 刷 `summaryCache`（进程级） | 保留为兼容薄壳，内部转 `bindSession` |
| `claimBySession(sessionId): Promise<ClaimResult \| undefined>` | 先查 `currentDomain()`（进程级幂等）→ 遍历域匹配身份卡 → `useDomain` 绑定 | 幂等改查绑定表；命中卡时执行抢占流程 |
| `currentSummary()` / `refreshSummary()` | 全进程单份 `summaryCache` | 改 `summaryFor(sessionId)`；摘要按域缓存（缓存键 = 域名） |
| `handoffAge(domain)` / `HANDOFF_FRESH_WINDOW_MS`（types.ts） | 已有 | 换会话新鲜度闸直接复用 |
| `atomicWrite` | 已有 | 绑定表写入复用 |
| `appendAudit(action, domain, meta)` | 已有（写 `_audit/写入日志.jsonl`） | 认领、抢占、换会话都记一条 |

`packages/memory/context-memory/src/index.ts`：section 的 text 回调 `() => sectionText(ctx)` 同步读缓存。system-prompt 的组装上下文**已带会话**：`AssembleContext.session?: Session`（`packages/core/system-prompt/src/index.ts`，已核对），text 回调签名是 `(assembly) => string`，`assembly.session.id` 即当前会话 id——注入层改会话级**不需要动 system-prompt 包**。

`packages/memory/tool-memory/src/index.ts`：`memory_claim` / `memory_setup` 两个模型工具，固定系统提示段驱动开场认领。

### 二 · 实现步骤（每步一个中文 commit）

**第 1 步：绑定表（scene-memory）**

- 位置：`<memoryRoot>/_shared/session-bindings.json`（控制层，在任何域之外）。
- 结构：

```json
{
  "bindings": {
    "session-9f21c4": { "domain": "行情盯盘", "boundAt": "2026-12-16T18:00:00.000Z", "fingerprint": "a1b2c3d4e5f6" }
  }
}
```

- 新增方法：`bindings(): Promise<Map<string, BindingRow>>`、`bindSession(sessionId, domain): Promise<UseResult>`、`bindingFor(sessionId): Promise<string | undefined>`、`unbindSession(sessionId): Promise<void>`（只删本会话行）。
- 并发：读-改-写包进一个串行 promise 链（`this.bindingsQueue = this.bindingsQueue.then(...)`），写用 `atomicWrite`。
- 迁移：读表时若表不存在且 `current-domain` 存在——把该域名复制为表中「当前进程主会话」的行（会话 id 用进程主会话的 id；CLI 单会话进程即该会话），**`current-domain` 文件原样保留不删**，此后绑定表为唯一真相。

**第 2 步：store 会话级接口**

- `bindSession(sessionId, domain)`：校验域存在 → 写表 → 刷该会话摘要 → 审计。`useDomain` 内部转它。
- `claimBySession` 重写三分支：
  1. 幂等：`bindingFor(sessionId)` 命中 → 原样返回；
  2. 抢占/认领：某域身份卡 `sessionId` 匹配 → 若绑定表里该域已被**别的**会话持有，先给旧会话挂一次性接管提示（见第 3 步），再更新绑定表为本会话、身份卡重盖新 sessionId（回写）、审计 `claim-takeover`；
  3. 未命中 → 返回 `undefined`（调用方报域清单与身份索引，不代机主猜归属）。
- `summaryFor(sessionId): HandoffSummary | undefined`：查表 → 按域摘要缓存取；被接管的旧会话首次调用返回一条一次性提示文本（提示后清除标记）。
- `/memory use`（command-memory）：从命令执行上下文取当前会话 id 传入 `bindSession`。实现时先确认 command-memory 的执行上下文是否携带 session；若不带，从 agent 句柄取（tool-memory 里已有 `exec.agent.id` 先例）。

**第 3 步：注入按会话查（context-memory）**

- text 回调改 `(assembly) => assembly.session === undefined ? '' : sectionTextFor(assembly.session.id)`。
- 同步回调 + 异步刷新的矛盾：保留缓存策略——`summaryFor` 同步读 per-session 缓存 map，miss 时返回空并后台触发 `refreshSummaryFor(sessionId)`（下一轮组装到位）。每条会话首次注入空一轮，可接受；在 Risks 里盯着。
- 删掉 `apply` 里的全局 `void ctx.sceneMemory.refreshSummary()`。

**第 4 步：tool-memory 更新 + 验证闭环**

- `memory_claim` 返回值增加 `fingerprint`（域指纹前 12 位）与 `bound_session`；抢占时返回体标 `takeover: true` 并附旧会话 id。
- 新增 `memory_check`（验证闭环，对应工作台「诊断小字 + 截图」）：返回当前会话绑定的域、指纹、§〇 年龄、新鲜度判定、绑定表本会话行。注入段固定带一行「域 <域名> · 指纹 <f12> · §〇 <n> 分钟前」。
- 系统提示段文案同步更新：开场认领；认领后向机主复述「已认领 <域>（指纹 xxxx）」。

**第 5 步：换会话命令 `/memory rotate`（command-memory）**

- **默认空跑**：打印计划——当前域、§〇 年龄与新鲜度判定、将执行的动作清单；**`--go` 才真动**（工作台原设计：`换会话.mjs <面板id>` / `--go`）。
- 新会话 id 由参数 `--new-session <id>` 传入：DSH 的会话创建/归档走前端与 CLI 原生能力（与工作台脚本替壳建会话不同，这是有意的分工——rotate 只管记忆侧）。
- 真换四步（工作台语义照搬）：
  1. 新鲜度闸：`handoffAge(domain)` 超 `HANDOFF_FRESH_WINDOW_MS` → 拒绝执行，提示「先写 §〇 或加 `--force`」；
  2. 绑定表本会话行迁移到 `--new-session`，旧行删除（只删这一行）；
  3. 身份卡重盖新 sessionId（回写真相源）；
  4. 跑一次 `check` 级自检 + 审计 `rotate`，透出完整报告。
- 零散会话（无域绑定）参照工作台 `--stray`：按会话名处理，本期可不做，留待真实需求。

### 三 · 前端对接（本笔记只定接口，UI 已定稿）

`design/workbench-shell.html` 即外壳设计稿：场景 = 一份配置、面板 type 分发渲染、AI 面板头部绑定诊断条（绿 = 绑定且 §〇 新鲜 / 琥珀 = 临期 / 红 = 未认领 + 教育空状态）。正式落进 `apps/web` 时另立批次；届时面板与会话一一对应，诊断条数据源就是本文的 `memory_check` / 绑定表。

## Alternatives considered

- **session format 加字段存绑定**：否。bump `SESSION_FORMAT_VERSION` 门槛重且影响历史会话；绑定属记忆控制层，放 `_shared/` 即可。
- **绑定留进程级、用多进程隔离**：否。web/desktop 单服务进程多会话，进程级必串台；工作台当年共用分区的 8 秒对刷事故就是同型问题。
- **身份卡存 sessionId 数组允许共享**：否。机主拍板抢占；「总管域两面板共用」真出现再升级。

## Acceptance criteria

vitest（参考 `packages/memory/scene-memory/tests/store.spec.ts` 现有写法），用例清单：

1. `bindSession` 写表 / `bindingFor` 读回 / `unbindSession` 只删本会话行；
2. `claimBySession`：已绑定幂等、身份卡匹配新绑定、全未命中返回 `undefined`；
3. 抢占：旧会话绑定行被替换、旧会话 `summaryFor` 首次返回接管提示且只一次、身份卡 sessionId 更新、审计含 `claim-takeover`；
4. 迁移：`current-domain` 存在且表不存在 → 表生成、`current-domain` 原样保留；
5. context-memory：两个 sessionId 组装出不同摘要（其一可为空）；
6. rotate：空跑不动任何文件；`--go` 迁移绑定行并回写身份卡；超新鲜窗拒绝；`--force` 放行；
7. 并发：两次 `bindSession` 同时发起不丢写。

- `npx vitest run packages/memory` 全绿；`pnpm run verify-agent-note-format` 通过。
- 契约不变：域布局、`_audit` 审计、check 两级分级、只增历史。
- 不新增删除用户数据的代码路径；`current-domain` 与全部域内文件保留。

## Risks

- **注入首轮空**：同步 text 回调 + 异步刷新，每条会话首次组装可能拿不到摘要，下一轮到位。若实机观感差，改为 session 启动事件上预刷新（`ctx.on('session', ...)` 级联），不要改回全局单缓存。
- **双语 pairing gate**：本篇按机主中文规则单写中文；`verify-translation-pairing` 会拦（同评估笔记，处理方式由机主定）。
- **本机环境性失败与实现无关**（换机器后按实际环境重新判断）：Windows `core.symlinks=false` 使 `verify-cordis-config` 误报 profile 符号链接；`verify-node-next-types`、`verify-client-package-consumer-types` 在本机 tsc 静默失败（干净 master 同样挂）；`build:artifacts` 的 C# 项（cua-animations）需新版 .NET SDK。以 CI Linux 为准。
- **本机 webai 在途改动未提交**（另一条会话的工作，与本任务无关）：实现时不要动 `packages/webai/`、`packages/client/ui-webai/` 的未提交修改。
- **command-memory 命令上下文的会话 id 获取方式未最终验证**（第 2 步留了确认点）：若命令面拿不到会话 id，从 agent 句柄取或经 store 暴露进程主会话注册接口，实现时定。
