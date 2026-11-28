#!/usr/bin/env node
/**
 * Audit QA mobile exhaustif — ouvre chaque page, feuille, modale et sous-écran (démo simulée).
 * WebKit iPhone 13 si possible, sinon Chromium tactile 390×844.
 * SHOTS_DIR=…  npm run test:qa
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit, devices } from "playwright"
import { execSync } from "node:child_process"
import { harness, demoCalls, demoDevis, UID } from "./pw-harness.mjs"
import { chainTables, PROFILE71, LIGNES } from "./fixtures-chaine.mjs"
import { attachConsole, injectSafeArea, auditLayout, issuesToBugs, dragSheetUp, dragSheetDown, auditBottomClear, tab as tabClick, W, H, SAT, SAB } from "./qa-audit.mjs"
import { fakeKb, fieldAboveKb, KB_H } from "./qa-keyboard.mjs"
import { PAGE_ORDER, requiredForPages } from "./qa-manifest.mjs"

const QA_PAGE = (process.env.QA_PAGE || "all").toLowerCase()
const QA_PAGES = QA_PAGE === "all" ? PAGE_ORDER : QA_PAGE.split(/[,+]/).map(s => s.trim()).filter(Boolean)
if (!QA_PAGES.length || QA_PAGES.some(p => !PAGE_ORDER.includes(p))) {
  console.error(`QA_PAGE invalide : « ${process.env.QA_PAGE} ». Valeurs : ${PAGE_ORDER.join(", ")}, all`)
  process.exit(2)
}
const SHOTS = process.env.SHOTS_DIR || `/opt/cursor/artifacts/qa/${QA_PAGES.length === 1 ? QA_PAGES[0] : "full"}`
mkdirSync(SHOTS, { recursive: true })
const HARNESS = harness({ port: Number(process.env.QA_PORT || 5193) })
const bugs = []
const visited = new Set()
const capturedByVp = {}
let shotN = 0
let browserLabel = "webkit"

const CHANTIERS = [
  { id: "c1000000-0000-4000-8000-000000000001", artisan_id: UID, title: "Mise aux normes électriques", client_nom: "Julie Bernard", client_telephone: "06 12 34 10 00", address: "12 rue Garibaldi, Lyon", lat: 45.767, lng: 4.836, start_date: "2026-11-17", end_date: "2026-11-28", status: "in_progress", progress_override: 40, notes: null, devis_id: "d9000000-0000-4000-8000-000000000009", client_id: null },
  { id: "c1000000-0000-4000-8000-000000000002", artisan_id: UID, title: "Salle de bain", client_nom: "Marc Petit", address: "4 place Bellecour, Lyon", lat: 45.7578, lng: 4.832, start_date: "2026-10-01", end_date: "2026-11-10", status: "upcoming", progress_override: null, notes: null, devis_id: null, client_id: null, client_telephone: "06 11 22 33 44" },
]
const EMPLOYES = [{ id: "e1000000-0000-4000-8000-000000000001", artisan_id: UID, first_name: "Thomas", last_name: "Martin", role: "Plombier", phone: "06 00 00 00 01" }]
const APPTS = [
  { id: "a1000000-0000-4000-8000-000000000001", artisan_id: UID, client: "Julie Bernard", topic: "Visite", start: new Date(Date.now() + 864e5).toISOString(), duration_minutes: 60, employe_id: EMPLOYES[0].id },
  { id: "a1000000-0000-4000-8000-000000000002", artisan_id: UID, client: "Marc Petit", topic: "Chantier", start: new Date(Date.now() + 2 * 864e5).toISOString(), duration_minutes: 90 },
]
const CLIENTS = [
  { artisan_id: UID, cle: "julie-bernard", nom: "Julie Bernard", telephone: "06 12 34 10 00", email: "julie@ex.fr", adresse: "12 rue Garibaldi, Lyon", updated_at: new Date().toISOString() },
  { artisan_id: UID, cle: "marc-petit", nom: "Marc Petit", telephone: "06 11 22 33 44", email: null, adresse: "4 place Bellecour", updated_at: new Date().toISOString() },
]
const PRESTAS = [
  { id: "p0000000-0000-4000-8000-000000000001", artisan_id: UID, libelle: "Pose mitigeur", description: "", categorie: "Plomberie", type: "fft", unite: "forfait", prix_unitaire: 80, tva: 10 },
]

let vpTag = "390x844"

async function snap(page, tag) {
  const file = join(SHOTS, `${String(++shotN).padStart(3, "0")}-${vpTag}-${tag.replace(/[^\w.-]+/g, "-")}.png`)
  await page.screenshot({ path: file, fullPage: false })
  return file
}

async function kbPass(page, screen, step, consoleLog) {
  const inDialog = await page.locator('[role=dialog][aria-modal=true]').count()
  const inp = page.locator("[data-ios-sheet] input:visible, [data-ios-sheet] textarea:visible, [data-page-scroll] input:visible, [data-page-scroll] textarea:visible").first()
  if (!(await inp.count())) return
  try { await inp.click({ timeout: 6000, force: true }) } catch { return }
  await page.evaluate(() => { const el = document.activeElement; if (el && el instanceof HTMLElement) el.scrollIntoView({ block: "center", behavior: "instant" }) }).catch(() => {})
  await fakeKb(page, true, KB_H)
  await waitStable(page)
  await snap(page, `${screen}-${step}-kb`)
  const f = await fieldAboveKb(page)
  if (!f.ok && f.reason !== "no-focus") {
    bugs.push({ severity: "major", screen, step: `${step}-kb`, kind: "champ-sous-clavier", detail: f })
  }
  const bot = await auditBottomClear(page, SAB)
  if (!bot.ok) bugs.push({ severity: "major", screen, step: `${step}-kb`, kind: "bas-coupé", detail: bot })
  await fakeKb(page, false)
  if (inDialog || await page.locator('[role=dialog][aria-modal=true]').count()) await dismissTopSheet(page)
}

async function prepareCapture(page) {
  await dismissTopSheet(page)
  await closeLayers(page, 6)
  await fakeKb(page, false).catch(() => {})
  await waitStable(page)
}

function recordIssues(screen, step, consoleLog, pageIssues) {
  for (const e of consoleLog.drain()) {
    if (/favicon|ResizeObserver loop|downloadable font|WebSocket connection to 'wss:\/\//i.test(e)) continue
    bugs.push({ severity: /TypeError|ReferenceError|not defined|crash/i.test(e) ? "major" : "minor", screen, step, kind: "console", detail: { message: e } })
  }
  bugs.push(...issuesToBugs(pageIssues, screen, step))
}

async function audit(page, consoleLog, screen, step, opts = {}) {
  const { keepOpen = false, ignoreOverflow = false } = opts
  if (!keepOpen) await prepareCapture(page)
  let issues = await auditLayout(page)
  if (ignoreOverflow) issues = issues.filter(i => i.kind !== "overflow-x")
  recordIssues(screen, step, consoleLog, issues)
  ;(capturedByVp[vpTag] ||= new Set()).add(`${screen}:${step}`)
  await snap(page, `${screen}-${step}`)
  if (!keepOpen) await prepareCapture(page)
}

async function waitStable(page) {
  await page.waitForTimeout(450)
  try { await page.waitForLoadState("networkidle", { timeout: 8000 }) } catch { /* chunks lazy */ }
}

