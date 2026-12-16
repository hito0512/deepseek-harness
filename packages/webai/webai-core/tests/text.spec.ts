import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { resolveTextOut, stripFence } from '../src/text.ts'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'webai-text-'))
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe('resolveTextOut — md 落盘规矩', () => {
  test('目录路径 ⇒ 自动命名 webai-<站>-<年月日-时分>.md', () => {
    const dir = tempDir()
    const at = new Date(2026, 11, 16, 14, 5)
    const { out, why } = resolveTextOut(dir, 'deepseek', at)
    expect(out).toBe(join(dir, 'webai-deepseek-20261216-1405.md'))
    expect(why).toContain('自动命名')
  })

  test('目录路径带尾斜杠同样自动命名', () => {
    const dir = tempDir()
    const { out } = resolveTextOut(dir + '\\', 'kimi')
    expect(out.endsWith('.md')).toBe(true)
    expect(out).toContain('webai-kimi-')
  })

  test('没写扩展名 ⇒ 按 md 规矩自动命名', () => {
    const dir = tempDir()
    const target = join(dir, 'output')
    const { out, why } = resolveTextOut(target, 'doubao')
    expect(out.startsWith(target)).toBe(true)
    expect(out.endsWith('.md')).toBe(true)
    expect(why).toContain('没写扩展名')
  })

  test('.txt ⇒ 改正为 .md', () => {
    const { out, why } = resolveTextOut('C:\\x\\回答.txt', 'deepseek')
    expect(out).toBe('C:\\x\\回答.md')
    expect(why).toContain('.md')
  })

  test('.text 同样改正', () => {
    const { out } = resolveTextOut('C:\\x\\回答.text', 'deepseek')
    expect(out).toBe('C:\\x\\回答.md')
  })

  test('.md 原样保留', () => {
    const { out, why } = resolveTextOut('C:\\x\\回答.md', 'deepseek')
    expect(out).toBe('C:\\x\\回答.md')
    expect(why).toBe('')
  })

  test('代码后缀原样保留（.py/.html/.json/…）', () => {
    for (const ext of ['.py', '.html', '.js', '.json', '.sql', '.vue']) {
      const { out, why } = resolveTextOut(`C:\\x\\草稿${ext}`, 'deepseek')
      expect(out).toBe(`C:\\x\\草稿${ext}`)
      expect(why).toBe('')
    }
  })

  test('其他后缀原样保留但给出提示', () => {
    const { out, why } = resolveTextOut('C:\\x\\回答.docx', 'deepseek')
    expect(out).toBe('C:\\x\\回答.docx')
    expect(why).toContain('Markdown')
  })
})

describe('stripFence — 围栏剥离', () => {
  test('整份代码包在 ``` 里 ⇒ 剥出正文', () => {
    const text = '```html\n<!DOCTYPE html>\n<html></html>\n```'
    expect(stripFence(text)).toBe('<!DOCTYPE html>\n<html></html>')
  })

  test('带一句客套 + 围栏 ⇒ 一起剥掉', () => {
    const text = '这是你要的代码：\n```python\nprint(1)\n```'
    expect(stripFence(text)).toBe('print(1)')
  })

  test('围栏带语言标记与 CRLF ⇒ 照样剥', () => {
    const text = '```ts\r\nconst a = 1\r\n```'
    expect(stripFence(text)).toBe('const a = 1')
  })

  test('围栏之外还有内容 ⇒ 不剥（只剥"整份都在围栏里"的回答）', () => {
    const text = '前言\n```js\nlet a = 1\n```\n后记'
    expect(stripFence(text)).toBe(text)
  })

  test('无围栏 ⇒ 原样', () => {
    expect(stripFence('普通回答文本')).toBe('普通回答文本')
  })
})

describe('resolveTextOut — 探针直接验证的真实文件场景', () => {
  test('真实存在的目录', () => {
    const dir = tempDir()
    writeFileSync(join(dir, '占位'), '')
    const { out } = resolveTextOut(dir, 'tongyi')
    expect(out).toContain('webai-tongyi-')
  })

  test('mkdir 后可写（与产物目录同样的调用方式）', () => {
    const dir = tempDir()
    const { out } = resolveTextOut(join(dir, '产物'), 'chatglm')
    mkdirSync(dir, { recursive: true })
    mkdirSync(join(dir, '产物'), { recursive: true })
    writeFileSync(out, '正文\n')
    expect(out.endsWith('.md')).toBe(true)
  })
})
