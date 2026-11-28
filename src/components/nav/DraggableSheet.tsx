/* Feuille blanche sur fond noir fixe : glisser, ressort iOS, défilement interne une fois en haut. */
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react"
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react"
import { hapticTap } from "../../lib/haptics"

export const SHEET_OVERLAP = 40
export const SHEET_SPRING = { type: "spring" as const, stiffness: 520, damping: 42, mass: .85 }
const DRAG_THRESHOLD = 10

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
  lastY: number
  lastT: number
  vy: number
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
  const drag = useRef<DragState>({ id: -1, startY: 0, startX: 0, startMotion: 0, startScroll: 0, mode: "idle", moved: false, lastY: 0, lastT: 0, vy: 0 })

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

  const snapSheet = (vy: number) => {
    if (!snap || reduce) return
    const expandY = snap.expandY
    const target = vy < -450 || y.get() < expandY * .45 ? expandY : 0
    setExpanded(target !== 0)
    void animate(y, target, SHEET_SPRING).then(() => { void hapticTap("select") })
  }

  const onPointerDown = (e: PointerEvent) => {
    if (reduce || !snap) return
    if (e.button !== 0) return
    drag.current = {
      id: e.pointerId,
      startY: e.clientY,
      startX: e.clientX,
      startMotion: y.get(),
      startScroll: scrollRef.current?.scrollTop ?? 0,
      mode: "idle",
      moved: false,
      lastY: e.clientY,
      lastT: performance.now(),
      vy: 0,
    }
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
      const atTop = s.startMotion <= snap.expandY + 6
      if (!atTop) s.mode = "sheet"
      else if (s.startScroll > 0) s.mode = "scroll"
      else if (dy < 0) s.mode = "scroll"
      else s.mode = "sheet"
    }

    if (s.mode === "sheet") {
      e.preventDefault()
      const next = Math.min(0, Math.max(snap.expandY, s.startMotion + dy))
      y.set(next)
      setExpanded(next <= snap.expandY + 6)
    }
  }

  const endDrag = (e: PointerEvent) => {
    const s = drag.current
    if (s.id !== e.pointerId) return
    if (s.mode === "sheet") snapSheet(s.vy)
    if (s.moved && s.mode === "sheet") e.preventDefault()
    try { sheetRef.current?.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
    drag.current.id = -1
  }

  const onScroll = () => {
    if (!snap || reduce) return
    const atTop = y.get() <= snap.expandY + 6
    if (!atTop && scrollRef.current) scrollRef.current.scrollTop = 0
  }

  const inner = <div className={`flex flex-col ${flush ? "" : "px-4"}`}>{children}</div>

  return (
    <motion.div
      ref={sheetRef}
      data-ios-sheet
      className="ak-sheet akno-light absolute inset-x-0 z-20 flex max-h-[100dvh] flex-col bg-[#fff] shadow-[0_-8px_32px_rgba(0,0,0,.35)]"
      style={{ top: snap?.top ?? "42%", bottom: 0, minHeight: "100dvh", y }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div aria-hidden className="ak-grab pointer-events-none shrink-0" />
      {chips && <div className="no-scrollbar pointer-events-auto flex shrink-0 gap-2 overflow-x-auto px-5 pb-2">{chips}</div>}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="pointer-events-auto flex min-h-0 flex-1 flex-col overflow-x-hidden overscroll-y-contain"
        style={{
          paddingBottom: "var(--page-bottom)",
          WebkitOverflowScrolling: "touch",
          overflowY: expanded || reduce ? "auto" : "hidden",
          touchAction: "pan-y",
        }}
      >
        {stagger
          ? <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: .03 } } }}>{inner}</motion.div>
          : inner}
      </div>
    </motion.div>
  )
}