async function ensureNavVisible(page) {
  for (let i = 0; i < 8; i++) {
    if (await page.locator("[data-bar-pill]").isVisible().catch(() => false)) return
    const term = page.getByRole("button", { name: /^Terminé$/i })
    if (await term.count()) { await term.click(); await waitStable(page); continue }
    await closeLayers(page, 4)
    const rec = page.locator('[data-tab="rec"]')
    if (await rec.count()) { await rec.click().catch(() => {}); await waitStable(page); continue }
    await page.goto(`${HARNESS.BASE}/reception`)
    await page.waitForSelector("[data-bar-pill], [data-ios-sheet]", { timeout: 30000 })
    await waitStable(page)
  }
}

async function tabTo(page, t) {
  await ensureNavVisible(page)
  await closeLayers(page, 12)
  await dismissTopSheet(page)
  await dragSheetDown(page)
  await page.locator(`[data-tab="${t}"]`).waitFor({ state: "visible", timeout: 20000 })
  await tabClick(page, t)
  await waitStable(page)
}

async function closeLayers(page, depth = 6) {
  for (let i = 0; i < depth; i++) {
    const closed = await page.evaluate(() => {
      const layers = [...document.querySelectorAll("[data-push-layer], [role=dialog][aria-modal=true]")]
      const layer = layers.reverse().find(l => l.getBoundingClientRect().height > 48)
      if (!layer) return false
      const exit = layer.querySelector('button[aria-label*="Retour"], button[aria-label*="Fermer"], button[aria-label*="Terminé"], button[aria-label*="Annuler"]')
      if (exit) { exit.click(); return true }
      return false
    })
    if (!closed) break
    await waitStable(page)
  }
}

