/* Fiche / liste poussée style iOS Contacts : −30 % + voile 10 %, arrive de la droite (0,45 s), barre d'onglets masquée. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { animate, motion, useMotionValue, useMotionValueEvent, usePresence, useReducedMotion } from "motion/react"
import { hapticTap } from "../../lib/haptics"
import { FADE, PUSH_LAYER } from "../../lib/motion"

export const PushCloseCtx = createContext<(() => void) | null>(null)
/** Fermeture animée d'une fiche poussée (retour, capsule Retour…). */
export function usePushClose(fallback?: () => void) {
  const ctx = useContext(PushCloseCtx)
  return ctx || fallback || (() => {})
}

const BASE_SHIFT = 30 // %
const DIM = 0.1
const EDGE_W = 24
const pageUnder = () => document.querySelector<HTMLElement>("[data-slot][data-page]")
const clearBase = (el: HTMLElement | null) => { if (!el) return; el.style.transform = ""; el.style.willChange = "auto" }

const pushHost = () => (document.querySelector("[data-mobile-nav]")?.parentElement as HTMLElement | null) || document.body

function usePushNav(on: boolean, keep?: boolean) {
  useEffect(() => {
    const el = document.documentElement
    if (!on || keep) return
    el.classList.add("nav-push")
    void hapticTap()
    return () => { el.classList.remove("nav-push") }
  }, [on, keep])
}

/** Écran poussé depuis une liste (clients, réception, équipe…). */
export function IosPush({ children, onClose, label, bg, keepNav }: { children: ReactNode; onClose: () => void; label: string; bg?: string; keepNav?: boolean }) {
  const reduce = useReducedMotion()
  const [isPresent, safeToRemove] = usePresence()
  usePushNav(isPresent, keepNav)
  const baseRef = useRef<HTMLElement | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const closing = useRef(false)
  const drag = useRef<{ on: boolean; sx: number; pid: number }>({ on: false, sx: 0, pid: -1 })
  const slideX = useMotionValue(0)
  const dim = useMotionValue(0)
  const panelOp = useMotionValue(1)
  const w = typeof window !== "undefined" ? window.innerWidth : 390

  const syncBase = useCallback((x: number) => {
    const el = baseRef.current
    if (!el || reduce) return
    const t = Math.max(0, Math.min(1, 1 - x / w))
    el.style.transform = `translate3d(${-BASE_SHIFT * t}%,0,0)`
  }, [reduce, w])

  useMotionValueEvent(slideX, "change", v => {
    syncBase(v)
    dim.set(DIM * Math.max(0, 1 - v / w))
  })

  const animExit = useCallback(async () => {
    const base = baseRef.current
    if (reduce) {
      await animate(panelOp, 0, FADE)
      await animate(dim, 0, FADE)
      return
    }
    await Promise.all([
      animate(slideX, w, PUSH_LAYER),
      animate(dim, 0, PUSH_LAYER),
      base ? animate(base, { x: "0%" }, PUSH_LAYER) : Promise.resolve(),
    ])
  }, [reduce, slideX, dim, panelOp, w])

  const animEnter = useCallback(async () => {
    const base = baseRef.current
    if (reduce) {
      dim.set(0)
      panelOp.set(0)
      await Promise.all([animate(panelOp, 1, FADE), animate(dim, DIM, FADE)])
      return
    }
    if (base) base.style.willChange = "transform"
    slideX.set(w)
    dim.set(0)
    syncBase(w)
    await Promise.all([
      animate(slideX, 0, PUSH_LAYER),
      animate(dim, DIM, PUSH_LAYER),
      base ? animate(base, { x: [`0%`, `-${BASE_SHIFT}%`] }, PUSH_LAYER) : Promise.resolve(),
    ])
  }, [reduce, slideX, dim, panelOp, syncBase, w])

  const dismiss = useCallback(() => {
    if (closing.current) return
    closing.current = true
    void hapticTap()
    void animExit().then(() => {
      clearBase(baseRef.current)
      onClose()
    })
  }, [animExit, onClose])

  useLayoutEffect(() => {
    if (!isPresent) return
    baseRef.current = pageUnder()
    void animEnter()
    return () => { /* base cleared on exit */ }
  }, [isPresent]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isPresent) return
    if (closing.current) { clearBase(baseRef.current); safeToRemove(); return }
    closing.current = true
    void animExit().then(() => { clearBase(baseRef.current); safeToRemove() })
  }, [isPresent]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => clearBase(baseRef.current), [])

  const endDrag = useCallback(() => {
    const d = drag.current
    if (!d.on) return
    d.on = false
    try { panelRef.current?.releasePointerCapture(d.pid) } catch { /* */ }
    const x = slideX.get()
    if (x > w / 2) dismiss()
    else void Promise.all([animate(slideX, 0, PUSH_LAYER), animate(dim, DIM, PUSH_LAYER)])
  }, [dismiss, slideX, dim, w])

  const onEdgeDown = (e: React.PointerEvent) => {
    if (reduce || closing.current) return
    drag.current = { on: true, sx: e.clientX, pid: e.pointerId }
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* */ }
  }
  const onEdgeMove = (e: React.PointerEvent) => {
    if (!drag.current.on) return
    slideX.set(Math.max(0, Math.min(w, e.clientX - drag.current.sx)))
  }

  return createPortal(<PushCloseCtx.Provider value={dismiss}>
    <div className="pointer-events-none fixed inset-0 z-[26]" aria-hidden={!isPresent}>
      <motion.div aria-hidden className="pointer-events-none absolute inset-0 z-0 bg-black will-change-[opacity]"
        style={{ opacity: reduce ? 0 : dim }} />
      <motion.div ref={panelRef} role="dialog" aria-modal="true" aria-label={label} data-push-layer
        className="pointer-events-auto absolute inset-0 z-[1] flex flex-col overflow-hidden will-change-transform"
        style={{ background: bg || "#fff", x: reduce ? undefined : slideX, opacity: reduce ? panelOp : 1 }}
        onKeyDown={e => { if (e.key === "Escape") dismiss() }}>
        <div role="presentation" className="absolute left-0 top-0 z-[60] h-full touch-none" style={{ width: EDGE_W }}
          onPointerDown={onEdgeDown} onPointerMove={onEdgeMove} onPointerUp={endDrag} onPointerCancel={endDrag} />
        {children}
      </motion.div>
    </div>
  </PushCloseCtx.Provider>, pushHost())
}

/** @deprecated Nom historique — préférer IosPush */
export const PushLayer = IosPush