/* Clavier iOS (Safari PWA + Capacitor) : détection légère, focus scrollIntoView, remise à zéro au blur / fermeture. */
import { Capacitor } from "@capacitor/core"

export const FIELD =
  "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=file]),textarea,select,[contenteditable=true],[contenteditable='']"

let installed = false

export function scrollFieldIntoView(el: HTMLElement) {
  if (!el.matches(FIELD)) return
  const inSheet = el.closest("[data-sheet-root]")
  if (!inSheet) return
  el.scrollIntoView({ block: "nearest", inline: "nearest" })
}

function resetPageScroll() {
  try {
    window.scrollTo(0, 0)
    document.documentElement.scrollTop = 0
    document.body.scrollTop = 0
  } catch {
    /* ignore */
  }
}

export function initKeyboard() {
  if (installed || typeof window === "undefined" || typeof document === "undefined") return
  installed = true
  const root = document.documentElement

  const syncKbOpen = (open: boolean) => {
    root.classList.toggle("kb-open", open)
    if (!open) resetPageScroll()
  }

  const onDidShow = () => {
    const a = document.activeElement as HTMLElement | null
    if (a?.matches?.(FIELD)) scrollFieldIntoView(a)
  }
  const onHide = () => {
    syncKbOpen(false)
  }

  const bindCap = () => {
    void import("@capacitor/keyboard")
      .then(({ Keyboard }) => {
        void Keyboard.setAccessoryBarVisible({ isVisible: false })
        void Keyboard.addListener("keyboardWillShow", () => syncKbOpen(true))
        void Keyboard.addListener("keyboardWillHide", () => syncKbOpen(false))
        void Keyboard.addListener("keyboardDidShow", onDidShow)
        void Keyboard.addListener("keyboardDidHide", onHide)
      })
      .catch(() => {
        /* plugin absent */
      })
  }

  if (Capacitor.isNativePlatform()) bindCap()
  else {
    const vv = window.visualViewport
    if (vv) {
      const margin = 72
      const fromViewport = () => {
        const shrunk = window.innerHeight - vv.height > margin || vv.offsetTop > 0
        const typing = document.activeElement instanceof HTMLElement && document.activeElement.matches(FIELD)
        syncKbOpen(shrunk || typing)
      }
      vv.addEventListener("resize", fromViewport)
      vv.addEventListener("scroll", fromViewport)
      addEventListener("resize", fromViewport)
    }
    addEventListener("keyboardWillShow", () => syncKbOpen(true))
    addEventListener("keyboardWillHide", () => syncKbOpen(false))
    addEventListener("keyboardDidShow", onDidShow)
    addEventListener("keyboardDidHide", onHide)
    addEventListener("focusout", e => {
      const rt = e.relatedTarget as Node | null
      if (rt instanceof HTMLElement && rt.matches?.(FIELD)) return
      requestAnimationFrame(() => {
        const a = document.activeElement
        if (!(a instanceof HTMLElement && a.matches(FIELD))) syncKbOpen(false)
      })
    })
  }

  document.addEventListener("focusin", e => {
    const el = e.target as HTMLElement | null
    if (!el?.matches?.(FIELD)) return
    if (!Capacitor.isNativePlatform()) root.classList.add("kb-open")
    requestAnimationFrame(() => scrollFieldIntoView(el))
  })
}

/** À appeler à la fermeture d'une feuille modale (filet de sécurité). */
export function resetKeyboardLayout() {
  document.documentElement.classList.remove("kb-open")
  resetPageScroll()
}