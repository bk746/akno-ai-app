/* Feuille modale iOS réutilisable : montée du bas, fond rétréci, en-tête / contenu défilant / pied fixe. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react"
import { createPortal } from "react-dom"
import { animate, motion, useIsPresent, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from "motion/react"
import { hapticTap } from "../../lib/haptics"
import { FADE, SHEET_IOS, SNAP } from "../../lib/motion"

const SHELL_MIN = .94
const SHELL_R = 12
const SCRIM = .4
const appShell = () => document.querySelector<HTMLElement>("[data-mobile-nav]")?.parentElement ?? null
const applyShell = (p: number, el = appShell()) => {
  if (!el) return
  el.style.transformOrigin = "top center"
  el.style.willChange = "transform"
  el.style.transform = `scale(${1 - (1 - SHELL_MIN) * p})`
  el.style.borderRadius = `${SHELL_R * p}px`
  if (p > 0) el.style.overflow = "hidden"
  else { el.style.borderRadius = ""; el.style.overflow = "" }
}
const clearShell = () => {
  const el = appShell()
  if (!el) return
  el.style.transform = ""; el.style.borderRadius = ""; el.style.overflow = ""; el.style.willChange = "auto"; el.style.transformOrigin = ""
}

export type SheetSize = "auto" | "large" | "full"
export type IosSheetProps = {
  label?: string; labelledBy?: string; onClose: () => void; children: ReactNode
  header?: ReactNode
  footer?: ReactNode
  bodyClassName?: string
  desk?: boolean; z?: number
  size?: SheetSize
  className?: string
  deskClass?: string
  style?: CSSProperties
  handle?: boolean
  escape?: boolean
  dismissible?: boolean
  deskAlign?: "center" | "top"
  role?: "dialog" | "alertdialog"
  backdrop?: string
  onEntered?: () => void
  scrollRef?: RefObject<HTMLDivElement | null>
}

const stack: number[] = []
const stackSubs = new Set<() => void>()
let dismissUntil = 0
const armDismissLock = () => { dismissUntil = Date.now() + 480 }
const dismissLocked = () => Date.now() < dismissUntil
const stackChanged = () => { stackSubs.forEach(f => f()); document.documentElement.classList.toggle("sheet-open", stack.length > 0) }
const TEXT_FIELD = "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]),textarea,select,[contenteditable=true]"
const isTextField = (el: Element | null) => !!el && el instanceof HTMLElement && el.matches(TEXT_FIELD)
export const blurTyping = () => { const a = document.activeElement; if (isTextField(a)) (a as HTMLElement).blur() }
let lockN = 0, saved: string[] = [], lockY = 0, pinned = false
const lock = () => {
  if (lockN++ !== 0) return
  const b = document.body.style, h = document.documentElement.style
  saved = [b.overflow, h.overflow, b.position, b.top, b.left, b.right, b.width]
  b.overflow = "hidden"; h.overflow = "hidden"
  pinned = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches
  if (pinned) { lockY = window.scrollY || 0; b.position = "fixed"; b.top = `${-lockY}px`; b.left = "0"; b.right = "0"; b.width = "100%" }
}
const unlock = () => {
  if (--lockN !== 0) return
  const b = document.body.style
  b.overflow = saved[0]; document.documentElement.style.overflow = saved[1]
  if (pinned) { b.position = saved[2]; b.top = saved[3]; b.left = saved[4]; b.right = saved[5]; b.width = saved[6]; if (lockY) window.scrollTo(0, lockY) }
}
let seq = 0
const NO_DRAG = "input[type=range],[data-no-sheet-drag],.leaflet-container"
const scrollerOf = (el: HTMLElement | null, stop: HTMLElement) => {
  for (let n = el; n && n !== stop; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY
    if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight + 1) return n
  }
  return null
}

function useScrollAboveFooter(sc: RefLike<HTMLDivElement | null>, ft: RefLike<HTMLDivElement | null>, footer: ReactNode) {
  useEffect(() => {
    const el = sc.current
    if (!el || !footer) return
    let t = 0
    const reveal = () => {
      const a = document.activeElement as HTMLElement | null
      if (!a || !el.contains(a) || a === el) return
      const r = a.getBoundingClientRect(), box = el.getBoundingClientRect()
      const limit = ft.current ? ft.current.getBoundingClientRect().top - 12 : box.bottom - 12
      if (r.bottom > limit) {
        el.scrollBy({ top: r.bottom - limit, behavior: "smooth" })
      } else if (r.top < box.top + 8) {
        el.scrollBy({ top: r.top - box.top - 8, behavior: "smooth" })
      } else {
        try { a.scrollIntoView({ block: "nearest", behavior: "smooth", inline: "nearest" }) } catch { /* */ }
      }
    }
    const onFocus = () => { clearTimeout(t); reveal(); t = window.setTimeout(reveal, 340) }
    const vv = window.visualViewport, onVV = () => { clearTimeout(t); t = window.setTimeout(reveal, 60) }
    el.addEventListener("focusin", onFocus); vv?.addEventListener("resize", onVV)
    return () => { clearTimeout(t); el.removeEventListener("focusin", onFocus); vv?.removeEventListener("resize", onVV) }
  }, [footer, sc, ft])
}