async function safeClick(page, locator, label, { keepLayers = false } = {}) {
  const key = label || String(locator)
  if (visited.has(key)) return false
  visited.add(key)
  try {
    if (!(await locator.count())) return false
    if (!keepLayers) await dismissTopSheet(page)
    const el = locator.first()
    await el.click({ timeout: 8000 }).catch(async () => { await el.evaluate(node => node.click()) })
    await waitStable(page)
    return true
  } catch (e) {
    bugs.push({ severity: "minor", screen: "nav", step: key, kind: "click-fail", detail: { error: String(e).slice(0, 120) } })
    return false
  }
}

const MAX_AUTO = Number(process.env.QA_MAX_AUTO || 40)
const SKIP_AUTO = /^(Retour|Modifier|Supprimer|Devis|Facture|Appeler|Itinéraire|Marquer|Relancer|Arrêter|Programmer|Enregistrer|Ajouter aux clients|Se déconnecter|Julie|Marc|Sophie)/i
const VIEWPORTS = [{ w: 390, h: 844, tag: "390x844" }, { w: 375, h: 667, tag: "375x667" }]

/** Une seule passe (non récursive) pour éviter les blocages. */
async function openEveryControl(page, screen, budget = { left: MAX_AUTO }) {
  if (budget.left <= 0) return
  const targets = await page.evaluate(() => {
    const vis = el => {
      const r = el.getBoundingClientRect()
      if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight) return false
      const cs = getComputedStyle(el)
      return cs.visibility !== "hidden" && cs.display !== "none" && +cs.opacity > 0.05
    }
    const root = document.querySelector("[data-push-layer]") || document.querySelector("[data-page]:not([aria-hidden=true])") || document.querySelector("[data-slot]:not([aria-hidden=true])") || document.body
    const out = []
    const skip = /^(Se déconnecter|Supprimer|Déconnexion|Quitter)$/i
    for (const el of root.querySelectorAll("button, [role=button], [role=tab], a[href^='/'], [data-caps-btn]")) {
      if (!vis(el) || el.closest("[data-bar-pill]")) continue
      const label = el.getAttribute("aria-label") || el.getAttribute("data-caps-btn") || (el.innerText || "").trim().split("\n")[0].slice(0, 60)
      if (!label || skip.test(label)) continue
      if (/^auto-/i.test(label)) continue
      if (el.getAttribute("href")?.startsWith("tel:") || el.getAttribute("href")?.startsWith("mailto:")) continue
      const r = el.getBoundingClientRect()
      out.push({ label, y: r.top, x: r.left })
    }
    out.sort((a, b) => a.y - b.y || a.x - b.x)
    const seen = new Set()
    return out.filter(t => { if (seen.has(t.label)) return false; seen.add(t.label); return true }).slice(0, 80)
  })
  for (const t of targets) {
    if (SKIP_AUTO.test(t.label)) continue
    const esc = t.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const loc = page.getByRole("button", { name: new RegExp(`^${esc}$`, "i") }).or(page.locator(`[aria-label="${t.label}"]`)).or(page.locator(`[data-caps-btn="${t.label}"]`))
    const key = `${screen}::auto::${t.label}`
    if (visited.has(key)) continue
    if (await safeClick(page, loc, key)) {
      budget.left--
      await audit(page, globalThis.__qaLog, screen, `auto-${t.label.slice(0, 20).replace(/\s+/g, "-")}`)
      await closeLayers(page, 8)
    }
  }
}

async function dismissTopSheet(page) {
  for (let i = 0; i < 14; i++) {
    const dlg = page.locator('[role=dialog][aria-modal=true]').last()
    if (await dlg.count()) {
      const close = dlg.getByRole("button", { name: /^Fermer$/i })
      if (await close.count()) {
        await close.evaluate(el => el.click()).catch(() => {})
        await waitStable(page)
        continue
      }
    }
    const push = page.locator("[data-push-layer]").last()
    if (await push.count()) {
      const exit = push.locator('button[aria-label*="Retour"], button[aria-label*="Fermer"], button[aria-label*="Terminé"], button[aria-label*="Annuler"]').first()
      if (await exit.count()) { await exit.evaluate(el => el.click()).catch(() => {}); await waitStable(page); continue }
    }
    const any = await page.evaluate(() => {
      const d = [...document.querySelectorAll("[data-sheet-root]")].reverse()[0]
      if (!d) return null
      const x = d.querySelector('[aria-label="Fermer"], [aria-label*="Retour"]') || [...d.querySelectorAll("button")].find(b => /^Annuler$/i.test((b.textContent || "").trim()))
      if (x) { x.click(); return "btn" }
      const veil = d.querySelector("[data-sheet-backdrop]")
      if (veil) { veil.dispatchEvent(new MouseEvent("click", { bubbles: true })); return "backdrop" }
      return null
    })
    if (!any) break
    await waitStable(page)
  }
  await page.keyboard.press("Escape").catch(() => {})
  await waitStable(page)
  await closeLayers(page, 8)
}

