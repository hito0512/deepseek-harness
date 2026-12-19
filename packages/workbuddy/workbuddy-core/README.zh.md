---
description: "把命令注入本机 WorkBuddy 桌面客户端输入框并从会话日志回读回答的服务，带单飞队列、机密闸、模型切换与 Markdown 落盘，供维护者组装桌面桥。"
kind: "package-reference"
---

# @deepseek-ai/dsh-workbuddy-core

[English](README.md) | 中文

## 概述

`dsh-workbuddy-core` 提供 `ctx.workbuddy`，把运行中的 WorkBuddy 桌面客户端当成一项本地能力：置前窗口、把一条命令粘贴进输入框、发送，再从会话日志读回完成的回答。单飞串行队列让同一个输入框不会同时收到多条命令；机密闸在粘贴之前就拒掉带凭据的命令。可选的模型名会在提问前切换应用模型。空回答抛出具名错误，不返回猜测；长回答不进对话，由消费方落盘。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与待办工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在 Windows 上运行着 WorkBuddy 桌面客户端的宿主里挂载该服务，PATH 上需要有 Python 3（仅标准库），且应用已登录。然后直接调用它。

### 磁盘布局

桥的所有状态位于 `$DSH_HOME/data/workbuddy/`：

| 路径 | 内容 |
|---|---|
| `产物/` | 消费方写入的 Markdown 回答和截取内容 |
| `体检/` | 体检报告，每次运行一个 Markdown 文件 |

WorkBuddy 自身的模型列表与会话日志由应用管理，不在桥的目录里。

### 提问流程

`ask(text, model)` 把命令排到单飞队列上，置前桌面窗口，可选切换模型，然后把命令粘贴进输入框并回车，最后轮询会话日志，读取发送时刻之后第一条完成的 assistant 回答。比发送标记更新且非空的回答会连同模型名和来源日志一起返回；空结果抛 `ANSWER_EMPTY`。每个失败阶段都带具名错误码（`WINDOW_NOT_FOUND`、`MODEL_NOT_FOUND`、`INJECT_FAILED`、`ANSWER_TIMEOUT`、`ANSWER_EMPTY`）。

### 坐标与校准

驱动按窗口矩形比例定位输入框、模型菜单和发送动作，窗口移动或缩放后仍可用。默认值在 2560x1440 / 125% 的显示器上测得；其它显示比例可通过环境变量 `WB_INPUT_RX`、`WB_INPUT_RY`、`WB_MODEL_RX`、`WB_MODEL_RY`、`WB_SEND_RX`、`WB_SEND_RY` 覆盖坐标。改动后运行一次 `workbuddy_probe` 体检。

### 机密闸

`assertNoSecrets` 与 `assertNoSecretShapes` 在触碰窗口之前拒掉带密码、token、身份证号、银行卡号、手机号或验证码的命令。

### 组装方式

```yaml
- id: workbuddy
  name: '@deepseek-ai/dsh-workbuddy-core'
- id: workbuddy-tools
  name: '@deepseek-ai/dsh-workbuddy-tools'
```

tools 包注册面向模型的工具族。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

Store 持有单飞队列与提问状态机。纯函数（Markdown 命名、围栏剥离、机密形状）放在各自模块，不持有服务状态。

### 设计

- **一个窗口，一条队列。** 桌面输入框无法并发接收命令，所有提问与体检串在同一条 promise 链上。
- **按时间戳取基线。** 只有会话日志条目比发送标记更新时才算回答，因此不会返回上一次的答案。
- **只做增量写入。** 回答落在 harness home 下；应用自身的文件对桥只读。
- **可测试的结构缝。** 流程消费结构化 `Driver` 接口，整套状态机可在不启动应用的情况下用假桌面驱动。

### 源码映射

| 文件 | 作用 |
|---|---|
| [`src/index.ts`](src/index.ts) | 服务注册与公开导出 |
| [`src/store.ts`](src/store.ts) | 单飞队列、提问/体检/模型操作、结果状态 |
| [`src/flow.ts`](src/flow.ts) | 基于 `Driver` 的提问状态机 |
| [`src/driver.ts`](src/driver.ts) | Python 驱动子进程适配器 |
| [`scripts/wb_driver.py`](scripts/wb_driver.py) | Win32 置前/点击/剪贴板/按键与会话日志读取 |
| [`src/text.ts`](src/text.ts) | Markdown 输出命名与围栏剥离 |
| [`src/secrets.ts`](src/secrets.ts) | 机密关键词与数字形状闸 |
| [`src/errors.ts`](src/errors.ts) | `WorkBuddyError` 错误码 |
| [`src/types.ts`](src/types.ts) | Driver 接口、结果与等待策略 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [工具包](../workbuddy-tools/README.zh.md) — 基于该服务的面向模型工具族。

-----

<a id="model-experience"></a>
## 模型体验

### WorkBuddy 桌面桥工具

#### 模型看到什么

服务本身不构造模型请求，也不注册工具。组合 `dsh-workbuddy-tools` 后，模型看到 `workbuddy_ask`、`workbuddy_models`、`workbuddy_status` 与 `workbuddy_probe`。一次提问结果携带输出文件路径、字数、用时、模型名、来源会话日志和 600 字预览；完整回答留在磁盘的 Markdown 文件里。

#### Token 影响

服务本身不贡献 token。组合的工具把各自描述加入工具清单；每次提问结果限定为预览加文件元数据，回答长度不会撑大对话。

#### KV 缓存影响

服务不贡献请求 token，也不改变缓存复用。工具描述在注册时固定；提问结果追加新文本，不改写此前的对话。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


这些限制描述当前服务契约，不是任务清单。

- **仅 Windows 桌面** — 驱动通过 ctypes 调用 Win32，需要 WorkBuddy 桌面客户端运行且已登录。
- **依赖坐标** — 输入框与菜单位置跟随应用当前布局；界面改版或非常规显示比例需通过环境变量重新校准坐标。
- **一次性文本命令** — 流程粘贴纯文本并读取最新完成的回答；应用内多轮上下文、文件上传与应用侧会话选择不在本版本范围。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景 — 点击展开</summary>

无。

</details>
