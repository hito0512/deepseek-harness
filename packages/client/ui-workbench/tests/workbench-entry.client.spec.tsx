// @vitest-environment jsdom
/** Scene strip stays in every header; the scene stage replaces only the blank home body. */

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import { SceneStrip, WorkbenchEntry, type SceneStripProps, type WorkbenchEntryProps } from '../src/client/WorkbenchEntry.tsx'
import { SceneChatBody, SceneChatRuntimeContext } from '../src/client/SceneViews.tsx'
import type { ActiveScene, CommandChatState, SceneChatBridge, SharedMemory } from '../src/client/mount.ts'
import { MEMORY_ROOT, memoryNodes } from '../src/client/sceneData.ts'

/** One memory domain the stage can open. */
function scene(domain: string): SceneView {
  return {
    domain,
    title: domain,
    state: 'ok',
    sessionId: 'session-a',
    fingerprint: '',
    handoffAgeMs: null,
    duties: [],
    boundaries: '',
    handoff: null,
    tasks: [],
    projects: [],
    inbox: [],
  }
}

/** Stage layout measures its container; jsdom has no layout, so give every element a size. */
class MeasuredResizeObserver implements ResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(): void {
    this.callback([], this)
  }
  unobserve(): void {}
  disconnect(): void {}
}

const translate = ((key: string) => key) as SceneStripProps['t']

