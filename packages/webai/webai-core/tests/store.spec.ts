import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { WebAiError } from '../src/errors.ts'
import { askFlow } from '../src/flow.ts'
import { WebAiStore, type ContextLike } from '../src/store.ts'
import type { ElementLike, PageLike, SiteDescriptor, WaitPolicy } from '../src/types.ts'

let home: string
let previousHome: string | undefined

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-webai-'))
  previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
})

afterEach(async () => {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(home, { recursive: true, force: true })
})

const WAIT: WaitPolicy = { firstTokenMs: 1_500, stableMs: 700, hardTimeoutMs: 8_000 }

function site(overrides: Partial<SiteDescriptor> = {}): SiteDescriptor {
  return {
    id: 'test-site',
    name: '测试站',
    url: 'https://example.com/chat/',
    description: '一次性纯文字问答',
    loggedIn: async page => (page as FakePage).loggedInResult,
    inputSel: 'textarea.chat',
    send: async (page) => { (page as FakePage).markSent() },
    answerSel: '[data-answer]',
    wait: WAIT,
    ...overrides,
  }
}

/** Scripted answer evolution relative to each send: each entry is the last-answer text `afterMs` after send N. */
interface AnswerStep {
  afterMs: number
  text: string
}

const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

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
    return Promise.resolve(PNG_MAGIC)
  }
}

class FakePage implements PageLike {
  urlValue = 'about:blank'
  inputList: ElementLike[] = [new FakeElement('')]
  loggedInResult = true
  filled: string[] = []
  sentCount = 0
  gotoCount = 0
  /** One script per send; send N uses `answerScripts[(N - 1) % answerScripts.length]`. */
  answerScripts: AnswerStep[][] = []
  /** The page content before anything is sent this session (上一轮的回答). */
  preSendAnswer: string | null = null
  /** Images inside the answer containers, for the image-capture flow. */
  answerImages: ElementLike[] = []
  private sentAt = -1

  $(selector: string): Promise<ElementLike | null> {
    return Promise.resolve(selector === 'textarea.chat' ? this.inputList[0] ?? null : null)
  }

  $$(selector: string): Promise<ElementLike[]> {
    if (selector === 'textarea.chat') return Promise.resolve(this.inputList)
    if (selector === '[data-answer] img') return Promise.resolve(this.answerImages)
    if (selector === '[data-answer]') return Promise.resolve(this.currentAnswerTexts())
    return Promise.resolve([])
  }

  private currentAnswerTexts(): ElementLike[] {
    if (this.sentAt < 0 || this.answerScripts.length === 0) {
      return this.preSendAnswer !== null && this.preSendAnswer !== '' ? [new FakeElement(this.preSendAnswer)] : []
    }
    const script = this.answerScripts[(this.sentCount - 1) % this.answerScripts.length] ?? []
    const elapsed = Date.now() - this.sentAt
    let current = script[0]?.text ?? ''
    for (const step of script) {
      if (elapsed >= step.afterMs) current = step.text
    }
    if (current === '') return []
    return [new FakeElement(current)]
  }

  fill(selector: string, text: string): Promise<void> {
    this.filled.push(`${selector}=${text}`)
    return Promise.resolve()
  }

  url(): string {
    return this.urlValue
  }

  keyboard = {
    press: async (): Promise<void> => { this.sentCount += 1 },
  }

  /** The site descriptor's send calls this; each send advances the script index. */
  markSent(): void {
    this.sentCount += 1
    this.sentAt = Date.now()
  }

  goto(target: string): Promise<unknown> {
    this.gotoCount += 1
    this.urlValue = target
    return Promise.resolve(target)
  }
}

class FakeContext implements ContextLike {
  constructor(readonly page: FakePage) {}

  pages(): PageLike[] {
    return [this.page]
  }

  async newPage(): Promise<PageLike> {
    return this.page
  }

  async close(): Promise<void> {}
}

function storeWith(page: FakePage, siteDescriptor: SiteDescriptor): WebAiStore {
  const instance = new (class extends WebAiStore {
    protected override async openContext(): Promise<ContextLike> {
      return new FakeContext(page)
    }
  })(new Context(), { channel: 'msedge', headless: true, maxAskTimeoutMs: 600_000, loginTimeoutMs: 5_000 })
  instance.registerSite(siteDescriptor)
  return instance
}

