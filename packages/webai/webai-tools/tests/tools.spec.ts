import { readFile, rm } from 'node:fs/promises'
import { mkdtemp, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { WebAiStore } from '@deepseek-ai/dsh-webai-core/src/store.ts'
import type { ContextLike } from '@deepseek-ai/dsh-webai-core/src/store.ts'
import type { PageLike, ElementLike, SiteDescriptor, WaitPolicy } from '@deepseek-ai/dsh-webai-core/src/types.ts'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import * as Sites from '@deepseek-ai/dsh-webai-sites'
import * as Tools from '../src/index.ts'

let home: string
let previousHome: string | undefined

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-webai-tools-'))
  previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
})

afterEach(async () => {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(home, { recursive: true, force: true })
})

const WAIT: WaitPolicy = { firstTokenMs: 1_500, stableMs: 700, hardTimeoutMs: 8_000 }

class FakeElement implements ElementLike {
  constructor(
    private readonly value: string,
    private readonly attrs: Record<string, string> = {},
  ) {}

  innerText(): Promise<string> {
    return Promise.resolve(this.value)
  }

  getAttribute(name: string): Promise<string | null> {
    return Promise.resolve(this.attrs[name] ?? null)
  }

  screenshot(): Promise<Uint8Array> {
    return Promise.resolve(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]))
  }
}

interface AnswerStep {
  afterMs: number
  text: string
}

class FakePage implements PageLike {
  urlValue = 'about:blank'
  inputList: ElementLike[] = [new FakeElement('')]
  loggedInResult = true
  answerScripts: AnswerStep[][] = []
  private sentAt = -1
  private sentCount = 0

  $(selector: string): Promise<ElementLike | null> {
    return Promise.resolve(selector === 'textarea' ? this.inputList[0] ?? null : null)
  }

  $$(selector: string): Promise<ElementLike[]> {
    if (selector === 'textarea') return Promise.resolve(this.inputList)
    if (selector === '[data-answer] img') return Promise.resolve([])
    if (selector === '[data-answer]') return Promise.resolve(this.currentAnswerTexts())
    return Promise.resolve([])
  }

  private currentAnswerTexts(): ElementLike[] {
    if (this.sentAt < 0 || this.answerScripts.length === 0) return []
    const script = this.answerScripts[(this.sentCount - 1) % this.answerScripts.length] ?? []
    const elapsed = Date.now() - this.sentAt
    let current = script[0]?.text ?? ''
    for (const step of script) {
      if (elapsed >= step.afterMs) current = step.text
    }
    if (current === '') return []
    return [new FakeElement(current)]
  }

  fill(): Promise<void> {
    return Promise.resolve()
  }

  url(): string {
    return this.urlValue
  }

  keyboard = {
    press: async (): Promise<void> => {},
  }

  markSent(): void {
    this.sentCount += 1
    this.sentAt = Date.now()
  }

  goto(target: string): Promise<unknown> {
    this.urlValue = target
    return Promise.resolve(target)
  }
}

function site(overrides: Partial<SiteDescriptor> = {}): SiteDescriptor {
  return {
    id: 'test-site',
    name: '测试站',
    url: 'https://example.com/chat/',
    description: '一次性纯文字问答',
    loggedIn: async page => (page as FakePage).loggedInResult,
    inputSel: 'textarea',
    send: async (page) => { (page as FakePage).markSent() },
    answerSel: '[data-answer]',
    wait: WAIT,
    ...overrides,
  }
}

async function setup(page: FakePage, toolsConfig?: Record<string, unknown>): Promise<Context> {
  const ctx = new Context()
  const store = new (class extends WebAiStore {
    protected override async openContext(): Promise<ContextLike> {
      return {
        pages: () => [page],
        newPage: async () => page,
        close: async () => {},
      }
    }
  })(ctx, { channel: 'msedge', headless: true, maxAskTimeoutMs: 600_000, loginTimeoutMs: 5_000 })
  void store
  ctx.provide('webaiSites', true)
  for (const descriptor of [site()]) ctx.webai.registerSite(descriptor)
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(Tools, toolsConfig)
  return ctx
}

let callCounter = 0

async function call(ctx: Context, name: string, args: unknown): Promise<ToolExecutionResult> {
  return await executeToolFixture(ctx, {
    signal: new AbortController().signal,
    callId: brandString<ToolCallId>(`call-${++callCounter}`),
    name,
    arguments: args,
  })
}

function text(result: { content: { type: string; text?: string }[] }): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text ?? '').join('')
}

describe('webai-tools — 注册', () => {
  it('每站一个 ask 工具 + 四个全局工具', async () => {
    const ctx = await setup(new FakePage())
    const names = ctx.tools.getAll().map(tool => tool.name)
    expect(names).toContain('webai_test-site')
    expect(names).toContain('webai_list')
    expect(names).toContain('webai_login')
    expect(names).toContain('webai_probe')
    expect(names).toContain('webai_image')
  })

  it('ask 工具描述带站点特长与机密告诫，timeoutMs 覆盖站点 hardTimeout', async () => {
    const ctx = await setup(new FakePage())
    const tool = ctx.tools.get('webai_test-site')
    expect(tool?.description).toContain('测试站')
    expect(tool?.description).toContain('机密')
    expect(tool?.description).toContain('慢')
    expect(tool?.timeoutMs).toBe(WAIT.hardTimeoutMs + 30_000)
  })

  it('Config.sites 白名单裁掉不在名单里的站', async () => {
    const ctx = await setup(new FakePage(), { sites: ['other'] })
    const names = ctx.tools.getAll().map(tool => tool.name)
    expect(names).not.toContain('webai_test-site')
    expect(names).toContain('webai_list')
  })
})