async function openSheet(page, consoleLog, screen, step, locator, opts = {}) {
  const { forceClick = false, ...clickOpts } = opts
  const go = async () => {
    if (!(await locator.count())) return false
    if (!clickOpts.keepLayers) await dismissTopSheet(page)
    const el = locator.first()
    await el.click({ timeout: 12000, force: forceClick }).catch(async () => { await el.evaluate(node => node.click()) })
    await waitStable(page)
    return true
  }
  if (forceClick || clickOpts.keepLayers) {
    const key = `${screen}::${step}`
    if (visited.has(key)) return false
    visited.add(key)
    if (await go()) {
      await audit(page, consoleLog, screen, step, { keepOpen: true })
      await kbPass(page, screen, step, consoleLog)
      await dismissTopSheet(page)
      return true
    }
    bugs.push({ severity: "major", screen, step, kind: "missing-ui", detail: { label: step } })
    return false
  }
  if (await safeClick(page, locator, `${screen}::${step}`, clickOpts)) {
    await audit(page, consoleLog, screen, step, { keepOpen: true })
    await kbPass(page, screen, step, consoleLog)
    await dismissTopSheet(page)
    return true
  }
  bugs.push({ severity: "major", screen, step, kind: "missing-ui", detail: { label: step } })
  return false
}

async function runReception(page, consoleLog) {
  globalThis.__qaLog = consoleLog
  await page.goto(`${HARNESS.BASE}/reception`)
  await page.waitForSelector("[data-ios-sheet], [data-bar-pill]", { timeout: 60000 })
  await waitStable(page)
  await prepareCapture(page)
  await audit(page, consoleLog, "reception", "accueil-basse")
  await kbPass(page, "reception", "accueil-basse", consoleLog)
  await prepareCapture(page)
  await dragSheetUp(page)
  await prepareCapture(page)
  await audit(page, consoleLog, "reception", "accueil-haute")
  await kbPass(page, "reception", "accueil-haute", consoleLog)
  await prepareCapture(page)
  await dragSheetDown(page)
  await prepareCapture(page)
  await audit(page, consoleLog, "reception", "accueil-basse-2")

  const caps = [["Note", "Note"], ["Clients", "Clients"]]
  for (const [c, step] of caps) {
    const b = page.locator(`[data-caps-btn="${c}"]`)
    if (await b.count()) {
      await openSheet(page, consoleLog, "reception", `capsule-${step}`, b)
      await ensureNavVisible(page)
      if (c === "Clients") await page.goto(`${HARNESS.BASE}/reception`)
      await waitStable(page)
      await dragSheetDown(page)
    } else bugs.push({ severity: "major", screen: "reception", step: `capsule-${step}`, kind: "missing-ui", detail: { cap: c } })
  }
  await ensureNavVisible(page)
  await dragSheetUp(page)
  await waitStable(page)
  const tousAppels = page.getByRole("button", { name: /^Tous les appels$/i })
  if (await tousAppels.count()) {
    await tousAppels.evaluate(el => el.scrollIntoView({ block: "center" }))
    await openSheet(page, consoleLog, "reception", "modale-appels", tousAppels)
  } else bugs.push({ severity: "major", screen: "reception", step: "modale-appels", kind: "missing-ui", detail: { note: "bouton Tous les appels" } })
  await ensureNavVisible(page)
  await dragSheetUp(page)
  const callRow = page.locator('[data-ios-sheet] button.ios-list-row, [data-ios-sheet] .ios-list-row').first()
  if (await callRow.count()) {
    await safeClick(page, callRow, "rec-fiche")
    await page.waitForSelector('[role=dialog][aria-modal=true], [data-push-layer]', { timeout: 12000 }).catch(() => {})
    await audit(page, consoleLog, "reception", "fiche-appel", { keepOpen: true })
    await kbPass(page, "reception", "fiche-appel", consoleLog)
    await dismissTopSheet(page)
  }
  await ensureNavVisible(page)
  await closeLayers(page, 12)
  await page.keyboard.press("Escape").catch(() => {})
  await waitStable(page)
}

