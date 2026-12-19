/**
 * Internal module of the webai provider: adapter, provider route constant, and
 * last-question extraction. Tests import here; other packages reach the
 * behavior through `ctx.llm`.
 * @module @deepseek-ai/dsh-webai-provider/adapter
 */

import { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, LlmModelInfo, LlmProviderInfo, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm'
import { WebAiError } from '@deepseek-ai/dsh-webai-core/src/errors.ts'

/** Provider route all five sites live under. */
export const WEB_AI_PROVIDER = 'webai'

/** Text chunks the answer is split into before yielding. */
const CHUNK_CHARS = 160

/**
 * Pull the trailing user question out of the derived request history.
 * @param messages - Conversation messages.
 * @returns The computed result.
 */
export function lastUserText(messages: readonly RequestMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]
    if (message?.role !== 'user') continue
    const parts: string[] = []
    for (const block of message.content) {
      if (block.type === 'text') parts.push(block.text)
    }
    return parts.join('\n').trim()
  }
  return ''
}

/** Adapter that answers through the web AI bridge. */
export class WebAiAdapter extends LlmAdapter {
  constructor(
    private readonly ask: (siteId: string, text: string) => Promise<string>,
    private readonly siteViews: () => readonly { id: string; name: string }[],
    private readonly groupName: string,
  ) {
    super()
  }

  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: this.groupName }
  }

  override listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    const models = this.siteViews().map(site => ({
      provider,
      id: site.id,
      name: `${site.name}（网页版）`,
      inputModalities: ['text'] as const,
    }))
    return Promise.resolve(models)
  }

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    options.signal?.throwIfAborted()
    const question = lastUserText(options.messages)
    if (question === '') {
      throw new WebAiError('SITE_INVALID', '这条请求里没有用户提问，网页版 AI 只能回答带问题的消息')
    }
    const answer = await this.ask(options.model, question)
    for (let i = 0; i < answer.length; i += CHUNK_CHARS) {
      options.signal?.throwIfAborted()
      const slice = answer.slice(i, i + CHUNK_CHARS)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: slice }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: slice } }
    }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}
