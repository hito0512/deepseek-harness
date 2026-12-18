/** Text rules: disk path resolution and fence stripping. */

import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveTextOut, stripFence } from '../src/text.ts'

describe('resolveTextOut — 落盘路径', () => {
  it('无扩展名 ⇒ 自动 md 命名', () => {
    const r = resolveTextOut(join('tmp', 'out'), new Date(2026, 0, 2, 3, 4))
    expect(r.out).toBe(join('tmp', 'out', 'workbuddy-20260102-0304.md'))
    expect(r.why).toContain('md')
  })

  it('.txt 改正为 .md', () => {
    const r = resolveTextOut(join('tmp', 'a.txt'))
    expect(r.out).toBe(join('tmp', 'a.md'))
  })

  it('.md 与代码后缀原样保留', () => {
    expect(resolveTextOut(join('tmp', 'a.md')).out).toBe(join('tmp', 'a.md'))
    expect(resolveTextOut(join('tmp', 'a.py')).out).toBe(join('tmp', 'a.py'))
  })
})

describe('stripFence — 围栏剥离', () => {
  it('整段围栏剥掉', () => {
    expect(stripFence('```js\nconst a = 1\n```')).toBe('const a = 1')
  })

  it('带前言的整段围栏剥掉', () => {
    expect(stripFence('这是代码：\n```\nhello\n```')).toBe('hello')
  })

  it('夹在正文中的围栏不动', () => {
    const text = '前文\n```\ncode\n```\n后文'
    expect(stripFence(text)).toBe(text)
  })
})
