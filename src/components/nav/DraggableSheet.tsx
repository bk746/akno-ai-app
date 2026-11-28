/* Feuille blanche sur fond noir fixe : glisser, ressort iOS, défilement interne natif une fois en haut. */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react"
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react"
import { hapticTap } from "../../lib/haptics"
import { IosScroll } from "./IosScroll"

export const SHEET_OVERLAP = 40
export const SHEET_SPRING = { type: "spring" as const, stiffness: 520, damping: 42, mass: .85 }
const DRAG_THRESHOLD = 8
const SNAP_VY = 520

type Snap = { top: number; expandY: number }

type DragState = {
  id: number
  startY: number
  startMotion: number
  moved: boolean
  lastY: number
  lastT: number
  vy: number
}

const isSheetHandle = (e: PointerEvent) => {
  const t = e.target as HTMLElement
  return !!t.closest("[data-sheet-grab],[data-sheet-header],[data-ios-chips]")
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
  const drag = useRef<DragState>({ id: -1, startY: 0, startMotion: 0, moved: false, lastY: 0, lastT: 0, vy: 0 })
  const dragging = useRef(false)
  const expandedRef = useRef(!!reduce)

  const setDragVisual = (on: boolean) => {
    const el = sheetRef.current
    if (!el) return
    dragging.current = on
    el.style.willChange = on ? "transform" : "auto"
    el.style.touchAction = on ? "none" : "pan-y"
  }

  const syncScroll = (motionY: number) => {
    const sc = scrollRef.current
    if (!sc || !snap) return
    const ex = Math.abs(motionY - snap.expandY) < 8
    expandedRef.current = ex
    sc.style.overflowY = reduce || ex ? "auto" : "hidden"
    if (!ex) sc.scrollTop = 0
  }

  useLayoutEffect(() => {
    const measure = () => {
      const nav = headRef.current?.offsetHeight ?? 0
      const heroH = heroRef.current?.offsetHeight ?? 0
      const collapsedTop = nav + heroH - SHEET_OVERLAP
      const expandedTop = nav + 2
      const next = { top: collapsedTop, expandY: expandedTop - collapsedTop }
      setSnap(prev => (prev && Math.abs(prev.top - next.top) < 6 ? { ...prev, expandY: next.expandY } : next))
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
      expandedRef.current = true
      syncScroll(snap.expandY)
    }
  }, [reduce, snap, y])

  useEffect(() => {
    if (!snap) return
    return y.on("change", v => syncScroll(v))
  }, [snap, y, scrollRef, reduce])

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
    void animate(y, target, SHEET_SPRING).then(() => { void hapticTap("select") })
  }

  const onPointerDown = (e: PointerEvent) => {
    if (reduce || !snap || e.button !== 0) return
    const sc = scrollRef.current
    const inScroll = sc?.contains(e.target as Node)
    const force = isSheetHandle(e)
    const ex = expandedRef.current
    if (inScroll && ex && !force) return
    if (inScroll && ex && (sc?.scrollTop ?? 0) > 0 && !force) return
    drag.current = {
      id: e.pointerId,
      startY: e.clientY,
      startMotion: y.get(),
      moved: force,
      lastY: e.clientY,
      lastT: performance.now(),
      vy: 0,
    }
    if (force) {
      setDragVisual(true)
      sheetRef.current?.setPointerCapture(e.pointerId)
    }
  }

  const onPointerMove = (e: PointerEvent) => {
    const s = drag.current
    if (!snap || s.id !== e.pointerId) return
    const dy = e.clientY - s.startY
    const now = performance.now()
    const dt = Math.max(now - s.lastT, 1)
    s.vy = ((e.clientY - s.lastY) / dt) * 1000
    s.lastY = e.clientY
    s.lastT = now
    if (!s.moved) {
      if (Math.abs(dy) < DRAG_THRESHOLD) return
      s.moved = true
      setDragVisual(true)
      try { sheetRef.current?.setPointerCapture(e.pointerId) } catch { /* */ }
    }
    e.preventDefault()
    const next = Math.min(0, Math.max(snap.expandY, s.startMotion + dy))
    y.set(next)
  }

  const endDrag = (e: PointerEvent) => {
    const s = drag.current
    if (s.id !== e.pointerId) return
    setDragVisual(false)
    if (s.moved) snapSheet(s.vy)
    if (s.moved) e.preventDefault()
    try { sheetRef.current?.releasePointerCapture(e.pointerId) } catch { /* */ }
    drag.current = { ...drag.current, id: -1, moved: false }
  }

  useEffect(() => {
    const sc = scrollRef.current
    if (!sc) return
    const block = (e: TouchEvent) => { if (dragging.current) e.preventDefault() }
    sc.addEventListener("touchstart", () => {}, { passive: true })
    sc.addEventListener("touchmove", block, { passive: false })
    return () => sc.removeEventListener("touchmove", block)
  }, [scrollRef])

  const inner = <>
    <div data-ios-scroll-sentinel aria-hidden />
    <div className={`flex flex-col ${flush ? "" : "px-4"}`}>{children}</div>
  </>

  const top = useTransform(y, v => (snap ? snap.top + v : null))

  return (
    <motion.div
      ref={sheetRef}
      data-ios-sheet
      className="ak-sheet akno-light fixed inset-x-0 bottom-0 z-20 flex min-h-0 flex-col bg-[#fff] shadow-[0_-8px_32px_rgba(0,0,0,.35)]"
      style={{ top: snap ? top : "42%", bottom: 0, touchAction: "pan-y" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div aria-hidden data-sheet-grab className="ak-grab shrink-0 touch-none" />
      {chips && <div data-ios-chips className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto px-5 pb-2 touch-none">{chips}</div>}
      <IosScroll
        ref={scrollRef}
        page
        style={{
          overflowY: "hidden",
          paddingBottom: "var(--page-bottom)",
          scrollPaddingBottom: "var(--page-bottom)",
        }}
      >
        {stagger
          ? <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: .03 } } }}>{inner}</motion.div>
          : inner}
      </IosScroll>
    </motion.div>
  )
}