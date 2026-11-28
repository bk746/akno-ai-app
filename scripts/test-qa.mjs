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
import { attachConsole, injectSafeArea, auditLayout, issuesToBugs, dragSheetUp, W, H, SAT, SAB } from "./qa-audit.mjs"

const SHOTS = process.env.SHOTS_DIR || join(process.cwd(), "node_modules/.cache/akno-qa")
mkdirSync(SHOTS, { recursive: true })
const HARNESS = harness({ port: 5190 })
const bugs = []
const visited = new Set()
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

async function snap(page, tag) {
  const file = join(SHOTS, `${String(++shotN).padStart(3, "0")}-${tag.replace(/[^\w.-]+/g, "-")}.png`)
  await page.screenshot({ path: file, fullPage: false })
  return file
}

function recordIssues(screen, step, consoleLog, pageIssues) {
  for (const e of consoleLog.drain()) {
    if (/favicon|ResizeObserver loop|downloadable font/i.test(e)) continue
    bugs.push({ severity: /TypeError|ReferenceError|not defined|crash/i.test(e) ? "major" : "minor", screen, step, kind: "console", detail: { message: e } })
  }
  bugs.push(...issuesToBugs(pageIssues, screen, step))
}

async function audit(page, consoleLog, screen, step) {
  const issues = await auditLayout(page)
  recordIssues(screen, step, consoleLog, issues)
  await snap(page, `${screen}-${step}`)
}

async function waitStable(page) {
  await page.waitForTimeout(450)
  try { await page.waitForLoadState("networkidle", { timeout: 8000 }) } catch { /* chunks lazy */ }
}

async function tabTo(page, t) {
  await page.locator(`[data-tab="${t}"]`).click({ timeout: 15000 })
  await waitStable(page)
}

async function closeLayers(page, depth = 6) {
  for (let i = 0; i < depth; i++) {
    const push = page.locator("[data-push-layer]").last()
    const dlg = page.locator('[role="dialog"][aria-modal="true"]').last()
    const hasPush = await push.count() && await push.isVisible().catch(() => false)
    const hasDlg = await dlg.count() && await dlg.isVisible().catch(() => false)
    if (!hasPush && !hasDlg) break
    const root = hasPush ? push : dlg
    const btn = root.getByRole("button", { name: /^(Retour|Fermer|Terminé|Annuler|Fermer la photo)$/i }).first()
    if (await btn.count()) await btn.click({ timeout: 3000 }).catch(() => {})
    else await page.keyboard.press("Escape")
    await waitStable(page)
  }
}

async function safeClick(page, locator, label) {
  const key = label || String(locator)
  if (visited.has(key)) return false
  visited.add(key)
  try {
    if (!(await locator.count())) return false
    if (!(await locator.first().isVisible().catch(() => false))) return false
    await locator.first().click({ timeout: 8000 })
    await waitStable(page)
    return true
  } catch (e) {
    bugs.push({ severity: "minor", screen: "nav", step: key, kind: "click-fail", detail: { error: String(e).slice(0, 120) } })
    return false
  }
}

const MAX_AUTO = 36

/** Ouvre chaque cible cliquable visible dans la couche active (feuille / page), avec limite. */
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
      if (el.getAttribute("href")?.startsWith("tel:") || el.getAttribute("href")?.startsWith("mailto:")) continue
      const r = el.getBoundingClientRect()
      out.push({ label, y: r.top, x: r.left })
    }
    out.sort((a, b) => a.y - b.y || a.x - b.x)
    const seen = new Set()
    return out.filter(t => { if (seen.has(t.label)) return false; seen.add(t.label); return true }).slice(0, 80)
  })
  for (const t of targets) {
    const esc = t.label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const loc = page.getByRole("button", { name: new RegExp(`^${esc}$`, "i") }).or(page.locator(`[aria-label="${t.label}"]`)).or(page.locator(`[data-caps-btn="${t.label}"]`))
    const key = `${screen}::${t.label}`
    if (visited.has(key)) continue
    if (await safeClick(page, loc, key)) {
      budget.left--
      await audit(page, globalThis.__qaLog, screen, `auto-${t.label.slice(0, 24)}`)
      await openEveryControl(page, screen, budget)
      await closeLayers(page)
    }
  }
}

