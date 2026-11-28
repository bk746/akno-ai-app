/** Simule le clavier iOS (visualViewport + --kb) pour captures avec/sans clavier. */
export const KB_H = 320

export async function fakeKb(page, on, px = KB_H) {
  await page.evaluate(({ on, px }) => {
    const vv = window.visualViewport
    if (!window.__aknoVV) {
      window.__aknoVV = { on: false, px: 0 }
      if (vv) {
        const proto = Object.getPrototypeOf(vv)
        const hDesc = Object.getOwnPropertyDescriptor(proto, "height") || Object.getOwnPropertyDescriptor(vv, "height")
        const tDesc = Object.getOwnPropertyDescriptor(proto, "offsetTop") || Object.getOwnPropertyDescriptor(vv, "offsetTop")
        const hGet = hDesc?.get ? hDesc.get.bind(vv) : () => innerHeight
        const tGet = tDesc?.get ? tDesc.get.bind(vv) : () => 0
        try {
          Object.defineProperty(vv, "height", { configurable: true, get() { return window.__aknoVV.on ? Math.max(120, hGet() - window.__aknoVV.px) : hGet() } })
          Object.defineProperty(vv, "offsetTop", { configurable: true, get() { return window.__aknoVV.on ? 0 : tGet() } })
        } catch { /* */ }
      }
    }
    window.__aknoVV.on = !!on
    window.__aknoVV.px = px
    const r = document.documentElement
    r.style.setProperty("--kb", on ? `${px}px` : "0px")
    r.classList.toggle("kb-open", !!on)
    r.style.setProperty("--vvh", `${Math.round(on ? window.innerHeight - px : window.innerHeight)}px`)
    vv?.dispatchEvent(new Event("resize"))
    window.dispatchEvent(new Event("resize"))
  }, { on, px })
}

export async function fieldAboveKb(page) {
  return page.evaluate(() => {
    const vh = innerHeight
    const kb = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--kb") || "0", 10) || 0
    const limit = vh - (kb > 0 ? kb : 0) - 8
    const el = document.activeElement
    if (!el || !/(INPUT|TEXTAREA|SELECT)/.test(el.tagName)) return { ok: true, reason: "no-focus" }
    const r = el.getBoundingClientRect()
    return { ok: r.bottom <= limit + 4 && r.top >= 0, bottom: Math.round(r.bottom), limit: Math.round(limit), tag: el.tagName }
  })
}