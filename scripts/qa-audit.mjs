/* Outils d'audit visuel / console pour test-qa.mjs (iPhone 390×844). */

export const SAT = 47
export const SAB = 34
export const W = 390
export const H = 844

export function attachConsole(page, log) {
  const errors = []
  const onConsole = msg => {
    if (msg.type() === "error") errors.push(msg.text().slice(0, 500))
  }
  const onPageError = err => errors.push(String(err).slice(0, 500))
  page.on("console", onConsole)
  page.on("pageerror", onPageError)
  return {
    drain: () => {
      const out = [...new Set(errors)]
      errors.length = 0
      return out
    },
    dispose: () => {
      page.off("console", onConsole)
      page.off("pageerror", onPageError)
    },
  }
}

export async function injectSafeArea(ctx) {
  await ctx.addInitScript(([t, b]) => {
    try { Object.defineProperty(navigator, "standalone", { get: () => true }) } catch { /* */ }
    const st = () => {
      const s = document.createElement("style")
      s.textContent = `:root{--sat:${t}px!important;--sab:${b}px!important}`
      document.head.appendChild(s)
    }
    if (document.head) st()
    else addEventListener("DOMContentLoaded", st)
  }, [SAT, SAB])
}

/** Éléments interactifs ou texte coupés hors viewport / sous la barre. */
export async function auditLayout(page) {
  return page.evaluate(SAB => {
    const vh = innerHeight, vw = innerWidth
    const vis = el => {
      const r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) return false
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        if (e.getAttribute("aria-hidden") === "true") return false
        const cs = getComputedStyle(e)
        if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity < 0.05) return false
      }
      return true
    }
    const bar = document.querySelector("[data-bar-pill]")
    const barR = bar?.getBoundingClientRect()
    const barTop = barR ? barR.top : vh - SAB - 56 - 8
    const limit = Math.min(barTop - 4, vh - SAB)
    const issues = []
    for (const el of document.querySelectorAll("button, a[href], [role=button], input, textarea, h1, h2, [data-list-item]")) {
      if (!vis(el) || el.closest("[data-bar-pill]")) continue
      const r = el.getBoundingClientRect()
      if (r.right > vw + 3 && r.left < vw - 20) {
        if (el.closest(".ios-list-row")) continue
        issues.push({ kind: "overflow-x", text: (el.innerText || el.getAttribute("aria-label") || "").slice(0, 40), right: Math.round(r.right) })
      }
      const scrollRoot = el.closest("[data-ios-scroll], .ios-drag-sheet-scroll, [data-page-scroll], .ios-scroll, .overflow-y-auto")
      let under = r.bottom > limit + 2 && r.top < barTop
      if (under && scrollRoot) {
        const sc = scrollRoot
        const canScroll = sc.scrollHeight > sc.clientHeight + 6
        if (canScroll && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 4 && r.top > sc.getBoundingClientRect().top + 24) under = false
      }
      if (under && el.closest("[data-ios-sheet], [data-page-scroll], [data-ios-scroll], [data-push-layer], [data-sheet-scroll]") && !el.closest(".maplibregl-map, .leaflet-container, [data-map]")) {
        issues.push({ kind: "under-tab", text: (el.innerText || el.getAttribute("aria-label") || "").slice(0, 40), bottom: Math.round(r.bottom), limit: Math.round(limit) })
      }
    }
  const dialogs = [...document.querySelectorAll("[role=dialog][aria-modal=true], [data-push-layer]")].filter(vis)
    for (const d of dialogs) {
      const close = d.querySelector("button[aria-label*=Retour], button[aria-label*=Fermer], button[aria-label*=Terminé], button[aria-label*=Annuler]")
        || [...d.querySelectorAll("button")].find(b => /^(Annuler|Fermer|Terminé|Retour)$/i.test((b.textContent || "").trim()))
      if (!close) issues.push({ kind: "no-exit", label: d.getAttribute("aria-label") || d.getAttribute("aria-labelledby") || "dialog" })
    }
    const push = document.querySelector("[data-push-layer]")
    if (push && vis(push)) {
      const header = push.querySelector("[data-ios-scroll-header]")
      const scroll = push.querySelector("[data-ios-scroll]")
      const map = scroll?.querySelector(".leaflet-container, .maplibregl-map")?.parentElement
      if (header && map) {
        const gap = map.getBoundingClientRect().top - header.getBoundingClientRect().bottom
        if (gap > 3) issues.push({ kind: "nav-map-gap", gap: Math.round(gap) })
      }
      const headers = push.querySelectorAll("[data-ios-scroll-header]").length
      if (headers > 1) issues.push({ kind: "dual-nav", count: headers })
    }
    const sheet = document.querySelector("[data-ios-sheet]")
    if (sheet && vis(sheet)) {
      const sc = sheet.querySelector(".ios-drag-sheet-scroll, [data-ios-scroll]")
      if (sc) {
        const sr = sheet.getBoundingClientRect(), cr = sc.getBoundingClientRect()
        const dead = sr.height - cr.height
        if (dead > 120 && sc.scrollHeight > sc.clientHeight + 40) issues.push({ kind: "sheet-dead-zone", dead: Math.round(dead), scrollH: sc.scrollHeight, clientH: sc.clientHeight })
      }
    }
    return issues.slice(0, 25)
  }, SAB)
}