describe('askFlow — 等待两步与取最后一条', () => {
  it('正常问答：等第一段出现，再等 stableMs 不再变化，取完整回答', async () => {
    const page = new FakePage()
    page.answerScripts = [[
      { afterMs: 0, text: '你' },
      { afterMs: 500, text: '你好' },
      { afterMs: 1_000, text: '你好，收到。完整回答。' },
    ]]
    const { text, elapsedMs } = await askFlow(page, site(), '问一句')
    expect(text).toBe('你好，收到。完整回答。')
    expect(elapsedMs).toBeGreaterThan(0)
    expect(page.filled).toEqual(['textarea.chat=问一句'])
  })

  it('只拿到上一轮的回答 ⇒ 视为没等到第一段，报 FIRST_TOKEN_TIMEOUT', async () => {
    const page = new FakePage()
    page.preSendAnswer = '上一轮的回答'
    page.answerScripts = [[{ afterMs: 0, text: '上一轮的回答' }]]
    await expect(askFlow(page, site(), '问一句')).rejects.toMatchObject({ code: 'FIRST_TOKEN_TIMEOUT' })
  }, 15_000)

  it('回答一直变化 ⇒ STABLE_TIMEOUT', async () => {
    const page = new FakePage()
    page.answerScripts = [Array.from({ length: 60 }, (_, i) => ({ afterMs: i * 200, text: `部分回答 ${'x'.repeat(i)}` }))]
    await expect(askFlow(page, { ...site(), wait: { firstTokenMs: 1_000, stableMs: 500, hardTimeoutMs: 2_000 } }, '问一句'))
      .rejects.toMatchObject({ code: 'STABLE_TIMEOUT' })
  }, 15_000)

  it('回答退回上一轮内容 ⇒ ANSWER_EMPTY', async () => {
    const page = new FakePage()
    page.preSendAnswer = '上一轮的回答'
    page.answerScripts = [[
      { afterMs: 0, text: '新回答' },
      { afterMs: 400, text: '上一轮的回答' },
    ]]
    await expect(askFlow(page, site(), '问一句')).rejects.toMatchObject({ code: 'ANSWER_EMPTY' })
  }, 15_000)

  it('未登录 ⇒ NOT_LOGGED_IN，不返回空串', async () => {
    const page = new FakePage()
    page.loggedInResult = false
    await expect(askFlow(page, site(), '问一句')).rejects.toMatchObject({ code: 'NOT_LOGGED_IN' })
  })

  it('输入框选择器没命中 ⇒ SELECTOR_MISSING', async () => {
    const page = new FakePage()
    page.inputList = []
    await expect(askFlow(page, site(), '问一句')).rejects.toMatchObject({ code: 'SELECTOR_MISSING' })
  })
})

describe('WebAiStore — 注册与校验', () => {
  it('id 必须小写字母数字连字符', () => {
    const instance = new WebAiStore(new Context(), {})
    expect(() => instance.registerSite(site({ id: 'Big_Site' }))).toThrow(WebAiError)
    expect(() => instance.registerSite(site({ id: 'a/b' }))).toThrow(WebAiError)
  })

  it('wait 必须全为正数，hardTimeoutMs 有上限，stableMs 不得大于 hardTimeoutMs', () => {
    const instance = new WebAiStore(new Context(), {})
    expect(() => instance.registerSite(site({ wait: { firstTokenMs: 0, stableMs: 100, hardTimeoutMs: 1_000 } }))).toThrow(WebAiError)
    expect(() => instance.registerSite(site({ wait: { firstTokenMs: 1_000, stableMs: 100, hardTimeoutMs: 700_000 } }))).toThrow(WebAiError)
    expect(() => instance.registerSite(site({ wait: { firstTokenMs: 1_000, stableMs: 4_000, hardTimeoutMs: 3_000 } }))).toThrow(WebAiError)
  })

  it('重复 id 拒绝', () => {
    const instance = new WebAiStore(new Context(), {})
    instance.registerSite(site())
    expect(() => instance.registerSite(site())).toThrow(WebAiError)
  })

  it('ask 未知站点 ⇒ SITE_UNKNOWN，错误列出可用站', () => {
    const instance = storeWith(new FakePage(), site())
    return expect(instance.ask('nope', '问')).rejects.toMatchObject({
      code: 'SITE_UNKNOWN',
      message: expect.stringContaining('test-site'),
    })
  })

  it('answerSel 缺失 ⇒ SITE_INVALID', () => {
    const instance = new WebAiStore(new Context(), {})
    expect(() => instance.registerSite(site({ answerSel: '' }))).toThrow(WebAiError)
  })

  it('起始页非 http(s) ⇒ SITE_INVALID', () => {
    const instance = new WebAiStore(new Context(), {})
    expect(() => instance.registerSite(site({ url: 'ftp://example.com/' }))).toThrow(WebAiError)
  })
})