function face(hero: boolean) {
  const shared = createSnapshotStore<SharedMemory>({
    scenes: [scene('枢密院')], notices: '', board: { dispatches: [], inbox: [], pending: [] }, error: '',
  })
  const active = createSnapshotStore<ActiveScene>({ domain: '枢密院' })
  const heroFlag = createSnapshotStore(hero)
  return {
    shared,
    active,
    heroFlag,
    sceneChat: () => ({
      chat: createSnapshotStore<CommandChatState>({ messages: [], running: false, busy: false, opening: false, error: '' }),
      reference: createSnapshotStore<SessionReference | undefined>(undefined),
      send: async () => true,
    } satisfies SceneChatBridge),
    onHome: () => {},
    onOpenScene: () => {},
    confirmTask: async () => false,
    handoverAndNew: async () => {},
  }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('workbench scene stage', () => {
  it('keeps the duty and handoff cards beside the Session conversation inside an open Session', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    const props = face(false)
    render(
      <WorkbenchEntry
        {...props}
        hero={false}
        t={translate}
        renderSlot={(() => null) as WorkbenchEntryProps['renderSlot']}
        SessionProvider={(({ children }: { children?: ReactNode }) => <>{children}</>) as WorkbenchEntryProps['SessionProvider']}
      >
        <div data-testid="session-body">session body</div>
      </WorkbenchEntry>,
    )
    expect(screen.getByTestId('session-body')).toBeTruthy()
    expect(screen.getByText('枢密院 · 职责卡')).toBeTruthy()
    expect(screen.getByText('枢密院 · 交接')).toBeTruthy()
  })

  it('renders the scene stage on the blank home when a scene is active', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    const props = face(true)
    render(
      <WorkbenchEntry
        {...props}
        hero
        t={translate}
        renderSlot={(() => null) as WorkbenchEntryProps['renderSlot']}
        SessionProvider={(({ children }: { children?: ReactNode }) => <>{children}</>) as WorkbenchEntryProps['SessionProvider']}
      >
        <div data-testid="session-body">session body</div>
      </WorkbenchEntry>,
    )
    expect(screen.queryByTestId('session-body')).toBeNull()
    expect(screen.getByText('枢密院 · 职责卡')).toBeTruthy()
  })

  it('renders only the shared conversation for a scene chat and no local fallback input', () => {
    const chat = createSnapshotStore<CommandChatState>({ messages: [], running: false, busy: false, opening: false, error: '' })
    const reference = createSnapshotStore<SessionReference | undefined>(undefined)
    const bridge: SceneChatBridge = { chat, reference, send: async () => true }
    const { container, rerender } = render(
      <SceneChatRuntimeContext.Provider value={{ renderChat: ref => <div data-testid="shared-chat">{ref.sessionId}</div> }}>
        <SceneChatBody bridge={bridge} />
      </SceneChatRuntimeContext.Provider>,
    )
    expect(container.querySelector('input')).toBeNull()
    expect(screen.queryByTestId('shared-chat')).toBeNull()
    expect(screen.getByText('还没有对话，发一句话开始')).toBeTruthy()

    act(() => { reference.set({ sessionId: 'session-a' } as unknown as SessionReference) })
    expect(screen.getByTestId('shared-chat').textContent).toBe('session-a')
    expect(container.querySelector('input')).toBeNull()

    act(() => { reference.set(undefined) })
    rerender(
      <SceneChatRuntimeContext.Provider value={{ renderChat: ref => <div data-testid="shared-chat">{ref.sessionId}</div> }}>
        <SceneChatBody bridge={bridge} />
      </SceneChatRuntimeContext.Provider>,
    )
    expect(screen.queryByTestId('shared-chat')).toBeNull()
    expect(container.querySelector('input')).toBeNull()
  })

  it('keeps the scene strip visible in a Session without compressing the Session header', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    const props = face(false)
    const { container } = render(<SceneStrip {...props} t={translate} />)
    expect(screen.getByText('枢')).toBeTruthy()
    expect(container.querySelector('nav')?.getAttribute('data-workbench-active')).toBeNull()
  })

  it('marks the header as scene-only on the blank home while a scene is active', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    const props = face(true)
    const { container } = render(<SceneStrip {...props} t={translate} />)
    expect(container.querySelector('nav')?.getAttribute('data-workbench-active')).toBe('true')
  })

  it('puts the handover action inside the AI panel header in stage mode', async () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    let finish: (() => void) | undefined
    const props = face(true)
    props.handoverAndNew = () => new Promise<void>((resolve) => { finish = resolve })
    render(
      <>
        <SceneStrip {...props} t={translate} />
        <WorkbenchEntry
          {...props}
          hero
          t={translate}
          renderSlot={(() => null) as WorkbenchEntryProps['renderSlot']}
          SessionProvider={(({ children }: { children?: ReactNode }) => <>{children}</>) as WorkbenchEntryProps['SessionProvider']}
        >
          <div data-testid="session-body">session body</div>
        </WorkbenchEntry>
      </>,
    )
    const nav = screen.getByRole('navigation')
    expect(within(nav).queryByRole('button', { name: 'scene.handover' })).toBeNull()
    const title = screen.getByText('AI · 枢密院')
    const panel = title.closest('section')
    expect(panel).not.toBeNull()
    const button = within(panel as HTMLElement).getByRole('button', { name: 'scene.handover' }) as HTMLButtonElement
    expect(button.title).toBe('scene.handoverTitle')
    fireEvent.click(button)
    expect(button.disabled).toBe(true)
    expect(within(panel as HTMLElement).getByText('scene.handingOver')).toBeTruthy()
    fireEvent.doubleClick(button)

    await act(async () => { finish?.() })
    expect(button.disabled).toBe(false)
    expect(within(panel as HTMLElement).getByText('scene.handover')).toBeTruthy()
  })

  it('omits the handover action on the home view without a scene', () => {
    const props = face(true)
    props.active.set({ domain: '' })
    render(<SceneStrip {...props} t={translate} />)
    expect(screen.queryByRole('button', { name: 'scene.handover' })).toBeNull()
  })

  it('keeps the handover action in the strip for an open Session and disables it while running', async () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    let finish: (() => void) | undefined
    const props = face(false)
    props.handoverAndNew = () => new Promise<void>((resolve) => { finish = resolve })
    render(<SceneStrip {...props} t={translate} />)
    const button = screen.getByRole('button', { name: 'scene.handover' }) as HTMLButtonElement
    expect(button.title).toBe('scene.handoverTitle')
    fireEvent.click(button)
    expect(button.disabled).toBe(true)
    expect(screen.getByText('scene.handingOver')).toBeTruthy()

    await act(async () => { finish?.() })
    expect(button.disabled).toBe(false)
    expect(screen.getByText('scene.handover')).toBeTruthy()
  })
})


