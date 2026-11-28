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
  const isStandalone = () => !!(window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone)
  const syncAppH = () => {
    if (!isStandalone()) { root.style.removeProperty("--app-h"); return }
    const land = window.matchMedia("(orientation: landscape)").matches
    const h = land ? window.screen.width : window.screen.height
    root.style.setProperty("--app-h", `${h}px`)
  }
  const stand = () => {
    const on = isStandalone()
    root.classList.toggle("ak-standalone", on)
    syncAppH()
  }
  stand()
  try { window.matchMedia("(display-mode: standalone)").addEventListener("change", stand) } catch { /* */ }
  addEventListener("resize", syncAppH)

  /* update80 · portrait uniquement : API Screen Orientation, plus une classe CSS de repli. */
  const lockPortrait = () => {
    try { void (screen.orientation as any)?.lock?.("portrait")?.catch?.(() => {}) } catch { /* non supporté */ }
    const coarse = window.matchMedia("(pointer: coarse)").matches
    const land = window.matchMedia("(orientation: landscape)").matches
    const short = Math.min(window.innerWidth, window.innerHeight) < 700
    root.classList.toggle("akno-portrait-only", !!(coarse && land && short))
  }
  lockPortrait()
  const onOrient = () => { lockPortrait(); syncAppH() }
  addEventListener("orientationchange", onOrient)
  window.matchMedia("(orientation: landscape)").addEventListener("change", onOrient)

  initKeyboard()
}