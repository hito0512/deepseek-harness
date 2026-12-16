---
description: "注入层 section，把已绑定场景记忆域的、有界且可同步读取的 §〇 交接摘要带入系统提示。"
kind: "package-reference"
---

# @deepseek-ai/dsh-context-memory

[English](README.md) | 中文

## Summary

`dsh-context-memory` 注册一条系统提示 section，承载当前绑定场景记忆域的简短 §〇 交接摘要。文本在每次组装时从存储的摘要投影同步读取，保持在固定字节预算内，只写当前的下一步与卡点；完整交接留在 `/memory` 之后。没有绑定域时该 section 为空且保持稳定。当持久交接需要对模型可见、又不想把完整记忆塞进每次请求时，与 `scene-memory` 一起使用。

## Table of Contents

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与待办工作](#known-limitations-and-deferred-work)
- [开发注记](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

把插件与 `scene-memory` 服务、系统提示注册表一起挂载。

### Section 内容

section 名为 `context:scene-memory`。绑定域后，文本写出该域名以及 §〇 中的下一步与卡点，限制在 512 字节内，超出预算会标注截断。没有绑定域时 section 贡献空文本。

### 刷新行为

插件在启动时调用一次 `refreshSummary`，让上一进程绑定的域在首个写入路径之前可见。对绑定域的交接写入会立即刷新投影；section 在组装时读取投影，不做文件系统 I/O。

### 组合

```yaml
- id: scene-memory
  name: '@deepseek-ai/dsh-scene-memory'
- id: context-memory
  name: '@deepseek-ai/dsh-context-memory'
```

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

插件消费两个接缝：存储拥有数据与投影，系统提示注册表拥有 section 准入。

### 设计

- **同步读取。** `systemPrompt.section` 的文本是同步回调，因此读取存储的内存投影，而不是等待磁盘。
- **稳定名称、短文本。** 固定 section 名和有界摘要让注入成本可预期。
- **无直接 I/O。** 插件不碰文件系统，读取全部经过 `ctx.sceneMemory`。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | section 注册、摘要渲染与启动刷新 |

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [存储包](../scene-memory/README.zh.md) — 本 section 读取的摘要投影。
- [系统提示服务](../../core/system-prompt/README.zh.md) — section 注册与准入。

-----

<a id="model-experience"></a>
## 模型体验

### 场景记忆交接 section

#### 模型看到什么

模型看到一条以稳定来源命名的系统提示 section，含绑定域名以及有界的当前下一步与卡点列表。文本上限 512 字节，超出预算的摘要会被截断并标注。没有绑定域时 section 为空。

##### 该字段的逐字文本（需要时）

```markdown
场景记忆域 <domain>：
下一步：<step>
卡点：<blocker>
```

#### Token 影响

绑定域后，该 section 在每次组装时增加一段固定、有界的前缀。长度随当前下一步与卡点增长，上限 512 字节；没有绑定域时为零。不增加工具声明。

#### KV Cache 影响

绑定域及其 §〇 下一步与卡点不变时，section 保持稳定的名称与前缀。切换绑定域、改变 §〇 或卸载插件会替换或撤销 section 文本，可能使先前缓存前缀失效。

## 已知限制与待办工作

<a id="known-limitations-and-deferred-work"></a>


这些限制描述当前 section 契约，不是任务清单。

- **每进程一个域** — section 反映 harness 进程绑定的单个域，不能同时显示多个域。
- **投影新鲜度** — section 读取同步投影；通过 `ctx.sceneMemory` 之外的改动要等 `refreshSummary` 运行才反映。
- **无完整交接** — 只注入下一步与卡点；完整交接需要 `/memory` 命令。

<a id="dev-note"></a>
### 开发注记

<details>
<summary>维护者工作背景 — 点击展开</summary>

无。

</details>
