/* Clavier iOS / tactile : --kb-height sur <html>, plugin Capacitor Keyboard + repli visualViewport. */
import { useEffect, useSyncExternalStore } from "react"
import { Capacitor } from "@capacitor/core"

export const FIELD =
  "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=file]),textarea,select,[contenteditable=true],[contenteditable='']"
const DT = "input[type=date],input[type=time],input[type=datetime-local],input[type=month],input[type=week]"
const KB_EASE_MS = 280

let kbH = 0
let installed = false
const subs = new Set<() => void>()
const notify = () => subs.forEach(f => f())

export function getKeyboardHeight() {
  return kbH
}

export function scrollFieldIntoView(el: HTMLElement) {
  const root = document.documentElement
  const vv = window.visualViewport
  if (!vv) return
  const coarse = window.matchMedia("(pointer: coarse)")
  if (!coarse.matches || !el.matches(FIELD) || el.matches(DT)) return
  const layoutH = parseFloat(root.style.getPropertyValue("--app-h")) || window.innerHeight
  const kb = parseFloat(root.style.getPropertyValue("--kb-height") || "0") || 0
  const vis = Math.min(vv.height + vv.offsetTop, layoutH - kb)
  const scrollerOf = (node: HTMLElement) => {
    for (let n = node.parentElement; n && n !== document.body && n !== root; n = n.parentElement) {
      const o = getComputedStyle(n).overflowY
      if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight + 1) return n
    }
    return null
  }
  const sc = scrollerOf(el)
  const r = el.getBoundingClientRect()
  if (!sc) {
    if (r.top < 64 || r.bottom > vis - 24) el.scrollIntoView({ block: "center", behavior: "smooth" })
    return
  }
  const ft = el.closest("[data-sheet-root]")?.querySelector<HTMLElement>("[data-sheet-footer]")
  const ftTop =
    ft && getComputedStyle(ft).opacity !== "0" && !ft.contains(el) ? ft.getBoundingClientRect().top : Infinity
  const box = sc.getBoundingClientRect()
  const top = box.top + 12
  const bottom = Math.min(box.bottom, vis, ftTop) - 16
  const mid = top + (bottom - top) / 2
  const fieldMid = r.top + r.height / 2
  const d = fieldMid - mid
  if (Math.abs(d) > 2) sc.scrollBy({ top: d, behavior: "smooth" })
}

