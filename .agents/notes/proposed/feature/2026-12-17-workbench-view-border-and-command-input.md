# Agent Note: 场景工作台视图边框与命令台输入改造

Status: proposed

English | [中文](2026-12-17-workbench-view-border-and-command-input.zh.md)

## Problem

场景工作台（场景条 + 命令台/规划台/记忆库三个内置视图，落点 `packages/client/ui-workbench`）在浅色主题下验证出两个问题。本文自包含：不读其他笔记、不读原仓库也能照着做完。

**1. 面板没有边框线。** 视图面板的边框颜色写的是 `var(--dsw-alias-bg-layer-2)`，另一部分写的是 `var(--dsw-alias-border-default, var(--dsw-alias-bg-layer-2))`。查 `packages/client/ui-theme/src/styles/design-platform.css` 确认：`--dsw-alias-border-default` 在整个主题里没有定义，走 fallback；浅色主题下 `--dsw-alias-bg-layer-2` 解析为 `--dsw-static-neutral-bluish-00`，即 `rgb(255, 255, 255)` 纯白。白底面板、白边框、白背景，边界全部不可见，命令台截图里面板只剩文字浮在空白上。受影响的还有面板头分隔线、通知行分隔线、域 stage 的职责卡/交接面板，以及 `WorkbenchPage.module.css`（主面板整窗页）里同样的写法。另外卡片底色用的 `--dsw-alias-bg-layer-1` 浅色下同样是纯白，派单卡、指针卡、图例在白面板上没有可辨的底色。

**2. 命令台输入框不能输入。** `SceneViews.tsx` 的 composer 是一个 `<span>` 占位（`sceneData.ts` 里 `CHROME.cmd.placeholder` = 「命令台对话 · 未接线」），没有任何输入控件。涛哥要求命令台必须能输入。命令台当前唯一存在的真实写入口是共享层通知板：`scene-memory` 的 `postNotice(fromDomain, text)` 已实现（校验写回预算、原子写 `_shared/跨场景通知.md`、追加审计 `appendAudit('notice', fromDomain)`），但 `memory-remote` 只暴露了 `scenes()` / `notices()` 两个只读 RPC，浏览器侧没有写通路。

## Proposal

### 一、边框与底色（三个 CSS module）

主题 token 事实（全部来自 `design-platform.css`，双主题都在 `body` 上有定义）：

| token | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--dsw-alias-border-l2` | `rgba(0, 0, 0, 0.1)` | `rgba(255, 255, 255, 0.12)` | 分隔线/边框（本仓库已有 11 处 border 用它） |
| `--dsw-alias-bg-skeleton` | `rgba(0, 0, 0, 0.04)` | `rgba(255, 255, 255, 0.08)` | 卡片类浅底 |
| `--dsw-alias-bg-layer-1` / `bg-layer-2` | 纯白 | 纯白（深色为分层灰） | 不再用于浅色边框 |

改法（机械替换，三个文件统一）：

- `packages/client/ui-workbench/src/client/SceneViews.module.css`
- `packages/client/ui-workbench/src/client/WorkbenchEntry.module.css`
- `packages/client/ui-workbench/src/client/WorkbenchPage.module.css`

1. `var(--dsw-alias-border-default, var(--dsw-alias-bg-layer-2))` → `var(--dsw-alias-border-l2)`。`--dsw-alias-border-default` 未定义，fallback 整段删掉。
2. 其余所有 `1px solid var(--dsw-alias-bg-layer-2)` → `1px solid var(--dsw-alias-border-l2)`（含 `dashed` 变体、`border-bottom/left/right/top` 各方向）。
3. 卡片类 `background: var(--dsw-alias-bg-layer-1)` → `background: var(--dsw-alias-bg-skeleton)`，涉及 `SceneViews.module.css` 的 `.dispatch`、`.card`、`.ai`、`.ptr`、`.legend`、`.thumb`。`WorkbenchPage.module.css` 里 `background: var(--dsw-alias-bg-layer-2)` 的装饰底（`.bindBar`、`.panelBtn:hover` 等）一并换成 `bg-skeleton`，浅色下才有可见层次。
4. 面板本体 `background: var(--dsw-alias-bg-base)` 不动；`.core`/`.label` 的 `stroke: var(--dsw-alias-bg-base)` 不动。

### 二、命令台输入接线（输入即发通知板）

数据落点是真实文件 `_shared/跨场景通知.md`（本机 `C:\Users\hito\.dsh\data\memory\_shared\跨场景通知.md`），通知一行一条，格式 `- <ISO 时间>（来自 <发送方>）：<内容>`，发送方标签为「命令台」。不新增任何假数据。

**Host 侧：`packages/memory/memory-remote/src/index.ts`** 加第三个 `@Remote` 方法：

```ts ignore-check
/**
 * Post one notice to the shared cross-domain board from the workbench
 * command console. The store validates the write budget, appends the audit
 * entry, and the return carries the refreshed board text.
 * @param text - notice body, single line.
 * @returns the refreshed board text.
 */
