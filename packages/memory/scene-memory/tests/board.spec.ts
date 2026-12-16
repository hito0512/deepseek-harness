import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { SceneMemoryStore } from '../src/store.ts'
import { BOARD_FILES, dispatchHash, dispatchTextProblem, parseIndexStatus, todoProblem } from '../src/board.ts'

let home: string
let previousHome: string | undefined

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'dsh-scene-memory-board-'))
  previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
})

afterEach(async () => {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  await rm(home, { recursive: true, force: true })
})

function store(): SceneMemoryStore {
  return new SceneMemoryStore(new Context())
}

async function twoDomains(): Promise<SceneMemoryStore> {
  const service = store()
  await service.initialize('阿波罗')
  await service.initialize('织女')
  return service
}

describe('共享层三块板', () => {
  it('待办板：一件事一行，重复未完成行拒绝，做完留档不删', async () => {
    const service = store()
    const first = await service.addTodo('整理总索引', '阿波罗')
    expect(first.id).toBe(dispatchHash('整理总索引'))
    await expect(service.addTodo('整理总索引', '织女')).rejects.toMatchObject({ code: 'BOARD_INVALID' })
    await service.addTodo('补体检脚本', '织女')
    expect((await service.listTodos()).filter(todo => todo.doneAt === undefined)).toHaveLength(2)
    const done = await service.doneTodo(first.id, '阿波罗')
    expect(done.doneAt).toBeDefined()
    const view = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.todosView), 'utf8')
    expect(view).toContain('- [x]')
    expect(view).toContain('整理总索引')
    const again = await service.addTodo('整理总索引', '织女')
    expect(again.id).toBe(first.id)
  })

  it('待办校验：空文本与超长行拒绝', async () => {
    expect(todoProblem('')).toBeDefined()
    expect(todoProblem('行'.repeat(201))).toBeDefined()
    expect(todoProblem('正常一行')).toBeUndefined()
    const service = store()
    await expect(service.addTodo('', '阿波罗')).rejects.toMatchObject({ code: 'BOARD_INVALID' })
  })

  it('挂起归档：行保留、archived 后不再出现在待办、重复文本可再建', async () => {
    const service = store()
    const item = await service.addTodo('挂起的事', '阿波罗')
    await service.archiveTodo(item.id, '阿波罗')
    const open = (await service.listTodos()).filter(todo => todo.doneAt === undefined && todo.archived !== true)
    expect(open).toHaveLength(0)
    const rebuilt = await service.addTodo('挂起的事', '阿波罗')
    expect(rebuilt.id).toBe(item.id)
  })

  it('总索引：upsert 同路径、四状态解析、渲染分节', async () => {
    const service = store()
    await service.setIndexEntry('docs/a.md', 'active', '阿波罗', '阿波罗')
    await service.setIndexEntry('docs/a.md', 'standing', '织女', '织女', '每半年复核')
    const entries = await service.listIndex()
    expect(entries).toHaveLength(1)
    expect(entries[0]?.status).toBe('standing')
    expect(entries[0]?.owner).toBe('织女')
    const view = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.indexView), 'utf8')
    expect(view).toContain('常备')
    expect(view).toContain('docs/a.md')
    expect(parseIndexStatus('待清')).toBe('sweep')
    expect(parseIndexStatus('常备')).toBe('standing')
    expect(parseIndexStatus('bogus')).toBeUndefined()
  })

  it('体检结果：覆盖写只留最新一份', async () => {
    const service = store()
    await service.writeHealth({ from: '阿波罗', ok: false, problems: ['索引 3 条未登记'], warnings: [] })
    const latest = await service.writeHealth({ from: '织女', ok: true, problems: [], warnings: ['待办挂起 5 行'] })
    expect(latest.ok).toBe(true)
    const shown = await service.readHealth()
    expect(shown?.from).toBe('织女')
    const view = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.healthView), 'utf8')
    expect(view).toContain('✅ 通过')
    expect(view).not.toContain('索引 3 条未登记')
  })
})

