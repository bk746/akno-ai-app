/* Feuille blanche sur fond noir fixe : glisser, ressort iOS, défilement interne une fois en haut. */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react"
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react"
import { hapticTap } from "../../lib/haptics"

export const SHEET_OVERLAP = 40
export const SHEET_SPRING = { type: "spring" as const, stiffness: 520, damping: 42, mass: .85 }
const DRAG_THRESHOLD = 8
const SNAP_VY = 520

type Snap = { top: number; expandY: number }

type DragMode = "idle" | "sheet" | "scroll"

type DragState = {
  id: number
  startY: number
  startX: number
  startMotion: number
  startScroll: number
  mode: DragMode
  moved: boolean
  forceSheet: boolean
  lastY: number
  lastT: number
  vy: number
}

const isSheetHandle = (sheet: HTMLElement | null, e: PointerEvent) => {
  const t = e.target as HTMLElement
  if (t.closest("[data-sheet-grab],[data-sheet-header],[data-ios-chips]")) return true
  if (!sheet) return false
  return e.clientY - sheet.getBoundingClientRect().top < 72
}

export function DraggableSheet({
  headRef,
  heroRef,
  scrollRef,
  chips,
  flush,
  stagger,
  children,
}: {
  headRef: RefObject<HTMLDivElement | null>
  heroRef: RefObject<HTMLDivElement | null>
  scrollRef: RefObject<HTMLDivElement | null>
  chips?: ReactNode
  flush?: boolean
  stagger?: boolean
  children: ReactNode
}) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  const y = useMotionValue(0)
  const [snap, setSnap] = useState<Snap | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [sheetDrag, setSheetDrag] = useState(false)
  const draggingSheet = useRef(false)
  const drag = useRef<DragState>({ id: -1, startY: 0, startX: 0, startMotion: 0, startScroll: 0, mode: "idle", moved: false, forceSheet: false, lastY: 0, lastT: 0, vy: 0 })

  useLayoutEffect(() => {
    const measure = () => {
      const nav = headRef.current?.offsetHeight ?? 0
      const heroH = heroRef.current?.offsetHeight ?? 0
      const collapsedTop = nav + heroH - SHEET_OVERLAP
      const expandedTop = nav + 2
      setSnap({ top: collapsedTop, expandY: expandedTop - collapsedTop })
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (headRef.current) ro.observe(headRef.current)
    if (heroRef.current) ro.observe(heroRef.current)
    return () => ro.disconnect()
  }, [headRef, heroRef])

  useLayoutEffect(() => {
    if (reduce && snap) {
      y.set(snap.expandY)
      setExpanded(true)
    }
  }, [reduce, snap, y])

  const sheetExpanded = () => !snap || Math.abs(y.get() - snap.expandY) < 8

  const snapSheet = (vy: number) => {
    if (!snap || reduce) return
    const ey = snap.expandY
    const curr = y.get()
    let target: number
    if (vy > SNAP_VY) target = 0
    else if (vy < -SNAP_VY) target = ey
    else {
      const mid = ey / 2
      target = curr < mid ? ey : 0
    }
    setExpanded(target === ey)
    void animate(y, target, SHEET_SPRING).then(() => { void hapticTap("select") })
  }

  const applySheet = (e: PointerEvent, s: DragState) => {
    if (!snap) return
    e.preventDefault()
    if (!draggingSheet.current) { draggingSheet.current = true; setSheetDrag(true) }
    const dy = e.clientY - s.startY
    const next = Math.min(0, Math.max(snap.expandY, s.startMotion + dy))
    y.set(next)
    setExpanded(Math.abs(next - snap.expandY) < 8)
  }

  const pickMode = (s: DragState, dy: number, dx: number) => {
    if (!snap) return
    if (s.forceSheet) { s.mode = "sheet"; return }
    const expanded = sheetExpanded()
  const scrollTop = scrollRef.current?.scrollTop ?? 0
    if (!expanded) { s.mode = "sheet"; return }
    if (dy > 0) s.mode = scrollTop > 0 ? "scroll" : "sheet"
    else s.mode = "scroll"
    void dx
  }

  const onPointerDown = (e: PointerEvent) => {
    if (reduce || !snap) return
    if (e.button !== 0) return
    const forceSheet = isSheetHandle(sheetRef.current, e)
    drag.current = {
      id: e.pointerId,
      startY: e.clientY,
      startX: e.clientX,
      startMotion: y.get(),
      startScroll: scrollRef.current?.scrollTop ?? 0,
      mode: forceSheet ? "sheet" : "idle",
      moved: forceSheet,
      forceSheet,
      lastY: e.clientY,
      lastT: performance.now(),
      vy: 0,
    }
    if (forceSheet) sheetRef.current?.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: PointerEvent) => {
    const s = drag.current
    if (!snap || s.id !== e.pointerId) return
    const dy = e.clientY - s.startY
    const dx = e.clientX - s.startX
    const now = performance.now()
    const dt = Math.max(now - s.lastT, 1)
    s.vy = ((e.clientY - s.lastY) / dt) * 1000
    s.lastY = e.clientY
    s.lastT = now

    if (s.mode === "idle") {
      if (Math.abs(dy) < DRAG_THRESHOLD && Math.abs(dx) < DRAG_THRESHOLD) return
      s.moved = true
      sheetRef.current?.setPointerCapture(e.pointerId)
      pickMode(s, dy, dx)
    }

    if (s.mode === "scroll") {
      const sc = scrollRef.current
      if (!sc) return
      const max = Math.max(0, sc.scrollHeight - sc.clientHeight)
      const nextTop = Math.max(0, Math.min(max, s.startScroll - dy))
      sc.scrollTop = nextTop
      if (nextTop <= 0 && dy > 0) {
        s.mode = "sheet"
        s.startY = e.clientY
        s.startMotion = y.get()
        applySheet(e, s)
      }
      return
    }

    if (s.mode === "sheet") applySheet(e, s)
  }

  const endDrag = (e: PointerEvent) => {
    const s = drag.current
    if (s.id !== e.pointerId) return
    draggingSheet.current = false
    setSheetDrag(false)
    if (s.mode === "sheet") snapSheet(s.vy)
    if (s.moved && s.mode === "sheet") e.preventDefault()
    try { sheetRef.current?.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
    drag.current = { ...drag.current, id: -1, mode: "idle", forceSheet: false }
  }

  const onScroll = () => {
    if (!snap || reduce) return
    if (!sheetExpanded() && scrollRef.current) scrollRef.current.scrollTop = 0
  }

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const block = (e: TouchEvent) => {
      const s = drag.current
      if (s.id >= 0 && (s.mode === "sheet" || draggingSheet.current)) e.preventDefault()
    }
    el.addEventListener("touchmove", block, { passive: false })
    return () => el.removeEventListener("touchmove", block)
  }, [scrollRef])

  const inner = <div className={`flex flex-col ${flush ? "" : "px-4"}`}>{children}</div>

  return (
    <motion.div
      ref={sheetRef}
      data-ios-sheet
      className="ak-sheet akno-light absolute inset-x-0 z-20 flex max-h-[100dvh] flex-col bg-[#fff] shadow-[0_-8px_32px_rgba(0,0,0,.35)]"
      style={{ top: snap?.top ?? "42%", bottom: 0, minHeight: "100dvh", y, touchAction: sheetDrag ? "none" : "pan-y" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div aria-hidden data-sheet-grab className="ak-grab shrink-0 touch-none" />
      {chips && <div data-ios-chips className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto px-5 pb-2 touch-none">{chips}</div>}
      <div
        ref={scrollRef}
        data-kb-scroll
        onScroll={onScroll}
        className="flex min-h-0 flex-1 flex-col overflow-x-hidden overscroll-y-contain"
        style={{
          paddingBottom: "calc(var(--page-bottom) + var(--kb-height, 0px))",
          scrollPaddingBottom: "calc(var(--page-bottom) + var(--kb-height, 0px))",
          WebkitOverflowScrolling: "touch",
          overflowY: expanded || reduce ? "auto" : "hidden",
          overscrollBehavior: "contain",
        }}
      >
        {stagger
          ? <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: .03 } } }}>{inner}</motion.div>
          : inner}
      </div>
    </motion.div>
  )
}