/** A face whose board carries one row in each command panel, plus sample notices. */
function commandFace(hero: boolean) {
  const base = face(hero)
  base.shared.set({
    scenes: [scene('command')],
    notices: '- 2026-12-16T14:08:23.455Z（来自 枢密院）：派单演示，等回执。',
    board: {
      dispatches: [{ hash: 'd1', from: 'command', to: '枢密院', text: '盯一下收盘', state: 'dispatched', at: '' }],
      inbox: [{ hash: 'i1', from: '行情盯盘', to: 'command', text: '收到', state: 'acknowledged', at: '' }],
      pending: [{ id: 'r1', text: '允许自动派单', why: '规则', source: '', from: '枢密院', at: '' }],
    },
    error: '',
  })
  base.active.set({ domain: 'command' })
  return base
}

/** Render a stage for a given domain face at the given hero state. */
function renderStage(props: ReturnType<typeof face>, hero: boolean) {
  return render(
    <WorkbenchEntry
      {...props}
      hero={hero}
      t={translate}
      renderSlot={(() => null) as WorkbenchEntryProps['renderSlot']}
      SessionProvider={(({ children }: { children?: ReactNode }) => <>{children}</>) as WorkbenchEntryProps['SessionProvider']}
    >
      <div data-testid="session-body">session body</div>
    </WorkbenchEntry>,
  )
}