async function runExplicit(page, consoleLog) {
  globalThis.__qaLog = consoleLog
  await page.goto(`${HARNESS.BASE}/reception`)
  await page.waitForSelector("[data-ios-sheet], [data-bar-pill]", { timeout: 60000 })
  await waitStable(page)
  await audit(page, consoleLog, "reception", "accueil-basse")
  await dragSheetUp(page)
  await audit(page, consoleLog, "reception", "accueil-haute")

  const caps = ["Note", "Clients", "Appels", "Réglages"]
  for (const c of caps) {
    const b = page.locator(`[data-caps-btn="${c}"]`)
    if (await b.count()) { await safeClick(page, b, `cap-${c}`); await audit(page, consoleLog, "reception", `capsule-${c}`); await closeLayers(page) }
  }
  const recReg = page.getByRole("button", { name: /Réglages de la réceptionniste/i })
  if (await recReg.count()) { await safeClick(page, recReg, "rec-reglages"); await audit(page, consoleLog, "reception", "rec-reglages"); await closeLayers(page) }

  await openEveryControl(page, "reception")
  await closeLayers(page)

  for (const t of ["ag", "ch", "fac"]) {
    await tabTo(page, t)
    await audit(page, consoleLog, t === "fac" ? "facturation" : t === "ag" ? "agenda" : "chantiers", "onglet")
    if (t === "ag") {
      for (const seg of ["Jour", "Semaine", "Mois", "Équipe"]) {
        const s = page.getByRole("tab", { name: new RegExp(seg, "i") })
        if (await s.count()) { await safeClick(page, s, `ag-${seg}`); await audit(page, consoleLog, "agenda", seg.toLowerCase()) }
      }
      const rdv = page.getByRole("button", { name: /Nouveau rendez-vous/i })
      if (await rdv.count()) { await safeClick(page, rdv, "ag-nouveau"); await audit(page, consoleLog, "agenda", "nouveau-rdv"); await closeLayers(page) }
      const row = page.locator(".ios-list-row, [data-list-item]").first()
      if (await row.count()) { await safeClick(page, row, "ag-event"); await audit(page, consoleLog, "agenda", "fiche-rdv"); await closeLayers(page) }
    }
    if (t === "ch") {
      const hist = page.getByRole("button", { name: /historique/i })
      if (await hist.count()) { await safeClick(page, hist, "ch-hist"); await audit(page, consoleLog, "chantiers", "historique"); await closeLayers(page) }
      const card = page.locator("[data-ch]").first()
      if (await card.count()) {
        await safeClick(page, card, "ch-fiche")
        await audit(page, consoleLog, "chantiers", "fiche")
        await page.evaluate(() => document.querySelector("[data-push-layer] [data-ios-scroll]")?.scrollBy(0, 300))
        await waitStable(page)
        await audit(page, consoleLog, "chantiers", "fiche-scroll")
        const mod = page.getByRole("button", { name: /Modifier le chantier|Modifier/i })
        if (await mod.count()) { await safeClick(page, mod, "ch-modifier"); await audit(page, consoleLog, "chantiers", "modifier"); await closeLayers(page) }
        await closeLayers(page)
      }
    }
    if (t === "fac") {
      for (const seg of ["Devis", "Factures", "Relances"]) {
        const s = page.getByRole("tab", { name: new RegExp(seg, "i") })
        if (await s.count()) { await safeClick(page, s, `fac-${seg}`); await audit(page, consoleLog, "facturation", seg.toLowerCase()) }
      }
      const nd = page.locator("[data-qa='Nouveau']").or(page.getByRole("button", { name: /^Nouveau$/i }))
      if (await nd.count()) { await safeClick(page, nd, "fac-nouveau"); await audit(page, consoleLog, "facturation", "nouveau-doc"); await closeLayers(page) }
      const presta = page.getByRole("button", { name: /Prestations/i }).first()
      if (await presta.count()) { await safeClick(page, presta, "fac-presta"); await audit(page, consoleLog, "facturation", "prestations"); await closeLayers(page) }
      const docRow = page.locator("[data-list-item], .ios-list-row").first()
      if (await docRow.count()) { await safeClick(page, docRow, "fac-open-doc"); await audit(page, consoleLog, "facturation", "ouvrir-doc"); await closeLayers(page) }
    }
    await openEveryControl(page, t === "fac" ? "facturation" : t === "ag" ? "agenda" : "chantiers")
    await closeLayers(page)
  }

  for (const path of ["clients", "equipe", "relance"]) {
    await page.goto(`${HARNESS.BASE}/${path}`)
    await waitStable(page)
    await page.waitForSelector("[data-bar-pill], [data-push-layer], [data-page-scroll]", { timeout: 30000 })
    await audit(page, consoleLog, path, "liste")
    const search = page.locator("input[type=search], input[placeholder*=Recherch]").first()
    if (await search.count()) { await search.fill("Julie"); await waitStable(page); await audit(page, consoleLog, path, "recherche") }
    const row = page.locator("[data-list-item], .ios-list-row, [data-ch]").first()
    if (await row.count()) { await safeClick(page, row, `${path}-fiche`); await audit(page, consoleLog, path, "fiche"); await closeLayers(page) }
    await openEveryControl(page, path)
    await closeLayers(page)
  }

  await page.goto(`${HARNESS.BASE}/parametres`)
  await waitStable(page)
  await audit(page, consoleLog, "reglages", "accueil")
  const plusReg = page.getByRole("button", { name: /Plus de réglages/i })
  if (await plusReg.count()) { await safeClick(page, plusReg, "reg-plus"); await waitStable(page) }
  const regRows = await page.evaluate(() => [...document.querySelectorAll("[data-page] [aria-label], [data-slot='set'] [aria-label]")].map(e => e.getAttribute("aria-label")).filter(Boolean))
  for (const label of regRows) {
    if (/déconnecter|supprimer/i.test(label || "")) continue
    const loc = page.getByLabel(label, { exact: true })
    if (await loc.count()) {
      await safeClick(page, loc, `reg-${label}`)
      await audit(page, consoleLog, "reglages", label.slice(0, 28))
      await closeLayers(page)
    }
  }
  await openEveryControl(page, "reglages")
  await closeLayers(page)

  const moreBtn = page.locator("[data-caps-btn='Réglages'], button[aria-label='Réglages']").first()
  if (await moreBtn.count()) {
    await tabTo(page, "rec")
    await safeClick(page, moreBtn, "menu-reglages-sheet")
    await waitStable(page)
    await audit(page, consoleLog, "reglages", "feuille-terminé-test")
    await closeLayers(page)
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
    factures: chainTables().factures,
    devis: [...demoDevis(), chainTables().devis[0]],
  }
  const calls = demoCalls().map((c, i) => ({ ...c, statut: i % 2 === 0 ? "a_rappeler" : "rappele", rappel_souhaite: i % 2 === 0 }))
  const { ctx, page } = await HARNESS.newPage(browser, {
    width: iphone?.viewport?.width || W,
    height: iphone?.viewport?.height || H,
    scale: 2,
    calls,
    devis: tables.devis,
    tables,
    profile: { ...PROFILE71, reception_config: { enabled: true, pickup: "fallback", voice: "ara" } },
    integrations: { twilio_number: "+33973057824", calcom: false },
  })
  await injectSafeArea(ctx)
  const consoleLog = attachConsole(page)

  try {
    await runExplicit(page, consoleLog)
  } finally {
    consoleLog.dispose()
    await ctx.close()
    await browser.close()
    HARNESS.stop()
  }

  const majors = bugs.filter(b => b.severity === "major")
  const report = {
    at: new Date().toISOString(),
    browser: browserLabel,
    webkitInstalled: webkitOk,
    shotsDir: SHOTS,
    visited: visited.size,
    bugs,
    summary: { total: bugs.length, major: majors.length, minor: bugs.length - majors.length },
  }
  writeFileSync(join(SHOTS, "qa-report.json"), JSON.stringify(report, null, 2))
  console.log(`\n=== QA ${browserLabel} ===`)
  console.log(`Captures : ${SHOTS}`)
  console.log(`Étapes uniques : ${visited.size}`)
  console.log(`Bugs : ${majors.length} majeur(s), ${report.summary.minor} mineur(s)`)
  bugs.forEach((b, i) => console.log(`${i + 1}. [${b.severity}] ${b.screen}/${b.step} · ${b.kind}`, b.detail ? JSON.stringify(b.detail).slice(0, 90) : ""))
  if (majors.length) process.exit(1)
}

main().catch(e => { console.error(e); process.exit(1) })