#!/usr/bin/env node
/* Régression Keryan · Réception feuille + fiche chantier (WebKit 390×844 ou Chromium). */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit } from "playwright"
import { harness, demoCalls, UID } from "./pw-harness.mjs"
import { dragSheetUp, dragSheetDown, sheetTopPx } from "./qa-audit.mjs"

const SHOTS = process.env.SHOTS_DIR || "/opt/cursor/artifacts/ios-rec-ch"
mkdirSync(SHOTS, { recursive: true })
const useWebkit = process.env.PW_BROWSER !== "chromium"
const H = harness({ port: 5197 })
let ok = 0, ko = 0
const check = (n, c, x = "") => { if (c) { ok++; console.log(`✔ ${n}`) } else { ko++; console.log(`✘ ${n}${x ? ` ${x}` : ""}`) } }

const CHANTIERS = [{
  id: "c1000000-0000-4000-8000-000000000001", artisan_id: UID, title: "Mise aux normes électriques", client_nom: "Julie Bernard", client_telephone: "06 12 34 10 00",
  address: "12 rue Garibaldi, Lyon", lat: 45.767, lng: 4.836, start_date: "2026-11-17", end_date: "2026-11-28", status: "in_progress", progress_override: 40, notes: null, devis_id: null, client_id: null,
}]

async function sheetMetrics(page, sab = 34) {
  return page.evaluate(sab => {
    const root = document.querySelector('[data-page]:not([aria-hidden="true"])') || document.body
    const sheet = root.querySelector("[data-ios-sheet]")
    const scroll = root.querySelector(".ios-drag-sheet-scroll")
    if (!sheet || !scroll) return null
    scroll.scrollTop = scroll.scrollHeight
    const sr = sheet.getBoundingClientRect(), sc = scroll.getBoundingClientRect()
    const rows = [...scroll.querySelectorAll(".ios-list-row")].filter(r => r.getBoundingClientRect().height > 4)
    const last = rows[rows.length - 1]
    const lr = last?.getBoundingClientRect()
    const bar = document.querySelector("[data-bar-pill]")
    const barTop = bar ? bar.getBoundingClientRect().top : innerHeight
    const limit = Math.min(barTop - 4, innerHeight - sab - 4)
    const gapToBar = lr ? Math.round(limit - lr.bottom) : null
    const heroH = root.querySelector("[data-ios-drag-sheet] > .relative.z-0")?.getBoundingClientRect().height ?? 0
    return { sheetH: Math.round(sr.height), scrollH: Math.round(sc.height), rows: rows.length, gapToBar, top: Math.round(sr.top), heroH: Math.round(heroH) }
  }, sab)
}

async function main() {
  await H.start()
  let browser
  if (useWebkit) {
    try { browser = await webkit.launch({ headless: true }) } catch {
      console.log("WebKit indisponible — repli Chromium")
      browser = await chromium.launch({ headless: true })
    }
  } else browser = await chromium.launch({ headless: true })
  try {
    const todo = demoCalls().map((c, i) => ({ ...c, statut: "a_rappeler", rappel_souhaite: true, callback: true }))
    const { page } = await H.newPage(browser, { calls: todo, tables: { chantiers: CHANTIERS, employes: [], chantier_employes: [] } })
    await page.goto(`${H.BASE}/reception`)
    await page.waitForSelector("[data-ios-sheet]", { timeout: 30000 })
    await page.waitForTimeout(500)
    const low = await sheetMetrics(page)
    const topLow = await sheetTopPx(page)
    await page.screenshot({ path: join(SHOTS, "rec-sheet-low.png") })
    check("Réception · feuille montée", low && low.rows >= 5, JSON.stringify(low))
    await dragSheetUp(page)
    const high = await sheetMetrics(page)
    const topHigh = await sheetTopPx(page)
    await page.screenshot({ path: join(SHOTS, "rec-sheet-high.png") })
    check("Réception · feuille vraiment dépliée (top)", topLow != null && topHigh != null && topHigh < topLow - 60, `low=${topLow} high=${topHigh}`)
    check("Réception · hero masqué sous la feuille", high && high.top < 120, JSON.stringify(high))
    if (high?.gapToBar != null) check("Réception · dernière ligne au-dessus de la barre (déplié)", high.gapToBar >= 8, `gap=${high.gapToBar}`)
    const fill = high && high.scrollH >= high.sheetH - 80
    check("Réception · zone scroll remplit la feuille dépliée", !!fill, JSON.stringify(high))
    await dragSheetDown(page)
    const low2 = await sheetMetrics(page)
    const topDown = await sheetTopPx(page)
    await page.screenshot({ path: join(SHOTS, "rec-sheet-low-again.png") })
    check("Réception · retour en bas (poignée)", topDown != null && topHigh != null && topDown > topHigh + 40, `down=${topDown} was=${topHigh}`)

    await page.goto(`${H.BASE}/chantiers`)
    await page.waitForSelector("[data-ch]", { timeout: 30000 })
    await page.locator("[data-ch]").first().click()
    await page.waitForSelector("[data-push-layer]", { timeout: 15000 })
    await page.waitForTimeout(600)
    await page.screenshot({ path: join(SHOTS, "ch-fiche-top.png") })
    const band = await page.evaluate(() => {
      const header = document.querySelector("[data-push-layer] [data-ios-scroll-header]")
      const scroll = document.querySelector("[data-push-layer] [data-ios-scroll]")
      if (!header || !scroll) return { bad: true }
      const hr = header.getBoundingClientRect()
      const map = scroll.querySelector(".leaflet-container")?.parentElement || scroll.firstElementChild
      const mr = map?.getBoundingClientRect()
      const gap = mr ? mr.top - hr.bottom : 999
      const dual = document.querySelectorAll("[data-push-layer] [data-ios-scroll-header]").length
      const hasMore = !!document.querySelector("[data-push-layer] button[aria-label='Modifier le chantier']")
      const capsModifier = [...document.querySelectorAll("[data-push-layer] button")].filter(b => b.textContent?.trim() === "Modifier" && b.className.includes("ak-caps")).length
      const layer = document.querySelector("[data-push-layer]")
      return { gap: Math.round(gap), dual, hasMore, capsModifier, bg: layer ? getComputedStyle(layer).backgroundColor : "" }
    })
    check("Chantier · carte sous la barre (pas d'écart)", band.gap <= 2, JSON.stringify(band))
    check("Chantier · une seule barre", band.dual <= 1)
    check("Chantier · un seul bouton Modifier", band.hasMore && band.capsModifier === 0)
    await page.evaluate(() => { document.querySelector("[data-push-layer] [data-ios-scroll]")?.scrollBy(0, 320) })
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(SHOTS, "ch-fiche-scroll.png") })
    writeFileSync(join(SHOTS, "ios-fix-metrics.json"), JSON.stringify({ low, high, low2, topLow, topHigh, topDown, band }, null, 2))
    await page.close()
  } finally {
    await browser.close()
    H.stop()
  }
  if (ko) process.exit(1)
  console.log(`\n${ok} ok · captures dans ${SHOTS}`)
}

main().catch(e => { console.error(e); process.exit(1) })