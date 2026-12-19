---
description: "Service that injects commands into the running QwenWorkCN desktop client input box and reads the matching turn's answer back from the conversation database, with a serial queue, secret gate, and markdown output, for maintainers composing the desktop bridge."
kind: "package-reference"
---

# @deepseek-ai/dsh-qwen-core

[English](README.md) | 中文

## Summary

`dsh-qwen-core` 提供 `ctx.qwen`，把运行中的千问办公桌面客户端当作本机能力来驱动：聚焦窗口，把一条命令粘贴进输入框（首页为居中输入框，已开会话为底部输入框），发送，到会话库确认入库，然后只读回「自己发出去的那一轮」。单飞队列保证唯一输入框不接并发命令；机密闸在粘贴前就拒发带凭证的命令。回答按「发送文本精确匹配 + 发送时刻」双重判定，且只认已完成（`finish` 有值或 `time.completed` 存在）的助手消息——旧会话的旧回答绝不会被当作本轮结果返回。空回答抛具名错误而不是瞎猜；长回答不进对话，由消费方落盘。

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

挂载在装有千问办公桌面客户端（QwenWorkCN）的 Windows 主机上，PATH 里有 Python 3（纯标准库）且应用已登录。驱动脚本随包发布；不需要第三方 Python 模块。

### Layout on disk

桥自有状态全部落在 `$DSH_HOME/data/qwen/` 下：

| Path | Content |
|---|---|
| `产物/` | 消费方写入的 Markdown 回答 |
| `体检/` | 体检报告，按次追加 |

桌面应用自己的状态在 `~/.qwenworkcn/` 下；问答记录读自 QwenWork 的 flash-cli 会话库 `~/.qwenworkcn/.harness/flash-cli/qwenwork/qwenwork.db`（SQLite 的 `message` / `part` 表，只读打开），桥不写不删。

### The ask flow

`ask(text, model?)` 把命令排进单飞队列，然后跑一轮：把千问办公窗口带到前台，把命令粘贴进输入框并回车（首页用居中输入框；已打开会话时用底部输入框；窗口按进程 `QwenWorkCN.exe` 定位，因为标题会随会话名变化），随后到会话库里确认这条用户消息确实入库（未入库就换另一套坐标重试）。`model` 参数保留：应用的模型目录是加密存储的，驱动今天既读不到也切不了模型，保持客户端当前模型。每个失败阶段都有具名错误码（`WINDOW_NOT_FOUND`、`INJECT_FAILED`、`ANSWER_TIMEOUT`、`ANSWER_EMPTY`）。

### Per-turn read-back safety

一轮只有同时满足这些才被采纳：会话库中有一条 `role=user` 消息创建于发送时刻附近、其文本以发送文本结尾（应用会在用户文本前加 host context）；回答取该轮之后最新一条已完成（`finish` 或 `time.completed`）的 `role=assistant` 消息的 text 部分，`reasoning` 部分不算。进度片段、其它会话的轮次、之前提问的轮次一律忽略。`tests/round-match.spec.ts` 用合成的 `qwenwork.db` 夹具驱动随包脚本，把这条约束锁死。

### Geometry and calibration

驱动按窗口矩形的比例定位输入框（首页 `QW_INPUT_RX` / `QW_INPUT_RY` 默认 0.50 / 0.52；会话内 `QW_CHAT_INPUT_RX` / `QW_CHAT_INPUT_RY` 默认 0.45 / 0.86），窗口移动或缩放仍然有效。默认值在 896x803 窗口、第二屏上测得；另有 `QW_PROCESS_NAME`、`QW_WINDOW_TITLE`（仅回退用）和 `QWENWORK_CONFIG_DIR` 可覆盖。改完跑一次 `qwen_probe`。

### Secrets

`assertNoSecrets` 和 `assertNoSecretShapes` 在碰窗口之前就拒绝带密码、token、身份证号、银行卡号、手机号、验证码的命令。

### Compose it

```yaml
- id: qwen
  name: '@deepseek-ai/dsh-qwen-core'
- id: qwen-tools
  name: '@deepseek-ai/dsh-qwen-tools'
```

工具包在这个服务上注册面向模型的工具族。

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

store 持有单飞队列、提问状态机和结果状态。纯函数——Markdown 命名、围栏剥离、机密形状——各占独立模块，不碰服务状态。

### Design

- **One window, one queue.** 桌面输入框不能接并发命令，所有提问和体检都串在同一条 promise 链上。
- **Match by sent text, not by recency.** 回读只认「user 行等于实际发送文本、且发送时刻是本轮」的那一轮；旧会话或上一次提问的已完成回答永不返回。
- **Turn-end marker.** 只有已完成（`finish` 有值或 `time.completed` 存在）的助手消息算完成；推理、进度片段和未结束的流都跳过。
- **Additive writes only.** 回答和报告写在 harness home 下；应用自己的文件对桥只读。
- **Structured seams for tests.** 流程消费结构化的 `Driver` 接口，整个状态机可以对着假桌面跑，不用起应用。

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Service registration and public exports |
| [`src/store.ts`](src/store.ts) | Serial queue, ask/probe/models operations, result state |
| [`src/flow.ts`](src/flow.ts) | Ask state machine over `Driver` |
| [`src/driver.ts`](src/driver.ts) | Python driver subprocess adapter |
| [`scripts/qwen_driver.py`](scripts/qwen_driver.py) | Win32 focus/click/clipboard/keys and per-turn session-log reader |
| [`src/text.ts`](src/text.ts) | Markdown output naming and fence stripping |
| [`src/secrets.ts`](src/secrets.ts) | Secret keyword and digit-shape gates |
| [`src/errors.ts`](src/errors.ts) | `QwenError` codes |
| [`src/types.ts`](src/types.ts) | Driver surface, outcomes, and wait policy |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Tools package](../qwen-tools/README.zh.md) — the model-facing tool family over this service.

-----

<a id="model-experience"></a>
## Model Experience

### QwenWork desktop bridge tools

#### What the model sees

服务本身不构造模型请求、不注册工具。挂上 `dsh-qwen-tools` 后，模型看到 `qwen_ask`、`qwen_status`、`qwen_probe`。提问结果带输出文件路径、字数、耗时、来源会话日志和 600 字预览；回答全文留在磁盘的 Markdown 文件里。

#### Token effect

服务自身不贡献 token。挂上的工具把描述加进工具清单；每次提问结果只含预览加文件元数据，回答长度不进对话。

#### KV Cache effect

服务不贡献请求 token，也不改变缓存复用。工具描述在注册时固定；提问结果追加新文本，不改写之前的对话。

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


这些限制描述当前服务契约，不是任务清单。

- **Windows desktop only** — 驱动通过 ctypes 走 Win32 调用，需要千问办公桌面客户端在运行且已登录。
- **Geometry-coupled** — 输入框和发送位置跟着应用当前布局走；UI 改版或特殊显示缩放需要通过环境变量重标定坐标。
- **No model switching** — 应用的模型目录是加密存储的，驱动无法列出或切换模型；提问保持客户端当前模型。
- **One-shot text commands** — 流程粘贴纯文本并读匹配轮次的回答；应用内多轮上下文、文件上传、应用侧会话选择不在本版本范围内。

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
