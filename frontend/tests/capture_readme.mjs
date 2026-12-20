// Captures the README images of UI v2 from the running app (node tests/capture_readme.mjs [baseUrl]).
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://127.0.0.1:8765'
const OUT = '../docs/media/v2'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' })
const shot = async (name, el) => { await page.waitForTimeout(700); await (el ? page.locator(el).first().screenshot({ path: `${OUT}/${name}.png` }) : page.screenshot({ path: `${OUT}/${name}.png` })); console.log('saved', name) }

await page.goto(`${BASE}/`); await page.waitForLoadState('networkidle'); await shot('overview')
await page.locator('.v2-fig').first().scrollIntoViewIfNeeded(); await shot('rhythm', '.v2-fig')
await page.locator('.v2-new').scrollIntoViewIfNeeded(); await shot('adds', '.v2-new')

await page.goto(`${BASE}/how`); await page.waitForLoadState('networkidle')
await shot('memories', '.memfig')
await page.getByRole('button', { name: /Rbot/ }).click(); await shot('rounds', '.rounds')

await page.goto(`${BASE}/demo`); await page.waitForLoadState('networkidle')
await page.getByRole('button', { name: 'Run detection' }).click()
await page.getByRole('button', { name: 'Reveal the truth' }).click({ timeout: 30000 })
await shot('demo', '.verdicts')

await page.goto(`${BASE}/results`); await page.waitForLoadState('networkidle'); await shot('results')
await shot('lines', '.lines')
await browser.close()
