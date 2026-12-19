/** Domain stages: tiling panels, embedded conversation, and the scene AI composer. */

import {
  createContext, useContext, useEffect, useRef, useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ConversationViewsProps, WorkspaceSelectedHandler } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { DispatchView, SceneView } from '@deepseek-ai/dsh-memory-remote'
import type { SceneChatBridge, SharedMemory } from './mount.ts'
import { useStore } from './useStore.ts'
import {
  CHROME, MEMORY_GROUPS, memoryNodes, type MemoryNode,
} from './sceneData.ts'
import css from './SceneViews.module.css'

/** Tiling layout: a binary split tree whose leaves are panels. The tree
 * always fills the stage exactly, so moving or resizing one panel makes the
 * others reflow and fill the remaining space — no gaps, no overlaps. */
type TileNode =
  | { kind: 'leaf'; id: string }
  | { kind: 'split'; sid: number; dir: 'h' | 'v'; ratio: number; first: TileNode; second: TileNode }

/** Split direction: `h` places children side by side (columns), `v` stacks rows. */
type Side = 'left' | 'right' | 'top' | 'bottom'

const tileLeaf = (id: string): TileNode => ({ kind: 'leaf', id })
const tileSplit = (dir: 'h' | 'v', ratio: number, first: TileNode, second: TileNode): TileNode =>
  ({ kind: 'split', sid: ++SID, dir, ratio, first, second })

let SID = 0

/** Assign fresh split ids to a tree so identity-based updates stay stable. */
function withSids(node: TileNode): TileNode {
  if (node.kind === 'leaf') return node
  return { ...node, sid: ++SID, first: withSids(node.first), second: withSids(node.second) }
}

const clampNum = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value))

/** Default tiling per view, mirroring the prototype's grid layout. */
const DEFAULT_TREES: Record<string, TileNode> = {
  command: tileSplit('h', 0.32,
    tileSplit('v', 0.5, tileLeaf('board'), tileLeaf('notice')),
    tileSplit('h', 0.42,
      tileSplit('v', 0.5, tileLeaf('inbox'), tileLeaf('pending')),
      tileLeaf('chat'))),
  project: tileSplit('h', 0.47,
    tileSplit('v', 0.5, tileLeaf('projects'), tileLeaf('projectDetail')),
    tileLeaf('chat')),
  memory: tileSplit('h', 0.62,
    tileSplit('h', 0.58, tileLeaf('graph'), tileLeaf('detail')),
    tileLeaf('chat')),
  scene: tileSplit('h', 0.47, tileSplit('v', 0.50, tileLeaf('identity'), tileLeaf('handoff')), tileLeaf('chat')),
}

/** localStorage key holding every view's saved tiling tree across reloads. */
const LAYOUT_STORAGE_KEY = 'dsh.workbench.layouts.v1'

type LayoutMap = Record<string, TileNode>

/** Structural guard so a corrupted or outdated stored tree cannot break rendering. */
function isTileNode(value: unknown): value is TileNode {
  if (typeof value !== 'object' || value === null) return false
  const node = value as Record<string, unknown>
  if (node.kind === 'leaf') return typeof node.id === 'string'
  if (node.kind === 'split') {
    return (node.dir === 'h' || node.dir === 'v')
      && typeof node.ratio === 'number' && Number.isFinite(node.ratio)
      && isTileNode(node.first) && isTileNode(node.second)
  }
  return false
}

/** Every leaf id in a tree, used to check a saved tree still fits current panels. */
function treeLeafIds(node: TileNode, out: string[]): void {
  if (node.kind === 'leaf') { out.push(node.id); return }
  treeLeafIds(node.first, out)
  treeLeafIds(node.second, out)
}

/** Read saved trees; storage may be absent or blocked, which simply means defaults. */
function loadSavedLayouts(): LayoutMap {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY)
    if (raw === null) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return {}
    const result: LayoutMap = {}
    for (const [view, node] of Object.entries(parsed)) {
      if (isTileNode(node)) result[view] = node
    }
    return result
  } catch {
    return {}
  }
}

/** Fresh default tree for a view (new split ids so edits stay identity-stable). */
function defaultTree(view: string): TileNode {
  return withSids(DEFAULT_TREES[view] ?? tileLeaf('chat'))
}