async function runAgenda(page, consoleLog) {
  await tabTo(page, "ag")
  await audit(page, consoleLog, "agenda", "onglet")
  for (const seg of ["Jour", "Semaine", "Mois", "Équipe"]) {
    const s = page.getByRole("tab", { name: new RegExp(seg, "i") })
    if (await s.count()) {
      const step = /quipe/i.test(seg) ? "equipe" : seg.toLowerCase()
      await safeClick(page, s, `ag-${seg}`)
      await audit(page, consoleLog, "agenda", step, { keepOpen: false })
      await kbPass(page, "agenda", step, consoleLog)
    }
  }
  await safeClick(page, page.getByRole("tab", { name: /^Jour$/i }), "ag-back-jour")
  await waitStable(page)
  const rdv = page.locator('[data-caps-btn="Nouveau rendez-vous"]').or(page.getByRole("button", { name: /^Nouveau rendez-vous$/i }))
  if (await rdv.count()) await openSheet(page, consoleLog, "agenda", "nouveau-rdv", rdv.first())
  else bugs.push({ severity: "major", screen: "agenda", step: "nouveau-rdv", kind: "missing-ui", detail: { label: "Nouveau rendez-vous" } })
  await dismissTopSheet(page)
  await safeClick(page, page.getByRole("tab", { name: /^Jour$/i }), "ag-jour-2")
  await waitStable(page)
  const evBtn = page.locator('[data-ag-event], button').filter({ hasText: /Julie Bernard|Marc Petit|Visite|Chantier/ }).first()
  if (await evBtn.count()) {
    await safeClick(page, evBtn, "ag-event")
    await page.waitForSelector('[role=dialog][aria-modal=true], [data-push-layer]', { timeout: 15000 })
    await audit(page, consoleLog, "agenda", "fiche-rdv", { keepOpen: true })
    await kbPass(page, "agenda", "fiche-rdv", consoleLog)
    await dismissTopSheet(page)
  } else bugs.push({ severity: "major", screen: "agenda", step: "fiche-rdv", kind: "missing-ui", detail: { note: "aucun RDV dans la vue Jour" } })
}

async function runChantiers(page, consoleLog) {
  await tabTo(page, "ch")
  await audit(page, consoleLog, "chantiers", "onglet")
  await kbPass(page, "chantiers", "onglet", consoleLog)
  const nouveau = page.getByRole("button", { name: /Nouveau chantier/i }).or(page.locator('[data-caps-btn="Nouveau chantier"]'))
  if (await nouveau.count()) {
    await openSheet(page, consoleLog, "chantiers", "nouveau", nouveau.first())
    const dt = page.locator("#cf-start, input[type=date]").first()
    if (await dt.count()) {
      const ph = await dt.evaluate(el => (el.value === "" ? (el.getAttribute("placeholder") || window.getComputedStyle(el).direction) : el.value))
      if (/mm\/dd/i.test(String(ph))) bugs.push({ severity: "major", screen: "chantiers", step: "nouveau", kind: "date-format-us", detail: { ph } })
    }
  }
  const hist = page.locator('[data-caps-btn="Liste des chantiers"]').or(page.getByRole("button", { name: /Liste des chantiers|historique/i }))
  if (await hist.count()) {
    await safeClick(page, hist, "ch-hist")
    await page.waitForSelector("[data-push-layer]", { timeout: 12000 })
    await page.waitForFunction(() => { const p = document.querySelector("[data-push-layer]"); const r = p?.getBoundingClientRect(); return r && r.width <= innerWidth + 4 && r.left >= -2 }, { timeout: 12000 }).catch(() => {})
    await waitStable(page)
    await audit(page, consoleLog, "chantiers", "historique", { keepOpen: true, ignoreOverflow: true })
    await kbPass(page, "chantiers", "historique", consoleLog)
    await dismissTopSheet(page)
  } else bugs.push({ severity: "major", screen: "chantiers", step: "historique", kind: "missing-ui", detail: { label: "Liste des chantiers" } })
  const ficheBtn = page.getByRole("button", { name: /Ouvrir la fiche/i }).first()
  if (await ficheBtn.count()) {
    await safeClick(page, ficheBtn, "ch-fiche")
    await page.waitForSelector("[data-push-layer]", { timeout: 15000 })
    await waitStable(page)
    await audit(page, consoleLog, "chantiers", "fiche", { keepOpen: true })
    await page.evaluate(() => document.querySelector("[data-push-layer] [data-ios-scroll]")?.scrollBy(0, 320))
    await waitStable(page)
    await audit(page, consoleLog, "chantiers", "fiche-scroll", { keepOpen: true })
    const mod = page.locator("[data-push-layer]").getByRole("button", { name: /Modifier le chantier/i })
    if (await mod.count()) await openSheet(page, consoleLog, "chantiers", "modifier", mod, { keepLayers: true, forceClick: true })
    else bugs.push({ severity: "major", screen: "chantiers", step: "modifier", kind: "missing-ui", detail: { label: "Modifier le chantier" } })
    await closeLayers(page, 10)
  } else bugs.push({ severity: "major", screen: "chantiers", step: "fiche", kind: "missing-ui", detail: { label: "Ouvrir la fiche" } })
}

