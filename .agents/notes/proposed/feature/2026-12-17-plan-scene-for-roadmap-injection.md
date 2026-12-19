# Agent Note: 规划台（planning）— 让待实现清单进入开场注入 · 实现交接

Status: proposed

English | [中文](2026-12-17-plan-scene-for-roadmap-injection.zh.md)

## Problem

待实现清单写在 Agent Note 里（`.agents/notes/proposed/feature/2026-12-17-scene-memory-remaining-worklist.md`，下称"清单"）。Agent Note 不自动进上下文：全仓只有 AGENTS.md 第 11 行链了 `2026-12-16-workbench-mechanism-porting-assessment.md`，没有任何文件链到清单。结论已核对：DSH 开场读不到这份规划，人每次给路径/关键词/贴内容才能让它看到。

机主（涛哥）定方向：不链接 AGENTS.md，改用一个**规划台**承载规划，借场景记忆把内容注入开场。本笔记是自包含交接——clone 仓库后只读这一篇即可实现，不依赖本机工作台仓库（`E:\workspace\github\luanyujia-workbench`，别处不存在）。

### 目标状态

- 建一个域 `planning`（规划台），把清单里"要干什么、排到哪一批"写进该域 §〇 的 `next` / `blockers`。
- 会话认领 `planning` 后，`context-memory` 注入段按会话 id 读出这份摘要，开场即可见，不再需要给路径。
- 前端外壳 `design/workbench-shell.html` 的 `SCENARIOS` 加同名 `planning` 项，面板展示清单状态（同构配置文本）。
- 清单 Agent Note 保留"为什么这么定、放弃了什么"；场景记忆只放"要干什么、排到第几批"，两边不重复正文。

### 边界（机主已确认，实现时遵守）

1. 场景记忆按域隔离：认领 `planning` 时可见，在其他域干活看不到。这是场景主权的设计，不是缺陷。若将来要"任何场景都能看到待办"，那是共享层的事（待办板 / 分诊板），另立批次。
2. **数据一条不删**（机主铁律）：不新增任何删除用户数据的路径；建域、写 §〇 都走只增/覆盖写 + 归档，不删既有文件。
3. **不写没测过的能力承诺**：本笔记只描述代码现状与可落地的改动。
4. 语种：仓库现行双语规范；本篇先单中文（同批 12-16/12-17 笔记写法），配对处理方式见 Risks。

## Proposal

### 一 · 关键事实（已在 2026-12-17 代码核对，不要重新假设）

注入链路是现成的，只缺"写 next 的入口"。逐环核对如下：

| 环节 | 文件 / 符号 | 现状 |
|---|---|---|
| 注入注册 | `packages/memory/context-memory/src/index.ts` | `sectionText(ctx, assembly)` 读 `ctx.sceneMemory.summaryFor(assembly.session.id)`，无会话返回空 |
| 注入渲染 | `packages/memory/scene-memory/src/handoff.ts` `renderSummaryText` | 首行 `场景记忆<域·指纹·§〇 新鲜度>：`，随后逐条 `下一步：<text>`、`卡点：<text>` |
| 摘要来源 | `handoff.ts` `summarizeHandoff` | **只读 `handoff.next` 与 `handoff.blockers`**；`projects` / `changes` / `lastHandover` 都不进注入段 |
| 字节上限 | `store.ts` `INJECTION_MAX_BYTES = 512` | 超出按条截断，`truncated: true`，注入尾行提示"/memory 查看" |
| §〇 结构 | `types.ts` `Handoff` | `{ lastHandover, projects, changes, next: {text}[], blockers: {text}[], updatedAt? }`；`交接.md` 是渲染产物，非第二真相源 |
| 按会话绑定 | `store.ts` `summaryFor(sessionId)` / `refreshSummaryFor` | 摘要按会话查绑定表；绑定时显式刷新，命中即生效 |

**缺口**：现有写 §〇 的命令 `/memory handover`（`command-memory/src/index.ts:78-92`）只往 `changes` 追加一条，**从不写 `next` / `blockers`**；`tool-memory` 里也没有写 next 的工具。所以"把规划写进下一步栏"目前没有任何现成入口——这是实现要补的第一件事。

`writeHandoff(domain, handoff, sessionId?)`（`store.ts:528`）是完整覆盖写入口，含主权校验、字节校验、写前归档快照、审计，可直接复用。

### 二 · 实现步骤

**第 1 步：给 §〇 的 next / blockers 补写入口（scene-memory + command-memory）**

在 `command-memory` 加一个命令（建议 `/memory plan`，与 `handover` 区分语义），把文本写进 `next` / `blockers`：

- 读当前 §〇：`ctx.sceneMemory.readHandoff(domain)`；
- 组装新 §〇：`{ ...current, next: [...], blockers: [...] }`（追加或覆盖由参数决定，默认追加、保留既有条目，不删）；
- 写回：`ctx.sceneMemory.writeHandoff(domain, nextHandoff, invocation.agent.id)`；
- 写后显式刷新该会话摘要：`ctx.sceneMemory.refreshSummaryFor(invocation.agent.id)`——否则注入段要等下一轮才到位。
- 主权校验由 `writeHandoff` 内的 `assertWritable` 负责，不另写一套。
- 遵守 512 字节硬上限：`next` / `blockers` 的总渲染长度超限时按条截断并在命令输出里提示，不静默丢弃。

同步在 `memory_board` / `memory_plan` 模型工具（`tool-memory`）暴露同一能力，供模型在会话里直接更新，无需 shell 命令。写入后同样调 `refreshSummaryFor`。

**第 2 步：建 `planning` 域并灌入清单摘要（数据操作，不是代码）**