/** Resolve the tree to render: saved layout when it still matches the panels. */
function resolveTree(view: string, panelIds: readonly string[]): TileNode {
  const saved = loadSavedLayouts()[view]
  if (saved !== undefined) {
    const ids: string[] = []
    treeLeafIds(saved, ids)
    if (ids.length === panelIds.length && ids.every(id => panelIds.includes(id))) {
      return withSids(saved)
    }
  }
  return defaultTree(view)
}

/** Remove one leaf; the vacated split collapses so its sibling fills the hole. */
function removeLeaf(node: TileNode, id: string): TileNode | null {
  if (node.kind === 'leaf') return node.id === id ? null : node
  const first = removeLeaf(node.first, id)
  const second = removeLeaf(node.second, id)
  if (first === null) return second
  if (second === null) return first
  if (first === node.first && second === node.second) return node
  return { ...node, first, second }
}

/** Insert a leaf next to `target` on `side`, splitting the target's rect. */
function insertLeaf(node: TileNode, target: string, id: string, side: Side): TileNode {
  if (node.kind === 'leaf') {
    if (node.id !== target) return node
    const dir = side === 'left' || side === 'right' ? 'h' : 'v'
    const before = side === 'left' || side === 'top'
    return tileSplit(dir, 0.5, before ? tileLeaf(id) : node, before ? node : tileLeaf(id))
  }
  return { ...node, first: insertLeaf(node.first, target, id, side), second: insertLeaf(node.second, target, id, side) }
}

/** Adjust one split's ratio by an absolute delta (identified by `sid`). */
function retune(node: TileNode, sid: number, delta: number): TileNode {
  if (node.kind === 'leaf') return node
  if (node.sid === sid) return { ...node, ratio: clampNum(node.ratio + delta, 0.15, 0.85) }
  return { ...node, first: retune(node.first, sid, delta), second: retune(node.second, sid, delta) }
}

/** Pixel rect of a panel within the stage. */
interface TileRect {
  x: number
  y: number
  w: number
  h: number
}

/** A draggable boundary between the two children of one split. */
interface TileDivider {
  dir: 'h' | 'v'
  x: number
  y: number
  w: number
  h: number
  sid: number
  extent: number
}

function walkTree(node: TileNode, r: TileRect, out: Map<string, TileRect>, dividers: TileDivider[]): void {
  if (node.kind === 'leaf') {
    out.set(node.id, r)
    return
  }
  if (node.dir === 'h') {
    const w1 = Math.round(r.w * node.ratio)
    walkTree(node.first, { x: r.x, y: r.y, w: w1, h: r.h }, out, dividers)
    walkTree(node.second, { x: r.x + w1, y: r.y, w: r.w - w1, h: r.h }, out, dividers)
    dividers.push({ dir: 'h', x: r.x + w1 - 4, y: r.y, w: 8, h: r.h, sid: node.sid, extent: r.w })
  } else {
    const h1 = Math.round(r.h * node.ratio)
    walkTree(node.first, { x: r.x, y: r.y, w: r.w, h: h1 }, out, dividers)
    walkTree(node.second, { x: r.x, y: r.y + h1, w: r.w, h: r.h - h1 }, out, dividers)
    dividers.push({ dir: 'v', x: r.x, y: r.y + h1 - 4, w: r.w, h: 8, sid: node.sid, extent: r.h })
  }
}

/** Which side of `target` the pointer is on, from its rect-local position. */
function dropSide(target: TileRect, px: number, py: number): Side {
  const dx = (px - target.x) / target.w
  const dy = (py - target.y) / target.h
  if (dx < 0.25) return 'left'
  if (dx > 0.75) return 'right'
  if (dy < 0.25) return 'top'
  if (dy > 0.75) return 'bottom'
  if (Math.abs(dx - 0.5) > Math.abs(dy - 0.5)) return dx < 0.5 ? 'left' : 'right'
  return dy < 0.5 ? 'top' : 'bottom'
}

/** One panel of a tiling stage: chrome plus its content node. */
export interface StagePanel {
  id: string
  title: string
  sub?: ReactNode
  className?: string | undefined
  content: ReactNode
}

/** Panel inset (px) so tiled panels keep a small visual gap. */
const PANEL_GAP = 3