async function runFacturation(page, consoleLog) {
  await tabTo(page, "fac")
  await dismissTopSheet(page)
  await audit(page, consoleLog, "facturation", "onglet")
  await kbPass(page, "facturation", "onglet", consoleLog)
  for (const [seg, step] of [["Devis", "devis"], ["Factures", "factures"], ["Relances", "relances"]]) {
    const s = page.getByRole("tab", { name: new RegExp(`^${seg}$`, "i") })
    if (await s.count()) { await safeClick(page, s, `fac-${seg}`); await waitStable(page); await audit(page, consoleLog, "facturation", step); await kbPass(page, "facturation", step, consoleLog) }
  }
  const tabDevis = page.getByRole("tab", { name: /^Devis$/i })
  if (await tabDevis.count()) await tabDevis.click()
  await waitStable(page)
  const nd = page.getByRole("button", { name: /Nouveau devis/i }).or(page.locator('[data-caps-btn="Nouveau devis"]'))
  if (await nd.count()) await openSheet(page, consoleLog, "facturation", "nouveau-devis", nd.first())
  await page.evaluate(() => document.querySelector("[data-page-scroll], [data-ios-scroll]")?.scrollTo(0, 9999))
  await waitStable(page)
  const toutD = page.locator("[data-all-devis]").first()
  if (await toutD.count()) await openSheet(page, consoleLog, "facturation", "tout-devis", toutD)
  else bugs.push({ severity: "major", screen: "facturation", step: "tout-devis", kind: "missing-ui", detail: { label: "data-all-devis" } })
  const rowD = page.getByRole("button", { name: /Ouvrir le devis/i }).first()
  if (await rowD.count()) await openSheet(page, consoleLog, "facturation", "ouvrir-devis", rowD)
  else bugs.push({ severity: "major", screen: "facturation", step: "ouvrir-devis", kind: "missing-ui", detail: { label: "ligne devis" } })
  const tabFac = page.getByRole("tab", { name: /^Factures$/i })
  if (await tabFac.count()) { await tabFac.click(); await waitStable(page) }
  const nf = page.getByRole("button", { name: /Nouvelle facture/i }).or(page.locator('[data-caps-btn="Nouvelle facture"]'))
  if (await nf.count()) await openSheet(page, consoleLog, "facturation", "nouveau-facture", nf.first())
  await page.evaluate(() => document.querySelector("[data-page-scroll], [data-ios-scroll]")?.scrollTo(0, 9999))
  await waitStable(page)
  const toutF = page.locator("[data-all-factures]").first()
  if (await toutF.count()) await openSheet(page, consoleLog, "facturation", "tout-factures", toutF)
  else bugs.push({ severity: "major", screen: "facturation", step: "tout-factures", kind: "missing-ui", detail: { label: "data-all-factures" } })
  const rowF = page.getByRole("button", { name: /Ouvrir la facture/i }).first()
  if (await rowF.count()) {
    await openSheet(page, consoleLog, "facturation", "ouvrir-facture", rowF)
    const darkIg = await page.locator(".ak-facture-mobile .ig:not(.ig-light)").count()
    if (darkIg > 0) bugs.push({ severity: "major", screen: "facturation", step: "ouvrir-facture", kind: "facture-theme-sombre", detail: { darkBlocks: darkIg } })
  } else bugs.push({ severity: "major", screen: "facturation", step: "ouvrir-facture", kind: "missing-ui", detail: { label: "ligne facture" } })
  const tabRel = page.getByRole("tab", { name: /^Relances$/i })
  if (await tabRel.count()) { await tabRel.click(); await waitStable(page) }
  const relBtn = page.getByRole("button", { name: /^Relancer$/i }).first()
  if (await relBtn.count()) await openSheet(page, consoleLog, "facturation", "relance-facture", relBtn)
  else bugs.push({ severity: "major", screen: "facturation", step: "relance-facture", kind: "missing-ui", detail: { label: "Relancer" } })
}