@Remote
async postNotice(text: string): Promise<NoticeView> {
  await this.ctx.sceneMemory.postNotice('命令台', text)
  return { text: await this.ctx.sceneMemory.readNotices() ?? '' }
}
```

写回预算由 store 的 `validateWriteBack` 照常把关（`HANDOFF_WRITE_MAX_LINES` / `HANDOFF_WRITE_MAX_BYTES`，超限抛 `WRITEBACK_INVALID`），不需要在 RPC 层重复校验。

**Client 接线：`packages/client/ui-workbench/src/client/mount.ts`**，在 `ctx.inject(['remote','remote.memory'])` 作用域内加：

```ts ignore-check
/** Post a command-console notice to the shared board; true on success. */
const postNotice = async (text: string): Promise<boolean> => {
  const res = await scope.remote.memory.postNotice(text)
  if (!res.ok) {
    shared.set({ ...shared.getSnapshot(), error: res.error.message })
    return false
  }
  shared.set({ ...shared.getSnapshot(), notices: res.value.text, error: '' })
  return true
}
```

挂进两个注入面：

- `WorkbenchSceneFace`（`WorkbenchEntry.tsx` 定义）加字段 `onPostNotice: (text: string) => Promise<boolean>`，`mount.ts` 的 `face()` 返回值带上 `onPostNotice: postNotice`。
- `WorkbenchInjected`（`WorkbenchPage.tsx` 定义）加同名字段，main 槽的 `inject:` 带上。

**视图：`SceneViews.tsx` 的 `CommandView`**，props 从 `{ shared }` 改为 `{ shared, onPost }`；composer 换成真输入框：

```tsx
const [draft, setDraft] = useState('')
const [sending, setSending] = useState(false)
const send = (): void => {
  const text = draft.trim()
  if (text === '' || sending) return
  setSending(true)
  void onPost(text).then((ok) => {
    setSending(false)
    if (ok) setDraft('')
  })
}
```

```tsx
<div className={css.composer}>
  <div className={css.crow}>
    <span>＋</span>
    <input
      className={css.input}
      value={draft}
      placeholder={c.placeholder}
      onChange={e => { setDraft(e.currentTarget.value) }}
      onKeyDown={e => { if (e.key === 'Enter') send() }}
    />
    <button type="button" className={css.send} disabled={sending || draft.trim() === ''} onClick={send}>↑</button>
  </div>
</div>
```

`.send` 样式类已存在（圆形品牌色按钮）；`SceneViews.module.css` 需新增 `.input { flex: 1; border: none; outline: none; background: transparent; color: var(--dsw-alias-label-primary); font-size: 12px; font-family: inherit; }`，`.ph` 类随之删除。

两处调用点同步传参：`WorkbenchEntry.tsx` 的 `stage()` 与 `WorkbenchPage.tsx` 的 `builtinView()` 都改成 `<CommandView shared={shared} onPost={...} />`。

**文案：`sceneData.ts` 的 `CHROME.cmd`** 照实改写：

- `placeholder`: `'输入跨场景通知 · 回车发送'`
- `meta`: `'通知写入共享层通知板 · AI 对话未接线'`
- `aiSub`: `'command 域 · 未创建'` 保持不动（照实）。

**规划台不动**：planning 域尚未创建、没有真实写入口，composer 保持「未接线」占位文本，不放假输入框。

### 三、命令台路由说明

这次接的是通知板通路，不是清单第 8 项的广播派单：通知落盘后没有收件人、投递与回执，各场景能不能收到是后续批次的事。输入框 meta 文案照实写「通知写入共享层通知板」。

## Acceptance criteria

- 浅色主题下，命令台、规划台、记忆库、域 stage 的每个面板有可见边框与面板头分隔线；切换深色主题同样成立（`--dsw-alias-border-l2` 双主题取值）。
- 命令台输入框可输入；回车后通知板立即出现「命令台：<内容>」一行，`_shared/跨场景通知.md` 与 `_audit/写入日志.jsonl` 同步追加（action=notice，domain=命令台）。
- 超写回预算的文本被拒，输入不清空，信息条显示 `WRITEBACK_INVALID` 错误信息；通知板内容不变化。
- `pnpm run typecheck`、oxlint、`verify-client-ui-i18n`、`verify-css-selectors` 通过；`memory-remote` 变更带行为测试（成功落盘＋预算拒绝两例）。
- 编译验证入口：`pnpm run build:artifacts` 后跑 `pnpm run build:check`；本地起页面用 `pnpm dsh web`。

## Risks

- `memory-remote` 是浏览器可达的 RPC 面，新增 `postNotice` 等于把共享层通知板的写入权开放给 Web 前端；当前无鉴权区分，任何能连上的客户端都能追加通知。与既有 `scenes()`/`notices()` 同一信任级别，风险面限于共享层通知板这一份文件，且写回有预算校验与审计；广播派单（清单第 8 项）实现时需要把写入权限分级一起收口。
- 通知板是只增文件，输入框若被当聊天框高频使用会让文件增长更快；现有 `oversizeWarn` 红线机制负责报警，归档（清单第 5 项）落地前文件体量靠人工清理。
- 浅色主题下 `--dsw-alias-bg-skeleton` 只有 4% 黑，卡片区分度低；目标是「可辨」而非强调，若需要更强层次再升级到 `--dsw-alias-bg-module-platform`（浅色 `rgb(245, 246, 247)`）。

## Alternatives considered

- **边框改用硬编码色值**（如 `#d9d9d9`）：改动最快，但深色主题立刻失效，且绕开主题 token 体系；`--dsw-alias-border-l2` 本身就是为分隔线设计的双主题 token，直接用它是唯一不欠账的做法。
- **输入框接 AI 对话**（把命令台输入发给模型）：命令台的定位是宿主路由台（原仓库 `命令路由.mjs`，DSH 未移植），AI 对话通路要接会话/agent-loop，范围远大于本次修复；且清单第 8 项广播派单未实现，先接通知板是唯一有真实落点的写通路。
- **只做边框、输入等广播派单批次一起做**：输入是涛哥当场点名的要求，且通知板写入的后端能力已全部存在（`postNotice` 实现＋审计＋预算校验），只差一个 RPC 暴露；拆出来单独做不引入半成品。
