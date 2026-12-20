import { expect, test, type Page } from '@playwright/test'

// v4: three tabs
const PAGES = [
  { path: '/', heading: /rhythm of their traffic/, shot: 'home' },
  { path: '/demo', heading: 'Can it find the infected computer?', shot: 'demo' },
  { path: '/results', heading: 'How well does it work?', shot: 'results' },
]
const IPV4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !/WebGL|GPU stall|favicon/i.test(m.text())) errors.push(m.text()) })
  page.on('request', r => { const u = new URL(r.url()); if (!['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol.startsWith('http')) errors.push(`external request: ${r.url()}`) })
  return errors
}

test('nav has exactly three tabs', async ({ page }) => {
  await page.goto('/')
  const links = page.locator('.nav-links a')
  await expect(links).toHaveCount(3)
  expect(await links.allInnerTexts()).toEqual(['How it works', 'Live demo', 'Results'])
})

for (const p of PAGES) {
  test(`page ${p.path} renders without errors`, async ({ page }, info) => {
    const errors = watchErrors(page)
    await page.goto(p.path)
    await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)
    // no horizontal page overflow
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, 'horizontal overflow (px)').toBeLessThanOrEqual(1)
    // expand the examiner sections so their content is checked too
    for (const d of await page.locator('details').all()) await d.evaluate(e => { (e as HTMLDetailsElement).open = true })
    await page.waitForTimeout(600)
    const text = await page.locator('main').innerText()
    // no raw IPv4 addresses in visible text
    expect(text.match(IPV4)?.[0] ?? null, 'raw IP address in UI').toBeNull()
    // no "undefined"/"NaN" artefacts
    expect(text).not.toMatch(/\bundefined\b|\bNaN\b/)
    await page.screenshot({ path: `test-results/shots/${info.project.name}/${p.shot}.png`, fullPage: true })
    expect(errors).toEqual([])
  })
}

test('demo: run, reveal, investigate', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Run detection' }).click()
  await expect(page.getByRole('button', { name: 'Reveal the truth' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Reveal the truth' }).click()
  await expect(page.locator('.score-row')).toContainText('caught')
  await page.getByRole('button', { name: 'Investigate' }).first().click()
  await expect(page.getByText('Threat score over time')).toBeVisible({ timeout: 20_000 })
  await page.getByText('Full investigation details').click()
  await expect(page.getByText('Incident timeline')).toBeVisible()
  expect(errors).toEqual([])
})

test('results headline shows the leave-one-family-out numbers', async ({ page }) => {
  await page.goto('/results')
  await expect(page.locator('.headline .num-xl').first()).toHaveText(/^\d+\/\d+$/)
  await expect(page.getByText('The honest takeaway')).toBeVisible()
})

test('old links redirect to the three tabs', async ({ page }) => {
  for (const [from, to] of [['/how', '/'], ['/method', '/'], ['/model', '/'], ['/explore', '/demo'], ['/explorer', '/demo'], ['/research', '/results']]) {
    await page.goto(from)
    await expect(page).toHaveURL(new RegExp(`${to.replace('/', '\\/')}$`))
  }
})