async function runClients(page, consoleLog) {
  for (const path of ["clients", "equipe", "relance"]) {
    await page.goto(`${HARNESS.BASE}/${path}`)
    await waitStable(page)
    await page.waitForSelector("[data-bar-pill], [data-push-layer], [data-page-scroll]", { timeout: 30000 })
    await audit(page, consoleLog, path, "liste")
    await kbPass(page, path, "liste", consoleLog)
    const search = page.locator("input[type=search], input[placeholder*=Recherch]").first()
    if (path === "clients" && await search.count()) {
      await search.fill("Julie")
      await waitStable(page)
      await audit(page, consoleLog, "clients", "recherche")
      await kbPass(page, "clients", "recherche", consoleLog)
    }
    if (path === "clients") {
      const add = page.getByRole("button", { name: /Ajouter un client/i })
      if (await add.count()) await openSheet(page, consoleLog, "clients", "nouveau", add.first())
    }
    if (path === "equipe") {
      const add = page.getByRole("button", { name: /Ajouter un membre/i })
      if (await add.count()) await openSheet(page, consoleLog, "equipe", "nouveau-membre", add.first())
    }
    const row = page.locator("[data-list-item], .ios-list-row").first()
    if (await row.count()) {
      await safeClick(page, row, `${path}-fiche`)
      await page.waitForSelector("[data-push-layer], [role=dialog][aria-modal=true]", { timeout: 12000 }).catch(() => {})
      await audit(page, consoleLog, path, "fiche", { keepOpen: true })
      await kbPass(page, path, "fiche", consoleLog)
      await dismissTopSheet(page)
    }
  }
}

async function runReglages(page, consoleLog) {
  await page.goto(`${HARNESS.BASE}/parametres`)
  await waitStable(page)
  await page.waitForSelector("[data-ios-sheet], [data-ios-scroll]", { timeout: 30000 })
  await audit(page, consoleLog, "reglages", "accueil")
  await kbPass(page, "reglages", "accueil", consoleLog)
  const plusReg = page.getByRole("button", { name: /Plus de réglages/i })
  if (await plusReg.count()) { await safeClick(page, plusReg, "reg-plus"); await waitStable(page) }
  const regSheets = [
    [/^Mes prestations$/i, "prestations"],
    [/Dossier de conformité/i, "conformite"],
    [/Changer le mot de passe|Mot de passe/i, "mot-de-passe"],
    [/^Profil$|Entreprise/i, "entreprise"],
    [/^SMS clients$/i, "sms"],
    [/Numéro Akno|Ma réceptionniste|Réceptionniste active/i, "reception"],
    [/Demandes du site/i, "demandes-site"],
  ]
  for (const [rx, step] of regSheets) {
    await dismissTopSheet(page)
    await page.evaluate(() => { const s = document.querySelector("[data-ios-scroll], [data-page-scroll]"); if (s) s.scrollBy(0, 280) })
    await waitStable(page)
    const loc = page.getByRole("button", { name: rx }).first()
    if (await loc.count()) await openSheet(page, consoleLog, "reglages", step, loc)
    else bugs.push({ severity: "major", screen: "reglages", step, kind: "missing-ui", detail: { pattern: String(rx) } })
  }
  const moreBtn = page.locator("[data-caps-btn='Réglages'], button[aria-label='Réglages']").first()
  if (await moreBtn.count()) {
    await tabTo(page, "rec")
    await openSheet(page, consoleLog, "reglages", "feuille-terminé-test", moreBtn)
  }
}

const PAGE_RUNNERS = {
  reception: runReception,
  agenda: runAgenda,
  chantiers: runChantiers,
  facturation: runFacturation,
  clients: runClients,
  reglages: runReglages,
}

async function runQaPages(page, consoleLog) {
  for (const p of QA_PAGES) {
    const run = PAGE_RUNNERS[p]
    if (!run) continue
    console.log(`\n— QA page : ${p} —`)
    await run(page, consoleLog)
  }
}