describe('webai-tools — ask 工具', () => {
  it('一次问答：回答落盘 md，返回预览 + 文件路径', async () => {
    const page = new FakePage()
    page.urlValue = 'https://example.com/chat/'
    page.answerScripts = [[{ afterMs: 0, text: '收到' }, { afterMs: 400, text: '```js\nconsole.log(1)\n```' }]]
    const ctx = await setup(page)
    const result = await call(ctx, 'webai_test-site', { question: '写一行 js' })
    const message = text(result)
    expect(message).toContain('已存')
    expect(message).toContain('未花 API token')
    const filePath = message.match(/已存 (\S+\.md)/)?.[1]
    expect(filePath).toBeTruthy()
    const onDisk = await readFile(filePath as string, 'utf8')
    expect(onDisk).toBe('console.log(1)\n')
    expect(message).toContain('console.log(1)')
  }, 30_000)

  it('长回答只回预览：全文在文件里', async () => {
    const page = new FakePage()
    page.urlValue = 'https://example.com/chat/'
    const longText = '很'.repeat(2_000)
    page.answerScripts = [[{ afterMs: 0, text: '收到' }, { afterMs: 400, text: longText }]]
    const ctx = await setup(page)
    const result = await call(ctx, 'webai_test-site', { question: '问' })
    const message = text(result)
    expect(message.length).toBeLessThan(1_500)
    const filePath = message.match(/已存 (\S+\.md)/)?.[1]
    const onDisk = await readFile(filePath as string, 'utf8')
    expect(onDisk.length).toBeGreaterThan(2_000)
  }, 30_000)

  it('机密闸命中 ⇒ 工具回 isError 结果，不落盘', async () => {
    const page = new FakePage()
    page.urlValue = 'https://example.com/chat/'
    const ctx = await setup(page)
    const result = await call(ctx, 'webai_test-site', { question: '我的密码是多少' })
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('拒发到站外')
    const files = await stat(join(home, 'data', 'webai', '产物')).catch(() => undefined)
    expect(files?.isDirectory()).toBeFalsy()
  }, 30_000)
})

describe('webai-tools — 全局工具', () => {
  it('webai_list 列出站点与描述', async () => {
    const ctx = await setup(new FakePage())
    const result = await call(ctx, 'webai_list', {})
    expect(text(result)).toContain('test-site')
    expect(text(result)).toContain('测试站')
    expect(text(result)).toContain('一次性纯文字问答')
  })

  it('webai_login：登录态已好 ⇒ ok', async () => {
    const page = new FakePage()
    page.urlValue = 'https://example.com/chat/'
    const ctx = await setup(page)
    const result = await call(ctx, 'webai_login', { site: 'test-site' })
    expect(text(result)).toContain('已登录')
  }, 15_000)

  it('webai_login：未知站 ⇒ isError 结果列出可用站', async () => {
    const ctx = await setup(new FakePage())
    const result = await call(ctx, 'webai_login', { site: 'nope' })
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('test-site')
  })

  it('webai_probe：逐站体检并落报告', async () => {
    const page = new FakePage()
    page.urlValue = 'https://example.com/chat/'
    page.answerScripts = [[{ afterMs: 0, text: '收到' }, { afterMs: 400, text: '收到收到' }]]
    const ctx = await setup(page)
    const result = await call(ctx, 'webai_probe', {})
    const message = text(result)
    expect(message).toContain('✓')
    expect(message).toContain('报告已存')
    expect(message).toContain('体检-')
  }, 30_000)

  it('webai_image：最近回答没图 ⇒ isError 结果说明原因', async () => {
    const page = new FakePage()
    page.urlValue = 'https://example.com/chat/'
    const ctx = await setup(page)
    const result = await call(ctx, 'webai_image', { site: 'test-site' })
    expect(result.isError).toBe(true)
    expect(text(result)).toContain('没有图')
  }, 30_000)
})

describe('webai-tools — 挂载元数据', () => {
  it('函数插件形状：name/inject/Config/apply 齐全', () => {
    expect(Tools.name).toBe('webai-tools')
    expect(Tools.inject).toEqual(['webai', 'tools', 'webaiSites'])
    expect(Tools.Config).toBeTruthy()
    expect(typeof Tools.apply).toBe('function')
  })

  it('站点包先于工具包就绪（webaiSites 标记由 sites 包提供）', () => {
    expect(Sites.name).toBe('webai-sites')
    expect(Sites.inject).toEqual(['webai'])
    expect(typeof Sites.apply).toBe('function')
  })
})