export function initKeyboard() {
  if (installed || typeof window === "undefined" || typeof document === "undefined") return
  installed = true
  const root = document.documentElement
  const vv = window.visualViewport
  if (!vv) return

  const typing = () => {
    const a = document.activeElement as HTMLElement | null
    return !!a && a !== document.body && a.matches(FIELD)
  }
  const coarse = window.matchMedia("(pointer: coarse)")
  let raf = 0
  let layoutH = 0
  let nativeKb = 0
  let lastKb = 0
  let lostAt = 0
  let easeT = 0
  let graceT = 0
  let revealT = 0

  const setKb = (px: number) => {
    const prev = kbH
    kbH = px
    root.style.setProperty("--kb-height", `${px}px`)
    root.style.setProperty("--kb", `${px}px`)
    if (prev !== px) notify()
  }

  const revealSoon = () => {
    clearTimeout(revealT)
    const el = document.activeElement as HTMLElement | null
    requestAnimationFrame(() => {
      if (el && el.matches(FIELD)) scrollFieldIntoView(el)
    })
    revealT = window.setTimeout(() => {
      const a = document.activeElement as HTMLElement | null
      if (a && a.matches(FIELD)) scrollFieldIntoView(a)
    }, 330)
  }

  const sync = () => {
    raf = 0
    const typingNow = typing()
    const vvH = Math.round(vv.height)
    const vvTop = Math.round(vv.offsetTop)
    const inner = Math.round(window.innerHeight)
    if (!typingNow || !layoutH) layoutH = Math.max(inner, vvH + vvTop, layoutH)
    let open = Math.max(layoutH - vvH, nativeKb) > 80
    if (typingNow) lostAt = 0
    else if (open) {
      const now = performance.now()
      if (!lostAt) lostAt = now
      if (now - lostAt < 80 && root.classList.contains("kb-open")) {
        clearTimeout(graceT)
        graceT = window.setTimeout(onVV, 90)
        return
      }
      open = false
    }
    const kb = open ? Math.max(0, layoutH - vvH - vvTop, nativeKb) : 0
    if (open) lastKb = Math.max(layoutH - vvH, nativeKb)
    const prev = kbH
    if (kb !== prev) {
      if (Math.abs(kb - prev) > 60) {
        root.classList.add("kb-ease")
        clearTimeout(easeT)
        easeT = window.setTimeout(() => root.classList.remove("kb-ease"), KB_EASE_MS + 80)
      }
      setKb(kb)
      if (typingNow) revealSoon()
    }
    root.classList.toggle("kb-open", open)
    root.style.setProperty("--vvh", `${vvH}px`)
    root.style.setProperty("--app-h", `${layoutH}px`)
    if (open && typingNow && vvTop > 0 && root.classList.contains("sheet-open")) {
      try {
        window.scrollTo(0, 0)
      } catch {
        /* ignore */
      }
    }
  }
  const onVV = () => {
    if (!raf) raf = requestAnimationFrame(sync)
  }
  vv.addEventListener("resize", onVV)
  vv.addEventListener("scroll", onVV)
  sync()
  const later = () => {
    onVV()
    setTimeout(onVV, 120)
    setTimeout(onVV, 400)
  }
  document.addEventListener("focusin", later)
  document.addEventListener("focusout", later)
  addEventListener("resize", onVV)
  addEventListener("orientationchange", later)
  addEventListener("pageshow", later)
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) later()
  })

  document.addEventListener("focusin", e => {
    const el = e.target as HTMLElement | null
    if (coarse.matches && el?.matches?.(FIELD)) revealSoon()
  })

  const quietFocus = (f: HTMLElement | null, e: Event) => {
    if (!f || !coarse.matches || document.activeElement === f || !f.matches(FIELD) || f.matches("select," + DT) || f.isContentEditable)
      return
    if ((f as HTMLInputElement).disabled || (f as HTMLInputElement).readOnly || !f.closest("[data-sheet-root]")) return
    const kbTop = (layoutH || window.innerHeight) - (lastKb || Math.round((layoutH || window.innerHeight) * 0.45))
    if (f.getBoundingClientRect().bottom <= kbTop - 24) return
    e.preventDefault()
    f.focus({ preventScroll: true })
  }
  document.addEventListener("mousedown", e => {
    if (e.button === 0) quietFocus(((e.target as HTMLElement | null)?.closest?.(FIELD) as HTMLElement | null) || null, e)
  }, true)
  document.addEventListener(
    "click",
    e => {
      const t = e.target as HTMLElement | null
      if (!t?.closest || t.closest(FIELD + ",button,a,[role=button],[role=switch]")) return
      const lab = t.closest("label") as HTMLLabelElement | null
      if (lab) quietFocus((lab.control || lab.querySelector(FIELD)) as HTMLElement | null, e)
    },
    true,
  )

  document.addEventListener(
    "pointerdown",
    e => {
      if (!typing()) return
      const t = e.target as HTMLElement | null
      if (!t || t.closest(FIELD) || t.closest("label")) return
      const a = document.activeElement as HTMLElement | null
      if (a && a.matches(FIELD)) a.blur()
    },
    true,
  )

  document.addEventListener("pointerdown", e => {
    const el = e.target as HTMLElement | null
    if (!el || !el.closest || !el.closest(DT)) return
    const a = document.activeElement as HTMLElement | null
    if (a && a !== el && !a.matches(DT) && a.matches(FIELD)) a.blur()
  }, true)

  const onNativeShow = (h: number) => {
    nativeKb = Math.max(0, Math.round(h))
    onVV()
  }
  const onNativeHide = () => {
    nativeKb = 0
    onVV()
  }

  addEventListener("keyboardWillShow", e => {
    nativeKb = Math.max(0, Math.round(Number((e as Event & { keyboardHeight?: number }).keyboardHeight) || 0))
    onVV()
  })
  for (const t of ["keyboardWillHide", "keyboardDidHide"]) addEventListener(t, onNativeHide)

  if (Capacitor.isNativePlatform()) {
    void import("@capacitor/keyboard").then(({ Keyboard }) => {
      void Keyboard.addListener("keyboardWillShow", info => onNativeShow(info.keyboardHeight))
      void Keyboard.addListener("keyboardWillHide", () => onNativeHide())
    }).catch(() => {
      /* plugin absent */
    })
  }
}

/** Monte les écouteurs clavier (idempotent). Retourne la hauteur courante en px. */
export function useKeyboard() {
  useEffect(() => {
    initKeyboard()
  }, [])
  return useSyncExternalStore(
    on => {
      subs.add(on)
      return () => subs.delete(on)
    },
    getKeyboardHeight,
    () => 0,
  )
}