用现成工具建域、盖身份卡、绑定（参考已实现笔记 `2026-12-16-scene-memory-session-claim-tools.md`）：

- `/memory init planning` — 建骨架（`handoff.json` / `交接.md` / `decisions.md` / `index.md` / `projects/` / `archive/`），已存在则不改任何文件。
- `/memory stamp --session <id> ...` 或 `memory_setup` — 盖身份卡，duties 至少三条，例如"维护待实现清单 / 排定实施批次 / 跟踪各项验收"。
- `/memory use planning` 或 `memory_claim` — 绑定会话，注入段当轮带出域指纹。
- 用第 1 步的新入口，把清单摘要写进 `next` / `blockers`。`next` 每条一句、短句、带批次号，例如：`第 1 步 共享层补齐：areas 表、宿主画像、§一§二骨架、专属技能字段`；`第 2 步 规则层：授权强度分级与 observe 模式（清单第 9 项）`。`blockers` 放待定项，例如 `双语配对门禁处理方式待机主定`。条目数量按 512 字节预算控制，详细正文留在清单 Agent Note，`next` 只放指针 + 一句话。

**第 3 步：前端外壳加 `planning` 场景（design/workbench-shell.html）**

在 `SCENARIOS` 数组加一项（现有 `command` / `hangqing` / `xiezuo` / `kaifa`，结构与它们同构）：

- `id: 'planning'`，`name: '规划台'`；
- 面板：`harness`（AI · 规划台，`bind.domain:'planning'`，`hint` 给一句如「按批次列出待实现项」）+ `todo`（待实现清单，按批次分组）+ `notice`（验收 / 门禁动态）+ `preview`（清单正文指针，注明完整决策看 Agent Note）。
- 复用现有渲染器五种 type（harness / todo / notice / dispatch / preview），不新增 type；若要展示回执才加 `inbox`。
- 这是外壳原型，不入 `apps/web`；正式落地另立批次（同 12-16 交接笔记的分工）。

**第 4 步：自检与验证闭环**

- 用 `memory_check` 验证：认领后返回域 = planning、指纹、§〇 年龄、新鲜度判定；注入段带同一指纹。
- `/memory check` 应报 planning 骨架完整；`/memory map` 能看到 planning 身份卡。
- 写一条 next 后，下一轮组装的注入段应立刻出现该条（验证 `refreshSummaryFor` 生效）。

## Alternatives considered

**在 AGENTS.md 加链接指向清单**：机主明确否决。AGENTS.md 是入口，加链接等于让每次开场都读整份长规划，占上下文；规划台只在认领时注入，按需加载。

**把清单正文整篇塞进 §〇**：否。注入段硬上限 512 字节，超出被截断；且清单正文含"为什么 / 替代方案 / 风险"，是 Agent Note 的职责。§〇 只放指针 + 一句话摘要，正文留在清单。

**用共享层待办板（`_shared/待办.json`）承载**：否。待办板不进开场注入段，达不到"不用给路径就能看到"的目标；且它是跨场景的活，规划台是单场景资产。

**改 `handover` 命令让它也写 next**：否。`handover` 语义是"补一条变更 + 归档旧 §〇"，与"维护待办指针"不同；混在一个命令里会让每次交接都动 next。新增独立入口更清楚。

## Acceptance criteria

1. 新建命令 / 工具能把文本写入 §〇 的 `next` / `blockers`，且保留既有条目（只增不删）；写入后同会话注入段当轮出现该条。
2. 注入段格式正确：`场景记忆域 planning · 指纹 <f12> · §〇 <n> 分钟前：` 领头，`下一步：` / `卡点：` 逐条跟随。
3. 超 512 字节时按条截断并标注 truncated，命令输出有提示，不静默丢内容。
4. 跨域写 next 被 `DOMAIN_FOREIGN` 拒绝（由 `assertWritable` 保证）。
5. `planning` 域骨架完整，`/memory check` 无 problem 级发现；身份卡 duties ≥ 3。
6. 前端外壳 `planning` 场景渲染正常，五种复用 type 无缺失，不新增渲染器。
7. `npx vitest run packages/memory` 全绿；`pnpm run verify-agent-note-format` 通过；`pnpm run typecheck` 通过。
8. 全程无删除用户数据路径；既有域、`current-domain`、全部域内文件保留。

## Risks

- **注入首轮空**：`summaryFor` 同步读缓存，未命中返回空并异步回填；第 1 步的 `refreshSummaryFor` 是为消除这一轮延迟。若仍出现首轮空，检查绑定时是否调了刷新，不要退回全局单缓存。
- **清单成为第二真相源**：§〇 摘要与清单正文若都可编辑，会漂移。约定：清单管正文与决策，planning 的 §〇 只管"当前批次 + 下一步指针"，二者用词对齐；改动规划先改清单再同步 §〇。
- **双语 pairing gate**：本篇单中文，`verify-translation-pairing` 会拦（同批 12-16/12-17 笔记同样处理）。两种收口方式：补一份 `.zh.md` + `.i18n.yaml` 配对，或按机主决定放宽 proposed 类的 gate。
- **命令名冲突**：`/memory plan` 为建议名，实现前确认 `command-memory` 与 `tool-memory` 中无同名；若有，改名并在本笔记记录。
- **本地环境性失败与实现无关**（换机器后按实际环境重新判断）：Windows `core.symlinks=false` 使 `verify-cordis-config` 误报 profile 符号链接；`verify-node-next-types`、`verify-client-package-consumer-types` 在本机 tsc 静默失败（干净 master 同样挂）；以 CI Linux 为准。
- **本机 webai 在途改动未提交**（另一条会话的工作，与本任务无关）：不要动 `packages/webai/`、`packages/client/ui-webai/` 的未提交修改。
