#!/usr/bin/env node
/** Passe mise en ligne : iPhone 390×844 + 375×667, safe-area, clavier on/off, zéro défaut majeur. */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, webkit, devices } from "playwright"
import { execSync } from "node:child_process"
import { harness, demoCalls, demoDevis, UID } from "./pw-harness.mjs"
import { chainTables, PROFILE71 } from "./fixtures-chaine.mjs"
import { injectSafeArea, dragSheetUp, auditBottomClear, auditNoBlackBand, auditBackAvailable } from "./qa-audit.mjs"
import { fakeKb, fieldAboveKb, KB_H } from "./qa-keyboard.mjs"

const SHOTS = process.env.SHOTS_DIR || "/opt/cursor/artifacts/launch"
mkdirSync(SHOTS, { recursive: true })
const H = harness({ port: 5189 })
const bugs = []
const VIEWPORTS = [{ w: 390, h: 844, tag: "390x844" }, { w: 375, h: 667, tag: "375x667" }]
const SAT = 47, SAB = 34
const ROUTES = [
  { path: "/reception", tag: "reception", kb: true },
  { path: "/agenda", tag: "agenda", kb: true },
  { path: "/chantiers", tag: "chantiers", kb: false },
  { path: "/devis", tag: "devis", kb: true },
  { path: "/clients", tag: "clients", kb: true },
  { path: "/relance", tag: "relance", kb: false },
  { path: "/parametres", tag: "reglages", kb: false },
]

const CH = [{ id: "c1000000-0000-4000-8000-000000000001", artisan_id: UID, title: "Mise aux normes électriques", client_nom: "Julie Bernard", client_telephone: "06 12 34 10 00", address: "12 rue Garibaldi, Lyon", lat: 45.767, lng: 4.836, start_date: "2026-11-17", end_date: "2026-11-28", status: "in_progress", progress_override: 40, notes: null, devis_id: null, client_id: null }]

function fail(severity, screen, step, kind, detail) {
  bugs.push({ severity, screen, step, kind, detail })
}

async function snap(page, name) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false })
}

async function waitApp(page) {
  await page.waitForSelector("[data-bar-pill], [data-page-scroll], [data-ios-sheet]", { timeout: 45000 })
  await page.waitForTimeout(500)
}

async function checkScreen(page, vp, route) {
  const p = `${vp.tag}/${route.tag}`
  await page.goto(`${H.BASE}${route.path}`)
  await waitApp(page)
  if (route.path === "/reception") await dragSheetUp(page)
  await snap(page, `${p}-sans-clavier`)
  const bot = await auditBottomClear(page, SAB)
  if (!bot.ok) fail("major", route.tag, vp.tag, "bas-coupé", bot)
  const band = await auditNoBlackBand(page)
  if (!band.ok) fail("major", route.tag, vp.tag, "bande-noire", band)
  const back = await auditBackAvailable(page)
  if (!back.ok) fail("major", route.tag, vp.tag, "sans-retour", back)

  if (route.tag === "chantiers") {
    const card = page.locator("[data-ch]").first()
    if (await card.count()) {
      await card.click()
      await page.waitForTimeout(800)
      await snap(page, `${p}-fiche-sans-clavier`)
      const b2 = await auditBottomClear(page, SAB)
      if (!b2.ok) fail("major", "chantiers-fiche", vp.tag, "bas-coupé", b2)
      const band2 = await auditNoBlackBand(page)
      if (!band2.ok) fail("major", "chantiers-fiche", vp.tag, "bande-noire", band2)
      const back2 = await auditBackAvailable(page)
      if (!back2.ok) fail("major", "chantiers-fiche", vp.tag, "sans-retour", back2)
      await page.getByRole("button", { name: "Retour" }).first().click().catch(() => {})
      await page.waitForTimeout(400)
    }
  }

  if (route.kb) {
    const inp = page.locator("input:visible, textarea:visible").first()
    if (await inp.count()) {
      await inp.click()
      await fakeKb(page, true, KB_H)
      await page.waitForTimeout(350)
      await snap(page, `${p}-avec-clavier`)
      const f = await fieldAboveKb(page)
      if (!f.ok && f.reason !== "no-focus") fail("major", route.tag, vp.tag, "champ-sous-clavier", f)
      await fakeKb(page, false)
    } else {
      const note = page.getByRole("button", { name: /^Note$/ }).first()
      if (await note.count()) {
        await note.click()
        await page.waitForTimeout(500)
        const inp2 = page.locator('[role="dialog"] input, [role="dialog"] textarea').first()
        if (await inp2.count()) {
          await inp2.click()
          await fakeKb(page, true, KB_H)
          await page.waitForTimeout(350)
          await snap(page, `${p}-note-avec-clavier`)
          const f = await fieldAboveKb(page)
          if (!f.ok) fail("major", route.tag, vp.tag, "champ-sous-clavier", f)
          await page.getByRole("button", { name: /Fermer|Annuler/i }).first().click().catch(() => {})
          await fakeKb(page, false)
        }
      }
    }
  }
}

async function main() {
  let webkitNote = ""
  try { execSync("npx playwright install webkit", { stdio: "pipe", timeout: 180000 }) } catch (e) { webkitNote = String(e.message || e).slice(0, 120) }
  await H.start()
  let browser, engine = "webkit"
  try { browser = await webkit.launch({ headless: true }) } catch {
    engine = "chromium"
    browser = await chromium.launch({ headless: true })
    webkitNote = webkitNote || "WebKit launch impossible sur cet hôte (dépendances système manquantes)."
  }
  const calls = demoCalls().map((c, i) => ({ ...c, statut: i % 2 === 0 ? "a_rappeler" : "rappele", rappel_souhaite: i % 2 === 0 }))
  try {
    for (const vp of VIEWPORTS) {
      const { ctx, page } = await H.newPage(browser, {
        width: vp.w, height: vp.h, scale: 2,
        calls, devis: demoDevis(),
        tables: { ...chainTables(), chantiers: CH, employes: [], chantier_employes: [], client_fiches: [] },
        profile: PROFILE71,
        integrations: { twilio_number: "+33973057824" },
      })
      await injectSafeArea(ctx)
      await ctx.addInitScript(([t, b]) => {
        const st = () => { const s = document.createElement("style"); s.textContent = `:root{--sat:${t}px!important;--sab:${b}px!important}`; document.head.appendChild(s) }
        if (document.head) st(); else addEventListener("DOMContentLoaded", st)
      }, [SAT, SAB])
      for (const route of ROUTES) await checkScreen(page, vp, route)
      await ctx.close()
    }
  } finally {
    await browser.close()
    H.stop()
  }
  const majors = bugs.filter(b => b.severity === "major")
  const report = { engine, webkitNote, shotsDir: SHOTS, bugs, summary: { major: majors.length, minor: bugs.length - majors.length } }
  writeFileSync(join(SHOTS, "launch-report.json"), JSON.stringify(report, null, 2))
  console.log(`Moteur : ${engine}${webkitNote ? ` (${webkitNote})` : ""}`)
  console.log(`Captures : ${SHOTS}`)
  majors.forEach((b, i) => console.log(`${i + 1}. [MAJEUR] ${b.screen} ${b.step} · ${b.kind}`, JSON.stringify(b.detail)))
  if (majors.length) process.exit(1)
  console.log("Passe mise en ligne : 0 défaut majeur.")
}

main().catch(e => { console.error(e); process.exit(1) })