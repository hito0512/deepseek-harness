// @vitest-environment jsdom
/** Scene strip stays in every header; the scene stage replaces only the blank home body. */

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SceneView } from '@deepseek-ai/dsh-memory-remote'
import { SceneStrip, WorkbenchEntry, type SceneStripProps, type WorkbenchEntryProps } from '../src/client/WorkbenchEntry.tsx'
import type { ActiveScene, CommandChatState, SharedMemory } from '../src/client/mount.ts'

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
const chat = createSnapshotStore<CommandChatState>({ messages: [], running: false, busy: false, opening: false, error: '' })
const commandChat = {
  chat,
  reference: createSnapshotStore<undefined>(undefined),
  send: async () => true,
}

function face(hero: boolean) {
  const shared = createSnapshotStore<SharedMemory>({
    scenes: [scene('枢密院')], notices: '', board: { dispatches: [], inbox: [], pending: [] }, error: '',
  })
  const active = createSnapshotStore<ActiveScene>({ domain: '枢密院', view: '' })
  const heroFlag = createSnapshotStore(hero)
  return {
    shared,
    active,
    heroFlag,
    commandChat,
    sceneChat: () => undefined,
    viewChat: () => undefined,
    onHome: () => {},
    onOpenScene: () => {},
    onOpenView: () => {},
    confirmTask: async () => false,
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
})