/**
 * Tiling panel stage: renders `panels` laid out by a split tree that always
 * fills the area exactly. Drag a header to dock a panel beside another; drag
 * a boundary between two panels to resize them; the rest reflow on every
 * change. Double-click a header resets the view to its default layout.
 */
export function PanelStage({ view, panels }: {
  view: string
  panels: readonly StagePanel[]
}): ReactNode {
  const stageRef = useRef<HTMLDivElement | null>(null)
  const [tree, setTree] = useState<TileNode>(() => resolveTree(view, panels.map(p => p.id)))
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [moving, setMoving] = useState<string | null>(null)
  const [drop, setDrop] = useState<{ target: string; side: Side } | null>(null)

  useEffect(() => {
    const stage = stageRef.current
    if (stage === null) return
    const measure = (): void => { setSize({ w: stage.clientWidth, h: stage.clientHeight }) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    return () => { observer.disconnect() }
  }, [])

  const commit = (next: TileNode): void => {
    const saved = loadSavedLayouts()
    saved[view] = next
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(saved))
    } catch {
      // Storage unavailable — layout still applies for this session via state.
    }
    setTree(next)
  }

  const rects = new Map<string, TileRect>()
  const dividers: TileDivider[] = []
  if (size.w > 0 && size.h > 0) walkTree(tree, { x: 0, y: 0, w: size.w, h: size.h }, rects, dividers)

  const beginMove = (event: ReactPointerEvent<HTMLElement>, id: string): void => {
    const hit = event.target as HTMLElement
    if (hit.closest('select,button,input') !== null) return
    const stage = stageRef.current
    if (stage === null) return
    event.preventDefault()
    const el = event.currentTarget
    el.setPointerCapture(event.pointerId)
    setMoving(id)
    const onMove = (move: PointerEvent): void => {
      const box = stage.getBoundingClientRect()
      const px = move.clientX - box.left
      const py = move.clientY - box.top
      let found: { target: string; side: Side } | null = null
      for (const [pid, rect] of rects) {
        if (pid === id) continue
        if (px >= rect.x && px < rect.x + rect.w && py >= rect.y && py < rect.y + rect.h) {
          found = { target: pid, side: dropSide(rect, px, py) }
          break
        }
      }
      setDrop((prev) => {
        if (prev === null && found === null) return prev
        if (prev !== null && found !== null && prev.target === found.target && prev.side === found.side) return prev
        return found
      })
    }
    const onEnd = (): void => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onEnd)
      el.removeEventListener('pointercancel', onEnd)
      setMoving(null)
      setDrop((last) => {
        const without = removeLeaf(tree, id)
        if (last !== null && without !== null) commit(insertLeaf(without, last.target, id, last.side))
        return null
      })
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onEnd)
    el.addEventListener('pointercancel', onEnd)
  }

  const beginResize = (event: ReactPointerEvent<HTMLElement>, divider: TileDivider): void => {
    const el = event.currentTarget
    const startX = event.clientX
    const startY = event.clientY
    el.setPointerCapture(event.pointerId)
    event.preventDefault()
    const onMove = (move: PointerEvent): void => {
      const delta = divider.dir === 'h'
        ? (move.clientX - startX) / divider.extent
        : (move.clientY - startY) / divider.extent
      commit(retune(tree, divider.sid, delta))
    }
    const onEnd = (): void => {
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onEnd)
      el.removeEventListener('pointercancel', onEnd)
    }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onEnd)
    el.addEventListener('pointercancel', onEnd)
  }

  const previewRect = (): TileRect | null => {
    if (drop === null) return null
    const rect = rects.get(drop.target)
    if (rect === undefined) return null
    if (drop.side === 'left') return { x: rect.x, y: rect.y, w: rect.w / 2, h: rect.h }
    if (drop.side === 'right') return { x: rect.x + rect.w / 2, y: rect.y, w: rect.w / 2, h: rect.h }
    if (drop.side === 'top') return { x: rect.x, y: rect.y, w: rect.w, h: rect.h / 2 }
    return { x: rect.x, y: rect.y + rect.h / 2, w: rect.w, h: rect.h / 2 }
  }

  const shown = previewRect()
  return (
    <div ref={stageRef} className={css.stageArea}>
      {panels.map((panel) => {
        const rect = rects.get(panel.id)
        if (rect === undefined) return null
        return (
          <section
            key={panel.id}
            className={`${css.panel} ${panel.className ?? ''} ${moving === panel.id ? css.dragging : ''}`}
            style={{
              left: rect.x + PANEL_GAP,
              top: rect.y + PANEL_GAP,
              width: rect.w - PANEL_GAP * 2,
              height: rect.h - PANEL_GAP * 2,
            }}
          >
            <div
              className={css.phead}
              title={panel.title}
              onPointerDown={(e) => { beginMove(e, panel.id) }}
              onDoubleClick={() => { commit(defaultTree(view)) }}
            >
              <span>{panel.title}</span>
              {panel.sub !== undefined && <span className={css.acts}>{panel.sub}</span>}
            </div>
            <div className={css.pbody}>{panel.content}</div>
          </section>
        )
      })}
      {shown !== null && (
        <div
          className={css.preview}
          style={{ left: shown.x + PANEL_GAP, top: shown.y + PANEL_GAP, width: shown.w - PANEL_GAP * 2, height: shown.h - PANEL_GAP * 2 }}
        />
      )}
      {dividers.map(divider => (
        <div
          key={divider.sid}
          className={divider.dir === 'h' ? css.splitterV : css.splitterH}
          style={{ left: divider.x, top: divider.y, width: divider.w, height: divider.h }}
          onPointerDown={(e) => { beginResize(e, divider) }}
        />
      ))}
    </div>
  )
}