async function main() {
  let webkitOk = false
  try {
    execSync("npx playwright install webkit", { stdio: "pipe", timeout: 300000 })
    webkitOk = true
  } catch { /* */ }

  await HARNESS.start()
  let browser
  const iphone = devices["iPhone 13"]
  try {
    browser = await webkit.launch({ headless: true })
    browserLabel = "webkit-iPhone13"
  } catch (e) {
    console.warn("WebKit non disponible:", e.message?.slice(0, 100))
    browser = await chromium.launch({ headless: true })
    browserLabel = "chromium-mobile"
  }

  const tables = {
    ...chainTables(),
    chantiers: CHANTIERS,
    employes: EMPLOYES,
    chantier_employes: [{ chantier_id: CHANTIERS[0].id, employe_id: EMPLOYES[0].id, artisan_id: UID }],
    client_fiches: CLIENTS,
    prestations: PRESTAS,
    appointments: APPTS,
    factures: [
      ...chainTables().factures,
      { ...chainTables().factures[0], id: "f1000000-0000-4000-8000-000000000002", statut: "envoyee", date_echeance: "2026-10-01", client_nom: "Marc Petit", numero: "F-2026-0099" },
    ],
    devis: [...demoDevis(), chainTables().devis[0]],
  }
  const calls = demoCalls().map((c, i) => ({ ...c, statut: i % 2 === 0 ? "a_rappeler" : "rappele", rappel_souhaite: i % 2 === 0 }))

  for (const vp of VIEWPORTS) {
    vpTag = vp.tag
    visited.clear()
    const { ctx, page } = await HARNESS.newPage(browser, {
      width: vp.w, height: vp.h, scale: 2,
      calls,
      devis: tables.devis,
      tables,
      profile: { ...PROFILE71, reception_config: { enabled: true, pickup: "fallback", voice: "ara" } },
      integrations: { twilio_number: "+33973057824", calcom: false },
    })
    await injectSafeArea(ctx)
    await ctx.addInitScript(([t, b]) => {
      const st = () => { const s = document.createElement("style"); s.textContent = `:root{--sat:${t}px!important;--sab:${b}px!important}`; document.head.appendChild(s) }
      if (document.head) st(); else addEventListener("DOMContentLoaded", st)
    }, [SAT, SAB])
    const consoleLog = attachConsole(page)
    try {
      await runQaPages(page, consoleLog)
    } catch (e) {
      bugs.push({ severity: "major", screen: "qa", step: `crash-${vpTag}`, kind: "runner-crash", detail: { error: String(e).slice(0, 500) } })
      console.error(e)
    } finally {
      consoleLog.dispose()
      await ctx.close()
    }
  }
  await browser.close()
  HARNESS.stop()

  const missingCaptures = []
  for (const vp of VIEWPORTS) {
    const set = capturedByVp[vp.tag] || new Set()
    for (const key of requiredForPages(QA_PAGES)) {
      if (!set.has(key)) {
        missingCaptures.push(`${vp.tag}:${key}`)
        bugs.push({ severity: "major", screen: key.split(":")[0], step: key.split(":")[1], kind: "capture-manquante", detail: { viewport: vp.tag, required: key } })
      }
    }
  }

  const majors = bugs.filter(b => b.severity === "major")
  const report = {
    at: new Date().toISOString(),
    qaPages: QA_PAGES,
    browser: browserLabel,
    webkitInstalled: webkitOk,
    shotsDir: SHOTS,
    visited: visited.size,
    captures: Object.fromEntries(Object.entries(capturedByVp).map(([k, v]) => [k, [...v].sort()])),
    missingCaptures,
    bugs,
    summary: { total: bugs.length, major: majors.length, minor: bugs.length - majors.length },
  }
  writeFileSync(join(SHOTS, "qa-report.json"), JSON.stringify(report, null, 2))
  console.log(`\n=== QA ${browserLabel} ===`)
  console.log(`Captures : ${SHOTS}`)
  console.log(`Étapes uniques : ${visited.size}`)
  console.log(`Bugs : ${majors.length} majeur(s), ${report.summary.minor} mineur(s)`)
  bugs.forEach((b, i) => console.log(`${i + 1}. [${b.severity}] ${b.screen}/${b.step} · ${b.kind}`, b.detail ? JSON.stringify(b.detail).slice(0, 90) : ""))
  writeFileSync(join(SHOTS, "qa-coverage.json"), JSON.stringify({ missingCaptures, captures: report.captures, shots: shotN }, null, 2))
  if (majors.length) process.exit(1)
}

main().catch(e => { console.error(e); process.exit(1) })