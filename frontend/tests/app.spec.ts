import { expect, test, type Page } from '@playwright/test'

// UI v2 (branch ui-v2): four tabs
const PAGES = [
  { path: '/', heading: /phone home/, shot: 'overview' },
  { path: '/how', heading: /Same traffic/, shot: 'how' },
  { path: '/demo', heading: /Can it find the infected computer/, shot: 'demo' },
  { path: '/results', heading: /bots caught/, shot: 'results' },
]
const IPV4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !/WebGL|GPU stall|favicon/i.test(m.text())) errors.push(m.text()) })
  page.on('request', r => { const u = new URL(r.url()); if (!['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol.startsWith('http')) errors.push(`external request: ${r.url()}`) })
  return errors
}

test('nav has the four tabs', async ({ page }) => {
  await page.goto('/')
  const links = page.locator('.nav-links a')
  await expect(links).toHaveCount(4)
  expect(await links.evaluateAll(as => as.map(a => a.textContent))).toEqual(['Overview', 'How it works', 'Live demo', 'Results'])
})

for (const p of PAGES) {
  test(`page ${p.path} renders without errors`, async ({ page }, info) => {
    const errors = watchErrors(page)
    await page.goto(p.path)
    await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, 'horizontal overflow (px)').toBeLessThanOrEqual(1)
    for (const d of await page.locator('details').all()) await d.evaluate(e => { (e as HTMLDetailsElement).open = true })
    await page.waitForTimeout(600)
    const text = await page.locator('main').innerText()
    expect(text.match(IPV4)?.[0] ?? null, 'raw IP address in UI').toBeNull()
    expect(text).not.toMatch(/\bundefined\b|\bNaN\b/)
    await page.screenshot({ path: `test-results/shots/${info.project.name}/${p.shot}.png`, fullPage: true })
    expect(errors).toEqual([])
  })
}

test('demo: ours vs base paper, reveal, investigate', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Run detection' }).click()
  await expect(page.getByRole('button', { name: 'Reveal the truth' })).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.verdict-row').first().locator('.strip')).toHaveCount(2)
  await page.getByRole('button', { name: 'Reveal the truth' }).click()
  await expect(page.locator('.score-line')).toContainText('Base paper approach')
  await page.locator('.host-id').first().click()
  await expect(page.getByText('Threat score over time')).toBeVisible({ timeout: 20_000 })
  expect(errors).toEqual([])
})

test('results: 34 lines, 35 squares, rule switch changes the numbers', async ({ page }) => {
  await page.goto('/results')
  await expect(page.locator('.lines svg g rect[fill="transparent"], .lines svg g rect[fill="#F4F6F9"]')).toHaveCount(34)
  await expect(page.locator('.ngrid-row').first().locator('.sq')).toHaveCount(35)
  const big = page.locator('.board-col.tgn .board-big')
  const confirmed = await big.innerText()
  await page.getByRole('button', { name: 'Normal alarm line' }).click()
  await expect(big).not.toHaveText(confirmed)
})

test('old links redirect to the four tabs', async ({ page }) => {
  for (const [from, to] of [['/method', '/how'], ['/model', '/how'], ['/explore', '/demo'], ['/explorer', '/demo'], ['/research', '/results']]) {
    await page.goto(from)
    await expect(page).toHaveURL(new RegExp(`${to.replace('/', '\\/')}$`))
  }
})
