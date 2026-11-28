/* update53 · Confort mobile (iOS Safari, PWA, Android).
   1. Zoom bloqué : iOS ignore user-scalable=no depuis iOS 10, on coupe donc le pincement
      (gesture* + touchmove à plusieurs doigts, passive:false) sans toucher au défilement à un doigt.
   2. Clavier : resize natif Capacitor + initKeyboard (scrollIntoView, scrollTo(0,0)). */
import { initPress } from "./press"
import { initKeyboard } from "./useKeyboard"

export function initMobile() {
  initPress()
  if (typeof window === "undefined" || typeof document === "undefined") return
  const block = (e: Event) => { if (e.cancelable) e.preventDefault() }
  // Safari (iOS / iPadOS) : événements de geste propriétaires
  for (const t of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(t, block, { passive: false })
  // Pincement à deux doigts (tous navigateurs tactiles)
  document.addEventListener("touchmove", e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault() }, { passive: false })
  // Zoom résiduel au trackpad / Ctrl+molette sur les PWA de bureau : non concerné (on ne bloque que le tactile)

  const root = document.documentElement
  const stand = () => {
    const on = !!(window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone)
    root.classList.toggle("ak-standalone", on)
  }
  stand()
  try { window.matchMedia("(display-mode: standalone)").addEventListener("change", stand) } catch { /* */ }

  /* update80 · portrait uniquement : API Screen Orientation, plus une classe CSS de repli. */
  const lockPortrait = () => {
    try { void (screen.orientation as any)?.lock?.("portrait")?.catch?.(() => {}) } catch { /* non supporté */ }
    const coarse = window.matchMedia("(pointer: coarse)").matches
    const land = window.matchMedia("(orientation: landscape)").matches
    const short = Math.min(window.innerWidth, window.innerHeight) < 700
    root.classList.toggle("akno-portrait-only", !!(coarse && land && short))
  }
  lockPortrait()
  addEventListener("orientationchange", lockPortrait)
  window.matchMedia("(orientation: landscape)").addEventListener("change", lockPortrait)

  initKeyboard()
}