/** One parsed line of the real `_shared/跨场景通知.md` body. */
interface NoticeRow {
  readonly key: string
  readonly time: string
  readonly text: string
}

/** Parse the notices RPC text (one `- <stamp>（来自 <domain>）：<text>` line per notice). */
function noticeRows(text: string): readonly NoticeRow[] {
  return text.split('\n')
    .filter(line => line.startsWith('- '))
    .map((line, index): NoticeRow => {
      const body = line.slice(2)
      const open = body.indexOf('（来自 ')
      const close = body.indexOf('）：')
      if (open > 0 && close > open) {
        const stamp = body.slice(0, open)
        const from = body.slice(open + 4, close)
        const message = body.slice(close + 2)
        const time = stamp.length >= 16 ? `${stamp.slice(5, 10)} ${stamp.slice(11, 16)}` : stamp
        return { key: String(index), time, text: `${from}：${message}` }
      }
      return { key: String(index), time: '', text: body }
    })
}

/** Map one ledger state onto the prototype's three display states. */
function dispatchState(state: DispatchView['state']): 'run' | 'wait' | 'done' {
  if (state === 'dispatched') return 'wait'
  if (state === 'acknowledged') return 'run'
  return 'done'
}

/** Renderer for one retained workbench chat session through the main conversation UI. */
export interface SceneChatRuntime {
  readonly renderChat: (reference: SessionReference) => ReactNode
}

/**
 * Runtime provided by a host that can render the shared conversation frame.
 * Every scene chat uses it once its session is attached; before that the panel
 * shows only the loading or empty hint.
 */
export const SceneChatRuntimeContext = createContext<SceneChatRuntime | null>(null)

/**
 * Marks a conversation frame that is itself rendered inside a workbench AI
 * panel, so the workbench frame layer passes its children through instead of
 * nesting the scene stage again.
 */
export const SceneNestedConversationContext = createContext(false)

/** A panel conversation never shows the blank-session Hero, so a workspace pick is ignored. */
const ignoreWorkspacePick: WorkspaceSelectedHandler = () => Promise.resolve()

/** The conversation view used inside a workbench AI panel: the standard chat view. */
function WorkbenchChatView({ renderSlot }: ConversationViewsProps) {
  return <>{renderSlot('conversation.session', { view: 'chat' })}</>
}

/** Shared embedded conversation used by both workbench conversation slot seats. */
function EmbeddedConversation({ renderFactorySlot }: PropsRenderFactories): ReactNode {
  return (
    <SceneNestedConversationContext.Provider value>
      {renderFactorySlot('conversation.content', {
        variant: 'embedded',
        phase: 'active',
        hero: false,
        onWorkspaceSelected: ignoreWorkspacePick,
      }, { slots: { views: WorkbenchChatView }, allowNested: true })}
    </SceneNestedConversationContext.Provider>
  )
}

