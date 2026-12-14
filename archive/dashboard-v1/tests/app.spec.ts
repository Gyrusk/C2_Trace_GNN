import { expect, test, type Page } from '@playwright/test'

const PAGES = [
  { path: '/', heading: 'C2-TRACE' },
  { path: '/demo', heading: 'Find the infected machine' },
  { path: '/how', heading: 'How it works' },
  { path: '/explorer', heading: 'Traffic Explorer' },
  { path: '/model', heading: 'Model' },
  { path: '/results', heading: 'Results' },
  { path: '/research', heading: 'Research' },
]
const IPV4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/

function watchErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !/WebGL|GPU stall|favicon/i.test(m.text())) errors.push(m.text()) })
  page.on('request', r => { const u = new URL(r.url()); if (!['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol.startsWith('http')) errors.push(`external request: ${r.url()}`) })
  return errors
}

for (const p of PAGES) {
  test(`page ${p.path} renders without errors`, async ({ page }, info) => {
    const errors = watchErrors(page)
    await page.goto(p.path)
    await expect(page.getByRole('heading', { level: 1, name: p.heading, exact: true })).toBeVisible()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(800)
    // no horizontal page overflow
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, 'horizontal overflow (px)').toBeLessThanOrEqual(1)
    // no raw IPv4 addresses in visible text
    const text = await page.locator('main').innerText()
    expect(text.match(IPV4)?.[0] ?? null, 'raw IP address in UI').toBeNull()
    // no "undefined"/"NaN" artefacts
    expect(text).not.toMatch(/\bundefined\b|\bNaN\b/)
    await page.screenshot({ path: `test-results/shots/${info.project.name}${p.path === '/' ? '/overview' : p.path}.png`, fullPage: true })
    expect(errors).toEqual([])
  })
}

test('demo run and reveal flow', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/demo')
  await page.getByRole('button', { name: 'Run detection' }).click()
  await expect(page.getByRole('button', { name: 'Reveal ground truth' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Reveal ground truth' }).click()
  await expect(page.getByText('Model comparison on this case')).toBeVisible()
  expect(errors).toEqual([])
})

test('explorer investigation drawer', async ({ page }) => {
  await page.goto('/explorer')
  const first = page.locator('table.t tbody tr.click').first()
  await first.click()
  await page.getByRole('button', { name: 'Open investigation' }).click()
  await expect(page.getByText('Incident timeline')).toBeVisible({ timeout: 20_000 })
})
