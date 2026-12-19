/** Scene stage: tiling panels, embedded conversation, and the scene AI composer. */

import {
  createContext, useContext, useEffect, useRef, useState,
  type ChangeEvent, type ClipboardEvent, type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { ConversationViewsProps, WorkspaceSelectedHandler } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsRenderFactories, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { sceneImageMediaType, type SceneChatBridge } from './mount.ts'
import { useStore } from './useStore.ts'
import { CHROME } from './sceneData.ts'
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

/** One pasted image staged in the scene chat composer. */
interface DraftImage {
  readonly file: File
  readonly previewUrl: string
}

/** Renderer for one retained workbench chat session through the main conversation UI. */
export interface SceneChatRuntime {
  readonly renderChat: (reference: SessionReference) => ReactNode
}

/**
 * Runtime provided by a host that can render the shared conversation frame.
 * Absent means the local lightweight chat renderer is used instead.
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
 * Scene AI panel content: the shared conversation, composer, and paste/attach handling.
 */
export function SceneChatBody({ bridge, placeholder }: {
  bridge: SceneChatBridge
  placeholder?: string | undefined
}): ReactNode {
  const c = CHROME.cmd
  const state = useStore(bridge.chat)
  const reference = useStore(bridge.reference)
  const runtime = useContext(SceneChatRuntimeContext)
  const [draft, setDraft] = useState('')
  const [images, setImages] = useState<readonly DraftImage[]>([])
  const [localError, setLocalError] = useState('')
  const [sending, setSending] = useState(false)
  const previewUrls = useRef(new Set<string>())
  const fileInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => () => {
    for (const url of previewUrls.current) URL.revokeObjectURL(url)
    previewUrls.current.clear()
  }, [])
  const removeImage = (previewUrl: string): void => {
    previewUrls.current.delete(previewUrl)
    URL.revokeObjectURL(previewUrl)
    setImages(current => current.filter(image => image.previewUrl !== previewUrl))
  }
  const addImages = (files: readonly File[]): void => {
    const accepted = files.filter(file => sceneImageMediaType(file.type) !== undefined)
    if (accepted.length < files.length) setLocalError(c.imageUnsupported)
    else setLocalError('')
    if (accepted.length === 0) return
    const next: DraftImage[] = accepted.map((file) => {
      const previewUrl = URL.createObjectURL(file)
      previewUrls.current.add(previewUrl)
      return { file, previewUrl }
    })
    setImages(current => [...current, ...next])
  }
  const onPaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    const files: File[] = []
    for (const item of Array.from(event.clipboardData.items)) {
      if (item.kind !== 'file') continue
      const file = item.getAsFile()
      if (file !== null && file.type.startsWith('image/')) files.push(file)
    }
    if (files.length === 0) return
    event.preventDefault()
    const text = event.clipboardData.getData('text/plain')
    if (text !== '') setDraft(current => current + text)
    addImages(files)
  }
  const onPickImages = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    addImages(files)
  }
  const send = (): void => {
    const text = draft.trim()
    if ((text === '' && images.length === 0) || sending) return
    setSending(true)
    setLocalError('')
    void bridge.send(text, images.map(image => image.file)).then((ok) => {
      setSending(false)
      if (!ok) return
      setDraft('')
      for (const image of images) {
        previewUrls.current.delete(image.previewUrl)
        URL.revokeObjectURL(image.previewUrl)
      }
      setImages([])
    })
  }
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
        {state.messages.length === 0
          ? <div className={css.empty}>{emptyHint}</div>
          : state.messages.map(row => (
            <div
              key={row.id}
              className={`${css.bubble} ${row.role === 'user' ? css.me : css.ai}`}
            >
              {row.text}
            </div>
          ))}
        {state.running && <div className={`${css.bubble} ${css.ai}`}>{c.aiThinking}</div>}
      </div>
      {(localError !== '' || (state.error !== '' && state.messages.length > 0)) && (
        <div className={css.chaterr}>{localError !== '' ? localError : state.error}</div>
      )}
      <div className={css.composer} onPaste={onPaste}>
        {images.length > 0 && (
          <div className={css.attachRow}>
            {images.map(image => (
              <span key={image.previewUrl} className={css.attach}>
                <img className={css.attachImg} src={image.previewUrl} alt={image.file.name} />
                <button
                  type="button"
                  className={css.attachX}
                  aria-label={`${c.imageRemove} ${image.file.name}`}
                  onClick={() => { removeImage(image.previewUrl) }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <div className={css.crow}>
          <button
            type="button"
            className={css.attachBtn}
            aria-label={c.imageAdd}
            title={c.imageAdd}
            onClick={() => { fileInputRef.current?.click() }}
          >
            ＋
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={onPickImages}
          />
          <input
            className={css.input}
            value={draft}
            placeholder={placeholder ?? c.placeholder}
            onChange={(e) => { setDraft(e.currentTarget.value) }}
            onKeyDown={(e) => { if (e.key === 'Enter') send() }}
          />
          <button
            type="button"
            className={css.send}
            disabled={sending || (draft.trim() === '' && images.length === 0)}
            onClick={send}
          >
            ↑
          </button>
        </div>
      </div>
    </div>
  )
}
