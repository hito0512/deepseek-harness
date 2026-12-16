# Agent Note: 场景记忆的会话认领工具

Status: implemented

[English](2026-12-16-scene-memory-session-claim-tools.md) | 中文

## Problem

场景记忆三包接上一个会话之前需要敲命令：`/memory init` 建骨架、`/memory stamp --session` 盖身份卡、`/memory use` 绑定进程。机主不可能每条会话都记住这套顺序；这套骨架的来源（工作台部署）本来就是模型在开场自己认领身份。

## Decision

`@deepseek-ai/dsh-tool-memory` 新增两个模型工具与一段系统提示，随 `dsh-base` bundle 挂载。

`memory_claim` 无参数。它调用 `SceneMemoryStore.claimBySession(sessionId)`：已绑定的进程原样返回当前域；否则绑定身份卡里盖着调用方会话 id（`exec.agent.id`，与工作台部署的 `$env:DSH_SESSION_ID` 同源）的第一个域，并向审计日志追加一条 `claim`。认领结果包含身份卡（标题、职责、边界）与 §〇 交接全文；未命中时返回域清单与身份索引，模型把选项报给机主，不代机主猜归属。绑定会刷新摘要投影，`context-memory` 的注入段从同一轮起就带上该域。

`memory_setup` 在机主要求新建场景时一次完成：`initialize`（不触碰已有交接）、按当前会话 id `stamp`、`useDomain`。机主给的职责至少三条——结构检查把不足三条判为问题；缺省写入占位文本并在输出中标记。

固定指引段要求模型开场先认领、仅在机主明确要求时用 `memory_setup`、未命中时报告域清单。

## Alternatives considered

**存储层做会话级绑定。** 存储契约是每进程一个域，多面板多会话并发部署需要改掉它。那要动 `useDomain`、持久化标记与注入投影，推迟到该部署形态落到本 harness 再做；限制已记录在工具包 README。

**在注入层自动绑定。** 没有显式工具调用的绑定在会话日志里留不下认领证据，未命中时也无法询问机主。

## Consequences

机主打开会话，模型零命令接入自己的域——前提是该域身份卡盖了这条会话的 id。没盖会话 id 的域仍要走 `/memory use`。一个 harness 进程的全部会话仍共享一个绑定域，并发多会话部署会串绑，直到会话级绑定落地。`memory_setup` 对已存在的域重盖身份卡，这是设计内的行为：身份卡本就是工具生成的，手改本来就会校验失败。