export function issuesToBugs(issues, screen, step) {
  const majorKinds = new Set(["under-tab", "no-exit", "sheet-dead-zone", "dual-nav", "nav-map-gap", "pageerror"])
  return issues.map((iss, i) => ({
    id: `${screen}-${step}-${i}`,
    severity: majorKinds.has(iss.kind) || iss.kind === "overflow-x" ? "major" : "minor",
    screen,
    step,
    kind: iss.kind,
    detail: iss,
  }))
}

export async function tab(page, name) {
  const btn = page.locator(`[data-tab="${name}"]`)
  await btn.click({ timeout: 15000 })
  await page.waitForTimeout(500)
}

export async function waitApp(page) {
  await page.waitForSelector("[data-bar-pill], [data-page-scroll], [data-push-layer]", { timeout: 45000 })
  await page.waitForTimeout(400)
}

const activeGrab = page => page.locator('[data-page]:not([aria-hidden="true"]) [data-sheet-grab], [data-slot]:not([aria-hidden="true"]) [data-sheet-grab]').first()

const cdpOf = async page => {
  if (!page.__akCdp) {
    page.__akCdp = await page.context().newCDPSession(page)
    try { await page.__akCdp.send("Input.enable") } catch { /* */ }
  }
  return page.__akCdp
}

/** Glissement tactile via CDP Input.dispatchTouchEvent (une session par page). */
export async function dispatchTouch(page, type, x, y) {
  const cdp = await cdpOf(page)
  const id = 1
  const touchPoints = type === "touchEnd" || type === "touchCancel"
    ? []
    : [{ x: Math.round(x), y: Math.round(y), id, radiusX: 2, radiusY: 2, force: 1, rotationAngle: 0 }]
  await cdp.send("Input.dispatchTouchEvent", { type, touchPoints, modifiers: 0 })
}

export async function touchDragLine(page, x, y0, y1, steps = 18) {
  await dispatchTouch(page, "touchStart", x, y0)
  for (let i = 1; i <= steps; i++) {
    const y = y0 + ((y1 - y0) * i) / steps
    await dispatchTouch(page, "touchMove", x, y)
    await page.waitForTimeout(12)
  }
  await dispatchTouch(page, "touchEnd", x, y1)
}

export async function sheetTopPx(page) {
  return page.evaluate(() => {
    const root = document.querySelector('[data-page]:not([aria-hidden="true"])') || document.body
    const sheet = root.querySelector("[data-ios-sheet]")
    return sheet ? Math.round(sheet.getBoundingClientRect().top) : null
  })
}

export async function dragSheetUp(page) {
  const grab = activeGrab(page)
  if (!(await grab.count())) return
  const box = await grab.boundingBox()
  if (!box) return
  const x = box.x + box.width / 2
  const y0 = box.y + box.height / 2
  const top0 = await sheetTopPx(page)
  const y1 = Math.max(48, y0 - Math.min(420, (top0 ?? 400) + 20))
  await touchDragLine(page, x, y0, y1, 22)
  await page.waitForTimeout(650)
}