describe('派单体系', () => {
  it('派单：落台账、渲染对方收件箱、审计留痕', async () => {
    const service = await twoDomains()
    const text = '索引缺 3 条登记。照规范 §6.4 补行，补完跑索引体检应 ⛔0。我在等你的回执。'
    const record = await service.dispatchOrder('阿波罗', '织女', text)
    expect(record.hash).toBe(dispatchHash(text))
    expect(record.state).toBe('dispatched')
    expect(record.delivered).toBe('inbox')
    const inbox = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.inbox('织女')), 'utf8')
    expect(inbox).toContain('来自 阿波罗')
    expect(inbox).toContain('我在等你的回执')
    const audit = await readFile(join(home, 'data', 'memory', '_audit', '写入日志.jsonl'), 'utf8')
    expect(audit).toContain('dispatch')
  })

  it('派单校验：纯确认语拒绝、超长拒绝、收单域必须存在、同线重发拒绝', async () => {
    const service = await twoDomains()
    expect(dispatchTextProblem('收到')).toBeDefined()
    expect(dispatchTextProblem('好的')).toBeDefined()
    expect(dispatchTextProblem('正文'.repeat(120))).toBeDefined()
    await expect(service.dispatchOrder('阿波罗', '不存在', '干点活')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
    await service.dispatchOrder('阿波罗', '织女', '同一件事')
    await expect(service.dispatchOrder('阿波罗', '织女', '同一件事')).rejects.toMatchObject({ code: 'DISPATCH_DUPLICATE' })
    const other = dispatchHash('另一件事')
    expect(other).not.toBe(dispatchHash('同一件事'))
  })

  it('回执与销账：状态机 dispatched → acknowledged → closed，thread 上限 3', async () => {
    const service = await twoDomains()
    const record = await service.dispatchOrder('阿波罗', '织女', '帮我跑一遍结构检查')
    const acked = await service.acknowledgeDispatch(record.hash, '结论：检查通过。证据：⛔0 ⚠0。落盘：_shared/总索引.md', '织女')
    expect(acked.state).toBe('acknowledged')
    expect(acked.thread).toBe(2)
    expect(acked.ackAt).toBeDefined()
    const closed = await service.closeDispatch(record.hash, '知悉，做得好。【结束】', '阿波罗')
    expect(closed.state).toBe('closed')
    expect(closed.thread).toBe(3)
    const senderInbox = await readFile(join(home, 'data', 'memory', '_shared', BOARD_FILES.inbox('阿波罗')), 'utf8')
    expect(senderInbox).toContain('回执')
    expect(senderInbox).toContain('结论：检查通过')
  })

  it('回执越权与顺序拒绝：只有受单方能回执，知悉必须跟在回执后', async () => {
    const service = await twoDomains()
    const record = await service.dispatchOrder('阿波罗', '织女', '跑检查')
    await expect(service.acknowledgeDispatch(record.hash, '结论：完成', '阿波罗')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
    await expect(service.closeDispatch(record.hash, '知悉，等你的回执再说', '阿波罗')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
    await service.acknowledgeDispatch(record.hash, '结论：完成。证据：⛔0。落盘：无', '织女')
    await expect(service.acknowledgeDispatch(record.hash, '结论：再回一次', '织女')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
    const closed = await service.closeDispatch(record.hash, '知悉，辛苦了', '阿波罗')
    expect(closed.state).toBe('closed')
    await expect(service.closeDispatch(record.hash, '再收尾一次', '阿波罗')).rejects.toMatchObject({ code: 'DISPATCH_INVALID' })
  })

  it('台账两张单：我发出没回的 / 在等我回的', async () => {
    const service = await twoDomains()
    await service.dispatchOrder('阿波罗', '织女', '第一件事')
    await service.dispatchOrder('织女', '阿波罗', '第二件事')
    const fromApollo = await service.ledgerFor('阿波罗')
    expect(fromApollo.sentUnacked).toHaveLength(1)
    expect(fromApollo.sentUnacked[0]?.to).toBe('织女')
    expect(fromApollo.receivedWaiting).toHaveLength(1)
    expect(fromApollo.receivedWaiting[0]?.from).toBe('织女')
    expect(fromApollo.unackWindowMs).toBe(24 * 60 * 60 * 1000)
  })
})
