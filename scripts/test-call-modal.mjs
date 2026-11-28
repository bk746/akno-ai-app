#!/usr/bin/env node
/** Capture modale « Nouvelle note d'appel » — pied visible, label Client, toggle vert. */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"
import { harness, demoCalls, UID } from "./pw-harness.mjs"
import { injectSafeArea, SAT, SAB } from "./qa-audit.mjs"

const SHOTS = "/opt/cursor/artifacts/call-modal"
mkdirSync(SHOTS, { recursive: true })
const H = harness({ port: 5192 })

async function main() {
  await H.start()
  const browser = await chromium.launch({ headless: true })
  const { page, ctx } = await H.newPage(browser, { calls: demoCalls(), width: 390, height: 844 })
  await injectSafeArea(ctx)
  await page.goto(`${H.BASE}/reception`)
  await page.waitForSelector("[data-caps-btn]", { timeout: 60000 })
  await page.locator('[data-caps-btn="Note"]').click()
  await page.waitForSelector('[role=dialog][aria-modal=true]', { timeout: 10000 })
  await page.waitForTimeout(600)
  await page.screenshot({ path: join(SHOTS, "nouvelle-note-appel.png") })
  const foot = page.locator('[data-sheet-footer] button:has-text("Enregistrer")')
  const clientLbl = page.getByText("Client", { exact: true }).first()
  const tg = page.getByRole("switch", { name: "À rappeler" })
  const bg = await tg.evaluate(el => getComputedStyle(el).backgroundColor)
  console.log("Enregistrer visible:", await foot.isVisible())
  console.log("Client visible:", await clientLbl.isVisible())
  console.log("Client top:", await clientLbl.boundingBox())
  console.log("Toggle À rappeler bg:", bg)
  H.stop()
  await browser.close()
}

main().catch(e => { console.error(e); process.exit(1) })