describe('WebAiStore — 单飞队列与状态', () => {
  it('同一站点两次 ask 串行执行（第二个任务等第一个完成才开始）', async () => {
    const page = new FakePage()
    page.answerScripts = [
      [{ afterMs: 0, text: '收到' }, { afterMs: 400, text: '第一次的回答，收到收到' }],
      [{ afterMs: 0, text: '收到' }, { afterMs: 400, text: '第二次的回答，收到收到' }],
    ]
    const events: string[] = []
    const originalFill = page.fill.bind(page)
    page.fill = async (selector: string, text: string): Promise<void> => {
      events.push(`start:${text}`)
      await new Promise((resolve) => { setTimeout(resolve, 150) })
      await originalFill(selector, text)
      events.push(`end:${text}`)
    }
    const instance = storeWith(page, site())
    const first = instance.ask('test-site', '第一问')
    const second = instance.ask('test-site', '第二问')
    const [firstOutcome, secondOutcome] = await Promise.all([first, second])
    expect(firstOutcome.text).toBe('第一次的回答，收到收到')
    expect(secondOutcome.text).toBe('第二次的回答，收到收到')
    expect(events).toEqual(['start:第一问', 'end:第一问', 'start:第二问', 'end:第二问'])
  }, 30_000)

  it('第一个任务失败不堵链：第二个任务照常执行', async () => {
    const page = new FakePage()
    page.loggedInResult = false
    const instance = storeWith(page, site())
    await expect(instance.ask('test-site', '问')).rejects.toMatchObject({ code: 'NOT_LOGGED_IN' })
    page.loggedInResult = true
    page.answerScripts = [[{ afterMs: 0, text: '收到' }, { afterMs: 400, text: '第二次的回答，收到收到' }]]
    const outcome = await instance.ask('test-site', '再问')
    expect(outcome.text).toBe('第二次的回答，收到收到')
  }, 30_000)

  it('机密闸在队列内生效：命中即拒，不发出去', async () => {
    const page = new FakePage()
    const instance = storeWith(page, site())
    await expect(instance.ask('test-site', '我的密码是多少')).rejects.toMatchObject({ code: 'SECRET_REJECTED' })
    expect(page.filled.length).toBe(0)
    expect(page.sentCount).toBe(0)
  })

  it('state()：完成后带 last，失败后带 lastError', async () => {
    const page = new FakePage()
    page.loggedInResult = false
    const instance = storeWith(page, site())
    await expect(instance.ask('test-site', '问')).rejects.toBeTruthy()
    let states = instance.state()
    expect(states[0]?.lastError).toContain('未登录')
    expect(states[0]?.last).toBeUndefined()
    page.loggedInResult = true
    page.answerScripts = [[{ afterMs: 0, text: '收到' }, { afterMs: 400, text: '完整回答，收到收到' }]]
    await instance.ask('test-site', '问')
    states = instance.state()
    expect(states[0]?.last?.text).toBe('完整回答，收到收到')
    expect(states[0]?.lastError).toBeUndefined()
    expect(states[0]?.busy).toBe(false)
  }, 30_000)

  it('page 复用：url 已在站点 origin 内则不重复 goto', async () => {
    const page = new FakePage()
    page.urlValue = 'https://example.com/chat/'
    page.answerScripts = [[{ afterMs: 0, text: '收到' }, { afterMs: 400, text: '回答，收到收到' }]]
    const instance = storeWith(page, site())
    await instance.ask('test-site', '问')
    expect(page.gotoCount).toBe(0)
  }, 30_000)

  it('logout 只清目标站点的 profile 与登录缓存，不影响其他站点', async () => {
    const page = new FakePage()
    const instance = storeWith(page, site({ id: 'alpha' }))
    instance.registerSite(site({ id: 'beta', name: '乙站' }))
    const alphaDir = instance.profileDir('alpha')
    const betaDir = instance.profileDir('beta')
    await mkdir(alphaDir, { recursive: true })
    await mkdir(betaDir, { recursive: true })
    await writeFile(join(alphaDir, 'Cookies'), 'alpha-cookie', 'utf8')
    await writeFile(join(betaDir, 'Cookies'), 'beta-cookie', 'utf8')
    expect(await instance.checkLogin('alpha')).toBe(true)

    await instance.logout('alpha')

    await expect(readFile(join(alphaDir, 'Cookies'), 'utf8')).rejects.toThrow()
    expect(await readFile(join(betaDir, 'Cookies'), 'utf8')).toBe('beta-cookie')
    page.loggedInResult = false
    expect(await instance.checkLogin('alpha')).toBe(false)
    await expect(instance.logout('nope')).rejects.toMatchObject({ code: 'SITE_UNKNOWN' })
  })

  it('checkLogin：首次探测后走缓存，第二次不再开 context', async () => {
    const page = new FakePage()
    page.urlValue = 'https://example.com/chat/'
    let opened = 0
    const instance = new (class extends WebAiStore {
      protected override async openContext(): Promise<ContextLike> {
        opened += 1
        return new FakeContext(page)
      }
    })(new Context(), { channel: 'msedge', headless: true, maxAskTimeoutMs: 600_000, loginTimeoutMs: 5_000 })
    instance.registerSite(site())
    expect(await instance.checkLogin('test-site')).toBe(true)
    expect(await instance.checkLogin('test-site')).toBe(true)
    expect(opened).toBe(1)
    expect(page.gotoCount).toBe(0)
    await expect(instance.checkLogin('nope')).rejects.toMatchObject({ code: 'SITE_UNKNOWN' })
  }, 30_000)

  it('checkLogin：未登录探测返回 false；缓存 true 后 ask 未登录失败把缓存翻回 false', async () => {
    const page = new FakePage()
    const instance = storeWith(page, site())
    page.loggedInResult = true
    page.urlValue = 'https://example.com/chat/'
    expect(await instance.checkLogin('test-site')).toBe(true)
    page.loggedInResult = false
    await expect(instance.ask('test-site', '问')).rejects.toMatchObject({ code: 'NOT_LOGGED_IN' })
    expect(await instance.checkLogin('test-site')).toBe(false)
  }, 30_000)

  it('page 导航：url 不在站点 origin 内则先 goto', async () => {
    const page = new FakePage()
    page.urlValue = 'about:blank'
    page.answerScripts = [[{ afterMs: 0, text: '收到' }, { afterMs: 400, text: '回答，收到收到' }]]
    const instance = storeWith(page, site())
    await instance.ask('test-site', '问')
    expect(page.gotoCount).toBe(1)
    expect(page.urlValue).toBe('https://example.com/chat/')
  }, 30_000)

  it('saveAnswerImage：dataURL 图按魔数定扩展名落盘', async () => {
    const page = new FakePage()
    const dataUrl = `data:image/png;base64,${Buffer.from(PNG_MAGIC).toString('base64')}`
    page.answerImages = [new FakeElement('', { src: dataUrl })]
    const instance = storeWith(page, site())
    const outDir = join(home, '产物')
    const result = await instance.saveAnswerImage('test-site', outDir)
    expect(result.out).toMatch(/webai-img-test-site-\d+\.png$/)
    expect(result.how).toBe('原图直链')
  }, 30_000)

  it('saveAnswerImage：回答里没有图 ⇒ ANSWER_EMPTY', async () => {
    const page = new FakePage()
    const instance = storeWith(page, site())
    await expect(instance.saveAnswerImage('test-site', join(home, '产物'))).rejects.toMatchObject({ code: 'ANSWER_EMPTY' })
  }, 30_000)
})

describe('WebAiStore — probe 体检', () => {
  it('逐站问最短句，正常站 ok，异常站带错误信息', async () => {
    const page = new FakePage()
    page.answerScripts = [[{ afterMs: 0, text: '收到' }, { afterMs: 400, text: '收到收到' }]]
    const instance = storeWith(page, site({ id: 'good-site', name: '好站' }))
    instance.registerSite({ ...site({ id: 'bad-site', name: '坏站' }), loggedIn: async () => false })
    const { rows, reportPath } = await instance.probe()
    expect(rows.map(row => row.siteId)).toEqual(['good-site', 'bad-site'])
    expect(rows[0]?.ok).toBe(true)
    expect(rows[0]?.clean).toBe('收到收到')
    expect(rows[1]?.ok).toBe(false)
    expect(rows[1]?.err).toContain('未登录')
    expect(reportPath).toContain('体检-')
  }, 60_000)

  it('没有注册任何站 ⇒ SITE_UNKNOWN', async () => {
    const instance = new WebAiStore(new Context(), {})
    await expect(instance.probe()).rejects.toMatchObject({ code: 'SITE_UNKNOWN' })
  })
})
