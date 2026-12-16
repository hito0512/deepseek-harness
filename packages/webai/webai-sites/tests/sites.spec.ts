import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { WebAiStore } from '@deepseek-ai/dsh-webai-core/src/store.ts'
import { apply, name, inject } from '../src/index.ts'
import { BUILTIN_SITES } from '../src/builtin.ts'
import { site as template } from '../src/template.ts'

describe('内置五站描述符', () => {
  it('apply 把五站全部注册进 ctx.webai，顺序与 BUILTIN_SITES 一致', () => {
    const ctx = new Context()
    const store = new WebAiStore(ctx, {})
    ctx.webai = store
    apply(ctx)
    expect(store.siteIds()).toEqual(BUILTIN_SITES.map(site => site.id))
    expect(store.siteIds()).toEqual(['deepseek', 'doubao', 'tongyi', 'chatglm', 'kimi'])
  })

  it('插件元数据：name/inject 符合函数插件形状', () => {
    expect(name).toBe('webai-sites')
    expect(inject).toEqual(['webai'])
    expect(typeof apply).toBe('function')
  })

  it('五站 URL 与源站点表一致（main.js 4619）', () => {
    const urls = new Map(BUILTIN_SITES.map(site => [site.id, site.url]))
    expect(urls.get('deepseek')).toBe('https://chat.deepseek.com/')
    expect(urls.get('doubao')).toBe('https://www.doubao.com/chat/')
    expect(urls.get('tongyi')).toBe('https://tongyi.aliyun.com/qianwen/')
    expect(urls.get('chatglm')).toBe('https://chatglm.cn/main/alltoolsdetail')
    expect(urls.get('kimi')).toBe('https://www.kimi.com/')
  })

  it('豆包等待预算按源 QUIET_CAP.doubao=75000 的口径放宽，其余站用源模板默认值', () => {
    const doubao = BUILTIN_SITES.find(site => site.id === 'doubao')
    expect(doubao?.wait.firstTokenMs).toBeGreaterThan(75_000 - 20_000)
    expect(doubao?.wait.firstTokenMs).toBe(90_000)
    expect(doubao?.wait.hardTimeoutMs).toBe(240_000)
    for (const id of ['deepseek', 'tongyi', 'chatglm', 'kimi']) {
      const site = BUILTIN_SITES.find(entry => entry.id === id)
      expect(site?.wait).toEqual({ firstTokenMs: 20_000, stableMs: 1_200, hardTimeoutMs: 180_000 })
    }
  })

  it('每个描述符都能通过 store 的注册校验（id/URL/选择器/wait 全合法）', () => {
    const ctx = new Context()
    const store = new WebAiStore(ctx, {})
    for (const site of BUILTIN_SITES) expect(() => store.registerSite(site)).not.toThrow()
  })

  it('重复 apply 不覆盖已注册站点（重复 id 报 SITE_EXISTS）', () => {
    const ctx = new Context()
    const store = new WebAiStore(ctx, {})
    ctx.webai = store
    apply(ctx)
    expect(() => apply(ctx)).toThrow()
  })
})

describe('薄壳模板', () => {
  it('模板对象形状与正式站一致（同一个 SiteDescriptor 接口）', () => {
    expect(template.id).toBe('my-site')
    expect(typeof template.loggedIn).toBe('function')
    expect(typeof template.send).toBe('function')
    expect(template.wait.hardTimeoutMs).toBe(180_000)
  })
})