/**
 * Standard conversation content rendered for one memory-domain scene's chat session.
 */
export function WorkbenchConversation({ renderFactorySlot }: PropsRuntime<'workbench.conversation'> & PropsRenderFactories): ReactNode {
  return <EmbeddedConversation renderFactorySlot={renderFactorySlot} />
}

/**
 * Scene AI panel content: the shared conversation and its composer once the
 * scene's session is attached; before that only the loading or empty hint.
 */
export function SceneChatBody({ bridge }: {
  bridge: SceneChatBridge
}): ReactNode {
  const c = CHROME.cmd
  const state = useStore(bridge.chat)
  const reference = useStore(bridge.reference)
  const runtime = useContext(SceneChatRuntimeContext)
  let emptyHint: string = c.aiEmpty
  if (state.opening) emptyHint = c.chatLoading
  else if (runtime !== null) emptyHint = c.chatIdle
  if (state.error !== '') emptyHint = state.error
  if (runtime !== null && reference !== undefined) {
    return (
      <div className={css.chatEmbed}>
        {runtime.renderChat(reference)}
      </div>
    )
  }
  return (
    <div className={css.chat}>
      <div className={css.chatfill}>
        <div className={css.empty}>{emptyHint}</div>
      </div>
    </div>
  )
}


/** Build the command domain's data cards from the live shared-layer board. */
export function commandCards(mem: SharedMemory): StagePanel[] {
  const c = CHROME.cmd
  const notices = noticeRows(mem.notices)
  const board = mem.board
  const stateText = { run: CHROME.state.run, wait: CHROME.state.wait, done: CHROME.state.done } as const
  return [
    {
      id: 'board',
      title: c.board,
      sub: `${board.dispatches.length}`,
      content: board.dispatches.length === 0
        ? <div className={css.empty}>{c.boardEmpty}</div>
        : board.dispatches.map((row) => {
          const state = dispatchState(row.state)
          return (
            <div key={row.hash} className={css.dispatch}>
              <div className={css.dh}>
                <span className={css.dt}>→ {row.to}</span>
                <span className={`${css.st} ${css['st_' + state]}`}>{stateText[state]}</span>
              </div>
              <div className={css.dl}>{row.text}</div>
            </div>
          )
        }),
    },
    {
      id: 'notice',
      title: c.notice,
      sub: c.noticeSub,
      content: notices.length === 0
        ? <div className={css.empty}>{c.noticeEmpty}</div>
        : notices.map(row => (
          <div key={row.key} className={css.notice}>
            {row.time !== '' && <span className={css.tm}>{row.time}</span>}
            <span className={css.nx}>{row.text}</span>
          </div>
        )),
    },
    {
      id: 'inbox',
      title: c.inbox,
      sub: `${board.inbox.length}`,
      content: board.inbox.length === 0
        ? <div className={css.empty}>{c.inboxEmpty}</div>
        : board.inbox.map(row => (
          <div key={row.hash} className={css.card}>
            <span className={css.info}>
              <span className={css.ct}>{row.from}</span>
              <span className={css.cs}>{row.text}</span>
            </span>
          </div>
        )),
    },
    {
      id: 'pending',
      title: c.pending,
      sub: `${board.pending.length}`,
      content: board.pending.length === 0
        ? <div className={css.empty}>{c.pendingEmpty}</div>
        : board.pending.map(rule => (
          <div key={rule.id} className={css.card}>
            <span className={css.info}>
              <span className={css.ct}>{rule.text}</span>
              <span className={css.cs}>{rule.why} · {rule.from}</span>
            </span>
          </div>
        )),
    },
  ]
}