export async function dragSheetDown(page) {
  const sheet = page.locator('[data-page]:not([aria-hidden="true"]) [data-ios-sheet], [data-slot]:not([aria-hidden="true"]) [data-ios-sheet]').first()
  if (!(await sheet.count())) return
  await page.evaluate(() => { document.querySelector(".ios-drag-sheet-scroll")?.scrollTo(0, 0) })
  const top0 = await sheetTopPx(page)
  const box = await sheet.boundingBox()
  if (!box) return
  const x = box.x + box.width * 0.5
  const y0 = box.y + 72
  const vh = page.viewportSize()?.height ?? 844
  const y1 = Math.min(vh - 24, y0 + Math.max(340, vh * 0.42))
  for (let n = 0; n < 3; n++) {
    await touchDragLine(page, x, y0 + n * 8, y1, n === 0 ? 16 : 22)
    await page.waitForTimeout(400)
    const top = await sheetTopPx(page)
    if (top != null && top0 != null && top > top0 + 48) break
  }
  await page.waitForTimeout(500)
}

/** Dernier contenu au-dessus de la barre d'onglets / home indicator. */
export async function auditBottomClear(page, sab = 34) {
  return page.evaluate(sab => {
    const vh = innerHeight
    const bar = document.querySelector("[data-bar-pill]")
    const barTop = bar ? bar.getBoundingClientRect().top : vh
    const limit = Math.min(barTop - 4, vh - sab - 4)
    const root = document.querySelector("[data-push-layer]") || document.querySelector('[data-page]:not([aria-hidden="true"])') || document.querySelector("[data-ios-sheet]")
    if (!root) return { ok: true, empty: true }
    const sc = root.querySelector("[data-ios-scroll], .ios-drag-sheet-scroll, [data-page-scroll]") || root
    sc.scrollTop = sc.scrollHeight
    const hidden = el => {
      for (let e = el; e; e = e.parentElement) {
        if (e.getAttribute?.("aria-hidden") === "true" || e.hasAttribute?.("inert")) return true
        if (e !== el && getComputedStyle(e).visibility === "hidden") return true
      }
      return false
    }
    const leaves = [...sc.querySelectorAll("button, a, .ios-list-row, [data-list-item], p, h1, h2, li, textarea, input")]
    let worst = null
    for (const el of leaves) {
      if (el.closest("[data-bar-pill]") || hidden(el)) continue
      const r = el.getBoundingClientRect()
      if (r.height < 4 || r.width < 4) continue
      if (r.bottom > limit && r.top < barTop) {
        const gap = r.bottom - limit
        if (!worst || gap > worst.gap) worst = { gap, text: (el.innerText || el.getAttribute("aria-label") || el.tagName).slice(0, 40) }
      }
    }
    const gap = worst?.gap ?? 0
    return { ok: gap <= 2, gap: Math.round(gap), text: worst?.text ?? "", limit: Math.round(limit) }
  }, sab)
}

/** Bande noire inattendue entre barre blanche et contenu (fiche chantier). */
export async function auditNoBlackBand(page) {
  return page.evaluate(() => {
    const push = document.querySelector("[data-push-layer]")
    if (!push) return { ok: true }
    const header = push.querySelector("[data-ios-scroll-header]")
    const scroll = push.querySelector("[data-ios-scroll]")
    if (!header || !scroll) return { ok: true }
    const hr = header.getBoundingClientRect()
    const first = scroll.querySelector(".leaflet-container, .maplibregl-map, img, [class*='rounded-t']")?.parentElement || scroll.children[0]
    if (!first) return { ok: true }
    const fr = first.getBoundingClientRect()
    const gap = fr.top - hr.bottom
    const bg = getComputedStyle(push).backgroundColor
    const black = /rgb\(0,\s*0,\s*0\)|#000/.test(bg)
    return { ok: gap <= 3 && !black, gap: Math.round(gap), bg }
  })
}

export async function auditBackAvailable(page) {
  return page.evaluate(() => {
    const layers = [...document.querySelectorAll("[data-push-layer], [role=dialog][aria-modal=true]")]
    for (const d of layers) {
      const r = d.getBoundingClientRect()
      if (r.height < 40) continue
      const exit = d.querySelector("button[aria-label*=Retour], button[aria-label*=Fermer], button[aria-label*=Terminé]")
      if (!exit) return { ok: false, label: d.getAttribute("aria-label") || "layer" }
    }
    return { ok: true }
  })
}

export async function closeTopDialog(page) {
  const dlg = page.locator("[role=dialog][aria-modal=true], [data-push-layer]").last()
  if (!(await dlg.count())) return false
  const back = dlg.getByRole("button", { name: /Retour|Fermer|Terminé/i }).first()
  if (await back.count()) { await back.click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(400); return true }
  await page.keyboard.press("Escape")
  await page.waitForTimeout(300)
  return true
}