describe('per-domain stage cards', () => {
  it('shows the five overview cards on the home stage without the removed planning snapshots', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    renderStage(commandFace(true), true)
    expect(screen.getByText('派单板 · 我发出的')).toBeTruthy()
    expect(screen.getByText('通知板 · 共享层')).toBeTruthy()
    expect(screen.getByText('收件箱')).toBeTruthy()
    expect(screen.getByText('待确认 · 规则只认机主')).toBeTruthy()
    expect(screen.getByText('AI · 总览')).toBeTruthy()
    expect(screen.getByText('盯一下收盘')).toBeTruthy()
    expect(screen.getByText('枢密院：派单演示，等回执。')).toBeTruthy()
    expect(screen.queryByText('待实现清单 · 按批次')).toBeNull()
    expect(screen.queryByText('验收 / 门禁动态')).toBeNull()
    expect(screen.queryByText('清单指针')).toBeNull()
    expect(screen.queryByText('areas 场景区域表')).toBeNull()
  })

  it('keeps the overview cards in the Session side column without the AI card', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    renderStage(commandFace(false), false)
    expect(screen.getByTestId('session-body')).toBeTruthy()
    expect(screen.getByText('派单板 · 我发出的')).toBeTruthy()
    expect(screen.getByText('待确认 · 规则只认机主')).toBeTruthy()
    expect(screen.queryByText('待实现清单 · 按批次')).toBeNull()
    expect(screen.queryByText('AI · 总览')).toBeNull()
  })

  it('shows the project list and detail cards from the scene project table', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    const props = face(true)
    const projectScene: SceneView = {
      ...scene('项目'),
      title: '项目',
      projects: [
        {
          name: '行情看板', status: '进行中', deadline: '2026-12-31', done: '接口对接',
          next: '页面联调', path: 'D:\\work\\board', description: '实时行情面板',
        },
        { name: '周报', status: '已完成', deadline: '', done: '全部交付', next: '', path: '', description: '' },
      ],
    }
    props.shared.set({ scenes: [projectScene], notices: '', board: { dispatches: [], inbox: [], pending: [] }, error: '' })
    props.active.set({ domain: '项目' })
    renderStage(props, true)
    expect(screen.getByText('项目清单')).toBeTruthy()
    expect(screen.getByText('项目详情')).toBeTruthy()
    expect(screen.getByText('AI · 项目')).toBeTruthy()
    expect(screen.getByText('进行中 行情看板')).toBeTruthy()
    expect(screen.getByText('截止 2026-12-31 · 已完成 接口对接')).toBeTruthy()
    expect(screen.getByText('截止 未设 · 已完成 全部交付')).toBeTruthy()
    expect(screen.getByText('名称：行情看板')).toBeTruthy()
    expect(screen.getByText('路径：D:\\work\\board')).toBeTruthy()
    expect(screen.getByText('简介：实时行情面板')).toBeTruthy()
    expect(screen.getByText('下一步：页面联调')).toBeTruthy()
    expect(screen.getByText('截止：2026-12-31')).toBeTruthy()
  })

  it('shows project card empty states when the project table has no rows', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    const props = face(true)
    props.shared.set({ scenes: [scene('项目')], notices: '', board: { dispatches: [], inbox: [], pending: [] }, error: '' })
    props.active.set({ domain: '项目' })
    renderStage(props, true)
    expect(screen.getByText('AI · 项目')).toBeTruthy()
    expect(screen.getByText('还没有项目：机主在对话里口述项目后，这里会列出清单')).toBeTruthy()
    expect(screen.getByText('暂无项目')).toBeTruthy()
  })

  it('shows the memory graph and content cards on the home stage', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    const props = face(true)
    props.shared.set({ scenes: [scene('memory')], notices: '', board: { dispatches: [], inbox: [], pending: [] }, error: '' })
    props.active.set({ domain: 'memory' })
    renderStage(props, true)
    expect(screen.getByText('记忆库 · 全部已保存记忆')).toBeTruthy()
    expect(screen.getByText('记忆内容')).toBeTruthy()
    expect(screen.getByText('AI · 记忆库')).toBeTruthy()
    expect(screen.getByText('点一个节点，看它真实保存的内容')).toBeTruthy()
  })

  it('shows the selected node path and text in the memory content card', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    const props = face(true)
    props.shared.set({ scenes: [scene('memory')], notices: '', board: { dispatches: [], inbox: [], pending: [] }, error: '' })
    props.active.set({ domain: 'memory' })
    renderStage(props, true)
    fireEvent.click(screen.getByText(MEMORY_ROOT.label))
    const detailSection = screen.getByText('记忆内容').closest('section')
    expect(detailSection).not.toBeNull()
    const detail = within(detailSection as HTMLElement)
    expect(detail.getByText(MEMORY_ROOT.path)).toBeTruthy()
    expect(detail.getByText(MEMORY_ROOT.size, { exact: false })).toBeTruthy()
    expect(detailSection?.textContent).toContain(MEMORY_ROOT.text)
  })

  it('drags a memory node and moves its edge endpoint with it', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    const props = face(true)
    props.shared.set({ scenes: [scene('memory')], notices: '', board: { dispatches: [], inbox: [], pending: [] }, error: '' })
    props.active.set({ domain: 'memory' })
    renderStage(props, true)
    const initial = memoryNodes().find(node => node.key === 'proj')
    expect(initial).toBeDefined()
    const start = initial as NonNullable<typeof initial>
    const svg = document.querySelector('svg') as SVGSVGElement
    Object.defineProperty(svg, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 0, top: 0, width: 900, height: 600, right: 900, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }),
    })
    const node = document.querySelector('g[data-node="proj"]') as SVGGElement
    const edge = document.querySelector('line[data-edge="proj"]') as SVGLineElement
    const circle = node.querySelector('circle') as SVGCircleElement
    expect(Number(circle.getAttribute('cx'))).toBeCloseTo(start.x)
    expect(Number(edge.getAttribute('x2'))).toBeCloseTo(start.x)

    fireEvent.pointerDown(node, { pointerId: 7, clientX: start.x, clientY: start.y })
    fireEvent.pointerMove(node, { pointerId: 7, clientX: start.x + 100, clientY: start.y + 50 })
    expect(Number(circle.getAttribute('cx'))).toBeCloseTo(start.x + 100)
    expect(Number(circle.getAttribute('cy'))).toBeCloseTo(start.y + 50)
    expect(Number(edge.getAttribute('x2'))).toBeCloseTo(start.x + 100)
    expect(Number(edge.getAttribute('y2'))).toBeCloseTo(start.y + 50)
    expect(Number(edge.getAttribute('x1'))).toBeCloseTo(450)
    expect(Number(edge.getAttribute('y1'))).toBeCloseTo(300)

    fireEvent.pointerUp(node, { pointerId: 7 })
    fireEvent.pointerMove(node, { pointerId: 7, clientX: start.x + 300, clientY: start.y + 90 })
    expect(Number(circle.getAttribute('cx'))).toBeCloseTo(start.x + 100)
  })
})