/** Build the project domain's data cards from the scene snapshot's project table. */
export function projectCards(scene: SceneView | undefined): StagePanel[] {
  const p = CHROME.project
  const projects = scene?.projects ?? []
  return [
    {
      id: 'projects',
      title: p.list,
      sub: `${projects.length}`,
      content: projects.length === 0
        ? <div className={css.empty}>{p.listEmpty}</div>
        : projects.map((project, index) => (
          <div key={`${project.name}-${index}`} className={css.card}>
            <span className={css.info}>
              <span className={css.ct}>{`${project.status} ${project.name}`}</span>
              <span className={css.cs}>
                {`${p.deadline} ${project.deadline === '' ? p.deadlineUnset : project.deadline} · ${p.done} ${project.done}`}
              </span>
            </span>
          </div>
        )),
    },
    {
      id: 'projectDetail',
      title: p.detail,
      sub: `${projects.length}`,
      content: projects.length === 0
        ? <div className={css.empty}>{p.detailEmpty}</div>
        : projects.map((project, index) => (
          <div key={`${project.name}-${index}`} className={css.ptr}>
            <div className={css.pp}>{`${p.name}：${project.name}`}</div>
            <div className={css.pd}>{`${p.path}：${project.path}`}</div>
            <div className={css.pd}>{`${p.description}：${project.description}`}</div>
            <div className={css.pd}>{`${p.done}：${project.done}`}</div>
            <div className={css.pd}>{`${p.next}：${project.next}`}</div>
            <div className={css.pd}>
              {`${p.deadline}：${project.deadline === '' ? p.deadlineUnset : project.deadline}`}
            </div>
          </div>
        )),
    },
  ]
}

/** Pointer drag state anchored on one graph node. */
interface GraphDrag {
  readonly key: string
  readonly pointerId: number
  readonly offsetX: number
  readonly offsetY: number
}

/**
 * Memory graph: filter chips and a draggable source graph. Node positions
 * start from memoryNodes() and live only in this component's state.
 */