type RefLike<T> = { current: T }

export default function IosSheet({ label, labelledBy, onClose, children, header, footer, bodyClassName = "", desk, z = 50, size = "auto", className = "", deskClass = "max-w-[480px]", style, handle = true, escape = true, dismissible = true, deskAlign = "center", role = "dialog", onEntered, scrollRef }: IosSheetProps) {
  const reduce = useReducedMotion()
  const panel = useRef<HTMLDivElement>(null), sc = useRef<HTMLDivElement>(null), ft = useRef<HTMLDivElement>(null), id = useRef(0)
  const [fh, setFh] = useState(0)
  const y = useMotionValue(0), open = useMotionValue(0)
  const scrimOp = useTransform(open, v => v * SCRIM)
  const close = useRef(onClose); close.current = onClose
  const canDismiss = useRef(dismissible); canDismiss.current = dismissible
  const entered = useRef(false)
  const present = useRef(true); present.current = useIsPresent()
  const isTopRef = useRef(true)
  const framed = !!(header || footer)

  useEffect(() => {
    const f = ft.current; if (!f || !footer) return
    const ro = new ResizeObserver(() => setFh(Math.ceil(f.getBoundingClientRect().height)))
    ro.observe(f); return () => ro.disconnect()
  }, [footer])

  useScrollAboveFooter(sc, ft, footer)

  const [isTop, setTop] = useState(true), [under, setUnder] = useState(false)
  isTopRef.current = isTop
  useLayoutEffect(() => {
    if (!desk) blurTyping()
    const nested = stack.length > 0
    id.current = ++seq; setUnder(nested); stack.push(id.current); lock(); stackChanged()
    const me = id.current, sync = () => setTop(stack[stack.length - 1] === me); stackSubs.add(sync); sync()
    const prev = document.activeElement as HTMLElement | null
    requestAnimationFrame(() => { const p = panel.current; if (p && !p.contains(document.activeElement)) p.focus({ preventScroll: true }) })
    if (!desk && reduce) { open.set(0); void animate(open, 1, FADE) }
    else if (!desk && !nested) { open.set(0); applyShell(0); void animate(open, 1, SHEET_IOS); void hapticTap() }
    else if (!desk) open.set(1)
    return () => {
      stackSubs.delete(sync)
      const i = stack.indexOf(me); if (i >= 0) stack.splice(i, 1); unlock(); stackChanged()
      const p = panel.current, a = document.activeElement
      if (a instanceof HTMLElement && (!a.isConnected || (p && p.contains(a)))) a.blur()
      if (prev && document.contains(prev) && (desk || !isTextField(prev))) prev.focus?.({ preventScroll: true })
      if (!desk) clearShell()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const isPresent = useIsPresent()
  useEffect(() => {
    if (isPresent || desk || reduce) return
    void animate(open, 0, SHEET_IOS).then(clearShell)
  }, [isPresent, desk, reduce, open])

  useMotionValueEvent(open, "change", v => { if (!desk && !reduce) applyShell(v) })
  useEffect(() => {
    if (!escape) return
    const f = (e: KeyboardEvent) => { if (e.key === "Escape" && stack[stack.length - 1] === id.current && canDismiss.current) { e.preventDefault(); close.current() } }
    addEventListener("keydown", f); return () => removeEventListener("keydown", f)
  }, [escape])

  useEffect(() => {
    const p = panel.current
    if (!p || desk) return
    let y0 = 0, x0 = 0, t0 = 0, lastY = 0, lastT = 0, vy = 0, state: "idle" | "wait" | "drag" | "off" = "idle", scEl: HTMLElement | null = null
    const h = () => p.getBoundingClientRect().height || 600
    const begin = (cy: number, cx: number, target: HTMLElement | null) => {
      if (!isTopRef.current || !canDismiss.current || (target && target.closest(NO_DRAG))) { state = "off"; return }
      y0 = lastY = cy; x0 = cx; t0 = lastT = performance.now(); vy = 0; state = "wait"; scEl = scrollerOf(target, p)
    }
    const move = (cy: number, cx: number): boolean => {
      if (state === "off" || state === "idle") return false
      const dy = cy - y0, dx = cx - x0
      if (state === "wait") {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return false
        if (Math.abs(dx) > Math.abs(dy) || dy < 0 || (scEl && scEl.scrollTop > 0)) { state = "off"; return false }
        state = "drag"; y0 = cy
        ;(document.activeElement as HTMLElement | null)?.blur?.()
      }
      const now = performance.now(); if (now > lastT) { vy = (cy - lastY) / (now - lastT); lastY = cy; lastT = now }
      const d = Math.max(0, cy - y0)
      y.set(d); open.set(Math.max(0, 1 - d / h()))
      return true
    }
    const end = () => {
      if (state !== "drag") { state = "idle"; return }
      state = "idle"
      const d = Number(y.get()) || 0, hh = h()
      if (d > hh * .3 || (vy > .55 && d > 24)) { armDismissLock(); close.current(); setTimeout(() => { if (present.current && panel.current) { void animate(y, 0, SHEET_IOS); void animate(open, 1, SHEET_IOS) } }, 480) }
      else { void animate(y, 0, SHEET_IOS); void animate(open, 1, SHEET_IOS) }
      void t0
    }
    const ts = (e: TouchEvent) => { if (e.touches.length === 1) begin(e.touches[0].clientY, e.touches[0].clientX, e.target as HTMLElement); else state = "off" }
    const tm = (e: TouchEvent) => { if (e.touches.length !== 1) return; if (move(e.touches[0].clientY, e.touches[0].clientX) && e.cancelable) e.preventDefault() }
    const te = () => end()
    const pd = (e: PointerEvent) => {
      if (e.pointerType === "touch" || e.button !== 0) return
      const t = e.target as HTMLElement
      if (e.clientY - p.getBoundingClientRect().top > 88 && !t.closest("[data-sheet-grab],[data-sheet-header]")) return
      begin(e.clientY, e.clientX, e.target as HTMLElement); scEl = null
      const pm = (ev: PointerEvent) => { if (move(ev.clientY, ev.clientX)) ev.preventDefault() }
      const pu = () => { removeEventListener("pointermove", pm); removeEventListener("pointerup", pu); removeEventListener("pointercancel", pu); end() }
      addEventListener("pointermove", pm); addEventListener("pointerup", pu); addEventListener("pointercancel", pu)
    }
    p.addEventListener("touchstart", ts, { passive: true }); p.addEventListener("touchmove", tm, { passive: false }); p.addEventListener("touchend", te); p.addEventListener("touchcancel", te)
    p.addEventListener("pointerdown", pd)
    return () => { p.removeEventListener("touchstart", ts); p.removeEventListener("touchmove", tm); p.removeEventListener("touchend", te); p.removeEventListener("touchcancel", te); p.removeEventListener("pointerdown", pd) }
  }, [desk, y, open])

  const H = size === "full" ? "100%" : size === "large" ? "calc(100% - var(--sat, 0px) - 10px)" : undefined
  const mobile: any = { y, height: H, maxHeight: size === "full" ? undefined : "calc(100% - var(--sat, 0px) - 10px)", opacity: reduce ? open : undefined, ...style }
  const anim = desk
    ? { initial: { opacity: 0, scale: .96, y: 8 }, animate: { opacity: 1, scale: 1, y: 0, transition: SNAP }, exit: { opacity: 0, scale: .97, transition: { duration: .16 } } }
    : reduce
      ? { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: .2 } }, exit: { opacity: 0, transition: { duration: .16 } } }
      : { initial: { y: "100%" }, animate: { y: 0, transition: SHEET_IOS }, exit: { y: "100%", transition: SHEET_IOS } }

  const sab = "max(14px, env(safe-area-inset-bottom, var(--sab, 0px)))"
  const padB = footer
    ? (fh ? `calc(${fh}px + env(safe-area-inset-bottom, var(--sab, 0px)))` : desk ? 104 : 132)
    : undefined
  const body = framed ? <>
    {!desk && <div aria-hidden className="mb-2 h-[5px] shrink-0" />}
    {header && <div className="shrink-0">{header}</div>}
    <div ref={n => { sc.current = n; if (scrollRef) scrollRef.current = n }} data-sheet-scroll className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain ${bodyClassName}`}
      style={footer ? { paddingBottom: padB, scrollPaddingBottom: padB } : desk ? undefined : { paddingBottom: `max(28px, ${sab})` }}>
      {children}
    </div>
    {footer && <div ref={ft} data-sheet-footer className={`absolute inset-x-0 bottom-0 z-10 border-t border-white/[.07] bg-inherit ${desk ? "px-6 pb-6 pt-4" : "px-5 pt-3"}`}
      style={{ paddingBottom: desk ? undefined : sab, background: "inherit" }}>{footer}</div>}
  </> : children

  const node = <div data-sheet-root className={`fixed inset-0 flex ${desk ? (deskAlign === "top" ? "items-start justify-center pt-[12vh]" : "items-center justify-center p-6") : "items-end justify-center"}`} style={{ zIndex: z }}>
    <motion.div aria-hidden data-sheet-backdrop className="absolute inset-0"
      style={{ pointerEvents: isTop ? "auto" : "none" }}
      onPointerDown={e => e.stopPropagation()}
      onClick={e => { e.stopPropagation(); if (!isTop || !canDismiss.current || dismissLocked()) return; armDismissLock(); close.current() }}>
      <motion.div className={`absolute inset-0 ${under ? "bg-black/70" : "bg-black"}`} style={{ opacity: desk ? 1 : reduce ? open : scrimOp }} />
    </motion.div>
    <div className={desk ? "relative flex w-full justify-center" : `pointer-events-none absolute inset-x-0 top-0 flex items-end justify-center${isTop ? " kb-follow-pad" : ""}`}
      style={desk ? undefined : { bottom: 0 }}>
      <motion.div ref={panel} role={role} aria-modal="true" aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} tabIndex={-1}
        onScroll={e => { const p = e.currentTarget; if (p === e.target && p.scrollTop) p.scrollTop = 0 }}
        {...anim} style={desk ? style : mobile}
        onPointerDown={e => e.stopPropagation()} onAnimationStart={() => { if (panel.current) panel.current.style.willChange = "transform" }}
        onAnimationComplete={() => {
          if (panel.current) panel.current.style.willChange = "auto"
          if (entered.current || (!reduce && y.get() > 2)) return
          entered.current = true; onEntered?.()
        }}
        className={`pointer-events-auto relative flex w-full flex-col overflow-hidden text-white outline-none ${/\bak-dark\b/.test(className) ? "" : "akno-light ak-modal ak-on-grey "}${desk ? `max-h-[88dvh] rounded-[24px] border border-white/[.08] shadow-[0_40px_80px_-20px_rgba(0,0,0,.95)] ${deskClass}` : `max-w-[640px] ${size === "full" ? "" : "rounded-t-[22px] shadow-[0_-24px_60px_-18px_rgba(0,0,0,.9)]"}`} ${className}`}>
        {!desk && handle && <div aria-hidden data-sheet-grab className="pointer-events-none absolute left-1/2 top-[6px] z-30 h-[5px] w-9 -translate-x-1/2 rounded-full bg-[rgba(60,60,67,.28)]" />}
        {body}
      </motion.div>
    </div>
  </div>
  return createPortal(node, document.body)
}