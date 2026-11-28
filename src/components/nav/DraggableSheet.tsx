/* Feuille blanche sur fond noir fixe : glisser, ressort iOS, défilement interne natif une fois en haut. */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from "react"
import { motion, useReducedMotion } from "motion/react"
import { hapticTap } from "../../lib/haptics"
import { IosScroll } from "./IosScroll"

export const SHEET_OVERLAP = 40
const SNAP_VY = 520
const SNAP_EASE = "cubic-bezier(0.32, 0.72, 0, 1)"
const TAP_SLOP = 8

type Snap = { top: number; expandY: number }

type TouchDrag = {
  on: boolean
  engaged: boolean
  startY: number
  startX: number
  startTy: number
  lastY: number
  lastT: number
  vy: number
}

const isSheetHandle = (e: { target: EventTarget | null }) => {
  const t = e.target as HTMLElement
  return !!t?.closest?.("[data-sheet-grab],[data-sheet-header],[data-ios-chips]")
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
  const [snap, setSnap] = useState<Snap | null>(null)
  const snapRef = useRef<Snap | null>(null)
  const sheetTy = useRef(0)
  const expandedRef = useRef(!!reduce)
  const touchDrag = useRef<TouchDrag>({ on: false, engaged: false, startY: 0, startX: 0, startTy: 0, lastY: 0, lastT: 0, vy: 0 })
  const ptrDrag = useRef({ id: -1, startY: 0, startTy: 0, moved: false, lastY: 0, lastT: 0, vy: 0 })

  snapRef.current = snap

  const isSheetUp = () => {
    const s = snapRef.current
    if (!s) return false
    return Math.abs(sheetTy.current - s.expandY) < 8
  }

  const syncScroll = (ty: number) => {
    const sc = scrollRef.current
    const s = snapRef.current
    if (!sc || !s) return
    const ex = Math.abs(ty - s.expandY) < 8
    expandedRef.current = ex
    sc.style.overflowY = reduce || ex ? "auto" : "hidden"
    if (!ex) sc.scrollTop = 0
  }

  const applyTy = (v: number, slide = false) => {
    const el = sheetRef.current
    const s = snapRef.current
    if (!el || !s) return
    const ty = Math.min(0, Math.max(s.expandY, v))
    sheetTy.current = ty
    if (slide) {
      el.style.transition = `transform 0.4s ${SNAP_EASE}`
      const done = () => {
        el.style.transition = ""
        el.removeEventListener("transitionend", done)
      }
      el.addEventListener("transitionend", done)
    } else {
      el.style.transition = "none"
    }
    /* Feuille posée à sa hauteur MAXIMALE (top = position haute, bottom = 0, safe-area comprise), abaissée par transform :
       son bas dépasse sous l'écran, donc plus de bande noire quand la carte est tirée vers le haut. */
    el.style.transform = `translate3d(0,${ty - s.expandY}px,0)`
    syncScroll(ty)
  }

  const snapEnd = (vy: number) => {
    const s = snapRef.current
    if (!s || reduce) return
    const ey = s.expandY
    const curr = sheetTy.current
    let target: number
    if (vy > SNAP_VY) target = 0
    else if (vy < -SNAP_VY) target = ey
    else {
      const mid = ey / 2
      target = curr < mid ? ey : 0
    }
    applyTy(target, true)
    void hapticTap("select")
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
    if (!snap) return
    if (reduce) {
      applyTy(snap.expandY)
      expandedRef.current = true
    } else {
      applyTy(sheetTy.current)
    }
  }, [snap, reduce])

  useEffect(() => {
    const sheet = sheetRef.current
    const sc = scrollRef.current
    if (!sheet || !sc || reduce) return
    let raf = 0
    const moveSheet = (ty: number) => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => applyTy(ty))
    }

    const shouldDrag = (scrollTop: number, dy: number) => {
      const up = isSheetUp()
      if (!up) return true
      return scrollTop <= 0 && dy > 0
    }

    const onStart = (e: TouchEvent) => {
      if (!snapRef.current || e.touches.length !== 1) return
      const t = e.touches[0]
      touchDrag.current = {
        on: true,
        engaged: false,
        startY: t.clientY,
        startX: t.clientX,
        startTy: sheetTy.current,
        lastY: t.clientY,
        lastT: performance.now(),
        vy: 0,
      }
    }

    const onMove = (e: TouchEvent) => {
      const st = touchDrag.current
      if (!st.on || !snapRef.current || e.touches.length !== 1) return
      const t = e.touches[0]
      const dy = t.clientY - st.startY
      const dx = t.clientX - st.startX
      const now = performance.now()
      const dt = Math.max(now - st.lastT, 1)
      st.vy = ((t.clientY - st.lastY) / dt) * 1000
      st.lastY = t.clientY
      st.lastT = now

      const scrollTop = sc.scrollTop
      if (!st.engaged) {
        if (Math.abs(dy) < TAP_SLOP && Math.abs(dx) < TAP_SLOP) return
        if (!shouldDrag(scrollTop, dy)) return
        st.engaged = true
      }

      if (st.engaged) {
        if (e.cancelable) e.preventDefault()
        moveSheet(st.startTy + (t.clientY - st.startY))
      }
    }

    const onEnd = () => {
      const st = touchDrag.current
      if (!st.on) return
      st.on = false
      if (st.engaged) snapEnd(st.vy)
      st.engaged = false
    }

    sheet.addEventListener("touchstart", onStart, { passive: true })
    sheet.addEventListener("touchmove", onMove, { passive: false })
    sheet.addEventListener("touchend", onEnd)
    sheet.addEventListener("touchcancel", onEnd)
    return () => {
      cancelAnimationFrame(raf)
      sheet.removeEventListener("touchstart", onStart)
      sheet.removeEventListener("touchmove", onMove)
      sheet.removeEventListener("touchend", onEnd)
      sheet.removeEventListener("touchcancel", onEnd)
    }
  }, [scrollRef, reduce])

  const onPointerDown = (e: PointerEvent) => {
    if (reduce || !snap || e.button !== 0 || e.pointerType === "touch") return
    const sc = scrollRef.current
    const inScroll = sc?.contains(e.target as Node)
    const force = isSheetHandle(e)
    const ex = expandedRef.current
    if (inScroll && ex && !force) return
    if (inScroll && ex && (sc?.scrollTop ?? 0) > 0 && !force) return
    ptrDrag.current = {
      id: e.pointerId,
      startY: e.clientY,
      startTy: sheetTy.current,
      moved: force,
      lastY: e.clientY,
      lastT: performance.now(),
      vy: 0,
    }
    if (force) sheetRef.current?.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: PointerEvent) => {
    const s = ptrDrag.current
    if (!snap || s.id !== e.pointerId) return
    const dy = e.clientY - s.startY
    const now = performance.now()
    const dt = Math.max(now - s.lastT, 1)
    s.vy = ((e.clientY - s.lastY) / dt) * 1000
    s.lastY = e.clientY
    s.lastT = now
    if (!s.moved) {
      if (Math.abs(dy) < TAP_SLOP) return
      s.moved = true
      try { sheetRef.current?.setPointerCapture(e.pointerId) } catch { /* */ }
    }
    e.preventDefault()
    applyTy(s.startTy + dy)
  }

  const endPtr = (e: PointerEvent) => {
    const s = ptrDrag.current
    if (s.id !== e.pointerId) return
    if (s.moved) snapEnd(s.vy)
    try { sheetRef.current?.releasePointerCapture(e.pointerId) } catch { /* */ }
    ptrDrag.current = { ...s, id: -1, moved: false }
  }

  const inner = <>
    <div data-ios-scroll-sentinel aria-hidden />
    <div className={`flex flex-col ${flush ? "" : "px-4"}`}>{children}</div>
  </>

  return (
    <div
      ref={sheetRef}
      data-ios-sheet
      className="ak-sheet akno-light ios-drag-sheet fixed inset-x-0 bottom-0 z-20 flex min-h-0 flex-col bg-[#fff] shadow-[0_-8px_32px_rgba(0,0,0,.35)]"
      style={{ top: snap ? snap.top + snap.expandY : undefined, bottom: 0, touchAction: "pan-y" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPtr}
      onPointerCancel={endPtr}
    >
      <div aria-hidden data-sheet-grab className="ak-grab shrink-0" />
      {chips && <div data-ios-chips className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto px-5 pb-2">{chips}</div>}
      <IosScroll
        ref={scrollRef}
        page
        className="ios-drag-sheet-scroll min-h-0 flex-1"
        style={{
          overflowY: "hidden",
          paddingBottom: "var(--page-bottom)",
          scrollPaddingBottom: "var(--page-bottom)",
          overscrollBehaviorY: "contain",
          touchAction: "pan-y",
        }}
      >
        {stagger
          ? <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: .03 } } }}>{inner}</motion.div>
          : inner}
      </IosScroll>
    </div>
  )
}