function MemoryGraph({ onSelect }: {
  onSelect: (node: MemoryNode) => void
}): ReactNode {
  const m = CHROME.mem
  const [nodes] = useState<readonly MemoryNode[]>(() => memoryNodes())
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>(() => (
    Object.fromEntries(nodes.map(node => [node.key, { x: node.x, y: node.y }]))
  ))
  const [filter, setFilter] = useState<string>('all')
  const [dragging, setDragging] = useState<string | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const dragRef = useRef<GraphDrag | null>(null)
  const visible = (node: MemoryNode): boolean =>
    filter === 'all' || node.group === 'all' || node.group === filter
  const positionOf = (node: MemoryNode): { x: number; y: number } =>
    positions[node.key] ?? { x: node.x, y: node.y }
  /** Convert a client pointer position to SVG viewBox coordinates (xMidYMid meet). */
  const toViewBox = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current
    if (svg === null) return null
    let ctm: Pick<DOMMatrix, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'> | null = null
    if (typeof svg.getScreenCTM === 'function') {
      try { ctm = svg.getScreenCTM() } catch { ctm = null }
    }
    if (ctm !== null) {
      const det = ctm.a * ctm.d - ctm.b * ctm.c
      if (det !== 0) {
        const dx = clientX - ctm.e
        const dy = clientY - ctm.f
        return { x: (ctm.d * dx - ctm.c * dy) / det, y: (-ctm.b * dx + ctm.a * dy) / det }
      }
    }
    const rect = svg.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const scale = Math.min(rect.width / 900, rect.height / 600)
    const offsetX = rect.left + (rect.width - 900 * scale) / 2
    const offsetY = rect.top + (rect.height - 600 * scale) / 2
    return { x: (clientX - offsetX) / scale, y: (clientY - offsetY) / scale }
  }
  const beginDrag = (event: ReactPointerEvent<SVGGElement>, node: MemoryNode): void => {
    event.preventDefault()
    event.stopPropagation()
    const point = toViewBox(event.clientX, event.clientY)
    const current = positionOf(node)
    dragRef.current = {
      key: node.key,
      pointerId: event.pointerId,
      offsetX: point === null ? 0 : point.x - current.x,
      offsetY: point === null ? 0 : point.y - current.y,
    }
    setDragging(node.key)
    onSelect(node)
    const target = event.currentTarget as unknown as {
      setPointerCapture?: (pointerId: number) => void
    }
    target.setPointerCapture?.(event.pointerId)
  }
  const moveDrag = (event: ReactPointerEvent<SVGGElement>): void => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    const node = nodes.find(item => item.key === drag.key)
    if (node === undefined) return
    const point = toViewBox(event.clientX, event.clientY)
    if (point === null) return
    event.preventDefault()
    const margin = node.r + 11
    const x = clampNum(point.x - drag.offsetX, margin, 900 - margin)
    const y = clampNum(point.y - drag.offsetY, margin, 600 - margin)
    setPositions(current => ({ ...current, [drag.key]: { x, y } }))
  }
  const endDrag = (event: ReactPointerEvent<SVGGElement>): void => {
    const drag = dragRef.current
    if (drag === null || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    setDragging(null)
    const target = event.currentTarget as unknown as {
      releasePointerCapture?: (pointerId: number) => void
    }
    target.releasePointerCapture?.(event.pointerId)
  }
  const root = nodes.find(node => node.key === 'root')
  const rootPos = root === undefined ? { x: 450, y: 300 } : positionOf(root)
  return (
    <div className={css.memGraph}>
      <div className={css.chips}>
        {['all', ...MEMORY_GROUPS.map(group => group.id)].map((id) => {
          const label = id === 'all' ? m.all : MEMORY_GROUPS.find(group => group.id === id)?.label ?? id
          return (
            <button
              key={id}
              type="button"
              className={`${css.chip} ${filter === id ? css.chipOn : ''}`}
              onClick={() => { setFilter(id) }}
            >
              {label}
            </button>
          )
        })}
      </div>
      <div className={css.graphWrap}>
        <svg ref={svgRef} viewBox="0 0 900 600" preserveAspectRatio="xMidYMid meet" className={css.graph}>
          {nodes.filter(node => node.glyph === 'group').map((node) => {
            const pos = positionOf(node)
            return (
              <line key={`l-${node.key}`} data-edge={node.key}
                x1={rootPos.x} y1={rootPos.y} x2={pos.x} y2={pos.y}
                stroke={node.color} strokeOpacity="0.5" strokeWidth="1.2" />
            )
          })}
          {nodes.map((node) => {
            const pos = positionOf(node)
            const glyphClass = node.glyph === 'core' ? css.labelCore : css.label
            return (
              <g
                key={node.key}
                data-node={node.key}
                className={`${visible(node) ? css.gnode : css.gdim}${dragging === node.key ? ` ${css.gnodeDragging}` : ''}`}
                onClick={() => { onSelect(node) }}
                onPointerDown={(event) => { beginDrag(event, node) }}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                <circle cx={pos.x} cy={pos.y} r={node.r + 11} fill={node.color} className={css.halo} />
                <circle cx={pos.x} cy={pos.y} r={node.r} fill={node.color} className={css.core} />
                <text
                  x={pos.x + (node.glyph === 'group' ? node.r + 8 : 0)}
                  y={pos.y - (node.glyph === 'core' ? 20 : node.r + 2)}
                  className={glyphClass}
                  textAnchor={node.glyph === 'file' || node.glyph === 'core' ? 'middle' : undefined}
                >
                  {node.label}
                </text>
              </g>
            )
          })}
        </svg>
        <div className={css.legend}>
          {MEMORY_GROUPS.map(group => (
            <span key={group.id}>
              <i style={{ background: group.color }} />
              {group.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Memory detail: the saved text behind the selected graph node, or the empty hint. */
function MemoryDetail({ selected }: { selected: MemoryNode | null }): ReactNode {
  const m = CHROME.mem
  if (selected === null) return <div className={css.empty}>{m.empty}</div>
  return (
    <div className={css.memDetail}>
      <div className={css.path}>{selected.path}</div>
      <pre className={css.text}>{selected.text}</pre>
      <div className={css.stat}>{m.size} {selected.size}</div>
    </div>
  )
}

/** Build the memory domain's graph and detail cards. */
export function memoryCards(
  selected: MemoryNode | null,
  onSelect: (node: MemoryNode) => void,
): StagePanel[] {
  const m = CHROME.mem
  return [
    {
      id: 'graph',
      title: m.title,
      sub: m.click,
      className: css.graphPanel,
      content: <MemoryGraph onSelect={onSelect} />,
    },
    {
      id: 'detail',
      title: m.content,
      content: <MemoryDetail selected={selected} />,
    },
  ]
}

/** Build the shared AI panel for any domain, wired to that domain's scene chat. */
export function chatPanel(title: string, bridge: SceneChatBridge, action?: ReactNode): StagePanel {
  return {
    id: 'chat',
    title,
    ...(action === undefined ? {} : { sub: action }),
    className: css.chatPanel,
    content: <SceneChatBody bridge={bridge} />,
  }
}
