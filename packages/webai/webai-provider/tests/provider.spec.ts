/** Webai provider adapter behavior, verified against a fake bridge. */

import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmModelInfo, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm'
import { WebAiAdapter, WEB_AI_PROVIDER, lastUserText } from '../src/adapter.ts'
import { apply, Config, name, inject } from '../src/index.ts'

/** Minimal message builder for history fixtures. */
function userMessage(text: string): RequestMessage {
  return { id: `u-${text}` as never, role: 'user', source: { kind: 'user' } as never, content: [{ type: 'text', text }] }
}

function assistantMessage(text: string): RequestMessage {
  return { id: `a-${text}` as never, role: 'assistant', source: { kind: 'model' } as never, content: [{ type: 'text', text }] }
}

function options(model: string, messages: RequestMessage[]): GenerateOptions {
  return { provider: WEB_AI_PROVIDER, model, messages }
}

describe('lastUserText — 取最后一问', () => {
  it('倒序找最近一条 user 消息，拼全部 text 块', () => {
    const messages = [userMessage('第一问'), assistantMessage('第一答'), userMessage('第二问，第二段')]
    expect(lastUserText(messages)).toBe('第二问，第二段')
  })

  it('历史里没有 user 消息时返回空串', () => {
    expect(lastUserText([assistantMessage('只有回答')])).toBe('')
  })
})

describe('WebAiAdapter — 目录与问答', () => {
  const sites = [
    { id: 'deepseek', name: 'DeepSeek' },
    { id: 'doubao', name: '豆包' },
  ]

  function adapter(calls: string[]): WebAiAdapter {
    return new WebAiAdapter(async (siteId, text) => {
      calls.push(`${siteId}:${text}`)
      return `来自 ${siteId} 的回答`
    }, () => sites, '网页版 AI')
  }

  it('listModels 把站点列成可选模型，名称带网页版后缀', async () => {
    const models = await adapter([]).listModels(WEB_AI_PROVIDER)
    expect(models.map((m: LlmModelInfo) => [m.id, m.name])).toEqual([
      ['deepseek', 'DeepSeek（网页版）'],
      ['doubao', '豆包（网页版）'],
    ])
  })

  it('stream 把最后一问发给对应站点，回答按块流回并以 finish 收尾', async () => {
    const calls: string[] = []
    const chunks: StreamChunk[] = []
    for await (const chunk of adapter(calls).stream(options('doubao', [userMessage('今天天气如何')]))) {
      chunks.push(chunk)
    }
    expect(calls).toEqual(['doubao:今天天气如何'])
    const text = chunks
      .filter(c => c.type === 'text-delta')
      .map(c => (c as { text: string }).text)
      .join('')
    expect(text).toBe('来自 doubao 的回答')
    expect(chunks.at(-1)?.type).toBe('finish')
  })

  it('没有用户提问时抛结构化错误，不发起问答', async () => {
    const calls: string[] = []
    await expect(async () => {
      for await (const _ of adapter(calls).stream(options('doubao', [assistantMessage('无问')]))) {
        void _
      }
    }).rejects.toMatchObject({ code: 'SITE_INVALID' })
    expect(calls).toEqual([])
  })
})

describe('插件入口 — 注册 provider 路由', () => {
  it('name 与 inject 声明', () => {
    expect(name).toBe('webai-provider')
    expect(inject).toEqual(['llm', 'webai', 'webaiSites'])
  })

  it('apply 往 llm 注册 webai 路由，adapter 是 LlmAdapter 实例', () => {
    const ctx = new Context()
    const registered: { providers: string[]; adapter: unknown }[] = []
    Object.assign(ctx, {
      llm: {
        registerAdapter: (providers: string[], adapter: unknown) => {
          registered.push({ providers, adapter })
          return () => undefined
        },
      },
      webai: {
        siteIds: () => ['deepseek'],
        site: () => ({ id: 'deepseek', name: 'DeepSeek' }),
        ask: async () => ({ siteId: 'deepseek', text: '', elapsedMs: 0 }),
      },
    })
    apply(ctx, { groupName: '网页版 AI' })
    expect(registered.length).toBe(1)
    expect(registered[0]?.providers).toEqual(['webai'])
    expect(registered[0]?.adapter).toBeInstanceOf(LlmAdapter)
  })

  it('Config 缺省分组名为网页版 AI', () => {
    expect(Config({})).toMatchObject({ groupName: '网页版 AI' })
  })
})