/** Home-stage element whose active domain can change across rerenders, reusing one PanelStage instance. */
function switchableStage() {
  const props = face(true)
  props.shared.set({
    scenes: ['command', '项目', 'memory', '司天监', '枢密院'].map(domain => scene(domain)),
    notices: '- 2026-12-16T14:08:23.455Z（来自 枢密院）：派单演示，等回执。',
    board: {
      dispatches: [{ hash: 'd1', from: 'command', to: '枢密院', text: '盯一下收盘', state: 'dispatched', at: '' }],
      inbox: [{ hash: 'i1', from: '行情盯盘', to: 'command', text: '收到', state: 'acknowledged', at: '' }],
      pending: [{ id: 'r1', text: '允许自动派单', why: '规则', source: '', from: '枢密院', at: '' }],
    },
    error: '',
  })
  return (domain: string) => (
    <WorkbenchEntry
      {...props}
      active={createSnapshotStore<ActiveScene>({ domain })}
      hero
      t={translate}
      renderSlot={(() => null) as WorkbenchEntryProps['renderSlot']}
      SessionProvider={(({ children }: { children?: ReactNode }) => <>{children}</>) as WorkbenchEntryProps['SessionProvider']}
    >
      <div data-testid="session-body">session body</div>
    </WorkbenchEntry>
  )
}

describe('domain switch rebuilds the stage layout', () => {
  it('shows every domain all its cards when switching in sequence', () => {
    vi.stubGlobal('ResizeObserver', MeasuredResizeObserver)
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
    const view = switchableStage()
    const { rerender } = render(view('command'))

    // 总览 / command: dispatch board, notices, inbox, pending, AI
    expect(screen.getByText('派单板 · 我发出的')).toBeTruthy()
    expect(screen.getByText('通知板 · 共享层')).toBeTruthy()
    expect(screen.getByText('收件箱')).toBeTruthy()
    expect(screen.getByText('待确认 · 规则只认机主')).toBeTruthy()
    expect(screen.getByText('AI · 总览')).toBeTruthy()
    expect(screen.queryByText('待实现清单 · 按批次')).toBeNull()
    expect(screen.queryByText('验收 / 门禁动态')).toBeNull()
    expect(screen.queryByText('清单指针')).toBeNull()

    // 项目: project list, project detail, AI
    rerender(view('项目'))
    expect(screen.getByText('项目清单')).toBeTruthy()
    expect(screen.getByText('项目详情')).toBeTruthy()
    expect(screen.getByText('AI · 项目')).toBeTruthy()
    expect(screen.queryByText('派单板 · 我发出的')).toBeNull()

    // 天禄阁 / memory: library + AI (the regression: only AI survived)
    rerender(view('memory'))
    expect(screen.getByText('记忆库 · 全部已保存记忆')).toBeTruthy()
    expect(screen.getByText('AI · 记忆库')).toBeTruthy()
    expect(screen.queryByText('项目清单')).toBeNull()

    // 司天监 / generic: duty, handoff, AI
    rerender(view('司天监'))
    expect(screen.getByText('司天监 · 职责卡')).toBeTruthy()
    expect(screen.getByText('司天监 · 交接')).toBeTruthy()
    expect(screen.getByText('AI · 司天监')).toBeTruthy()
    expect(screen.queryByText('记忆库 · 全部已保存记忆')).toBeNull()

    // 枢密院 / generic: duty, handoff, AI
    rerender(view('枢密院'))
    expect(screen.getByText('枢密院 · 职责卡')).toBeTruthy()
    expect(screen.getByText('枢密院 · 交接')).toBeTruthy()
    expect(screen.getByText('AI · 枢密院')).toBeTruthy()

    // back to 总览 / command: all five cards again
    rerender(view('command'))
    expect(screen.getByText('派单板 · 我发出的')).toBeTruthy()
    expect(screen.getByText('通知板 · 共享层')).toBeTruthy()
    expect(screen.getByText('收件箱')).toBeTruthy()
    expect(screen.getByText('待确认 · 规则只认机主')).toBeTruthy()
    expect(screen.getByText('AI · 总览')).toBeTruthy()
    expect(screen.queryByText('待实现清单 · 按批次')).toBeNull()
    expect(screen.queryByText('验收 / 门禁动态')).toBeNull()
    expect(screen.queryByText('清单指针')).toBeNull()
  })
})
