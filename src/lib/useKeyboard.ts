/* Clavier natif iOS (Capacitor resize: native) : pas de --kb ; scroll du champ après keyboardDidShow. */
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

export function initKeyboard() {
  if (installed || typeof window === "undefined" || typeof document === "undefined") return
  installed = true
  const root = document.documentElement

  const onDidShow = () => {
    const a = document.activeElement as HTMLElement | null
    if (a?.matches?.(FIELD)) scrollFieldIntoView(a)
  }
  const onHide = () => {
    root.classList.remove("kb-open")
    try {
      window.scrollTo(0, 0)
    } catch {
      /* ignore */
    }
  }

  const bindCap = () => {
    void import("@capacitor/keyboard")
      .then(({ Keyboard }) => {
        void Keyboard.setAccessoryBarVisible({ isVisible: false })
        void Keyboard.addListener("keyboardWillShow", () => root.classList.add("kb-open"))
        void Keyboard.addListener("keyboardWillHide", () => root.classList.remove("kb-open"))
        void Keyboard.addListener("keyboardDidShow", onDidShow)
        void Keyboard.addListener("keyboardDidHide", onHide)
      })
      .catch(() => {
        /* plugin absent */
      })
  }

  if (Capacitor.isNativePlatform()) bindCap()
  else {
    addEventListener("keyboardWillShow", () => root.classList.add("kb-open"))
    addEventListener("keyboardWillHide", () => root.classList.remove("kb-open"))
    addEventListener("keyboardDidShow", onDidShow)
    addEventListener("keyboardDidHide", onHide)
  }

  document.addEventListener("focusin", e => {
    const el = e.target as HTMLElement | null
    if (!el?.matches?.(FIELD) || !el.closest("[data-sheet-root]")) return
    requestAnimationFrame(() => scrollFieldIntoView(el))
  })
}