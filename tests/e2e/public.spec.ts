import { expect, test, type Page } from '@playwright/test'

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
}

async function setLanguage(page: Page, lang: 'ar' | 'fr' | 'en') {
  await page.addInitScript((l) => window.localStorage.setItem('mds-erp.language', l), lang)
}

test.describe('public site', () => {
  test('home page renders in French by default', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveTitle(/MDS ERP Production/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Comptabilité intelligente. Contrôle total.')
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr')
    await noHorizontalOverflow(page)
  })

  test('Arabic switches the document to right-to-left', async ({ page }) => {
    await setLanguage(page, 'ar')
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('محاسبة ذكية. تحكم كامل.')
    await noHorizontalOverflow(page)
  })

  test('language switcher changes language at runtime', async ({ page, isMobile }) => {
    test.skip(isMobile, 'switcher is exercised on desktop; mobile uses the same component')
    await page.goto('/')
    await page.getByRole('button', { name: 'Langue' }).click()
    await page.getByRole('menuitemradio', { name: 'English' }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Smart Accounting. Complete Control.')
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  })

  test('pricing is clearly marked provisional', async ({ page }) => {
    await setLanguage(page, 'en')
    await page.goto('/pricing')
    await expect(page.getByText(/Provisional prices for information only/)).toBeVisible()
    await expect(page.getByRole('heading', { level: 3 })).toHaveCount(4)
    await noHorizontalOverflow(page)
  })

  for (const path of ['/privacy', '/terms']) {
    test(`${path} is labelled as a draft`, async ({ page }) => {
      await setLanguage(page, 'en')
      await page.goto(path)
      await expect(page.getByText('Draft document')).toBeVisible()
    })
  }

  for (const path of ['/features', '/solutions', '/industries', '/about', '/contact', '/faq', '/help']) {
    test(`${path} renders without layout overflow`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await noHorizontalOverflow(page)
    })
  }

  test('unknown routes show a not-found page', async ({ page }) => {
    await setLanguage(page, 'en')
    await page.goto('/does-not-exist')
    await expect(page.getByText('Page not found')).toBeVisible()
  })
})

test.describe('application without a configured backend', () => {
  test('the workspace refuses to run without Supabase (no fake login)', async ({ page }) => {
    test.skip(Boolean(process.env.VITE_SUPABASE_URL), 'a backend is configured for this run')
    await setLanguage(page, 'en')
    await page.goto('/app')
    await expect(page.getByText('Backend not configured')).toBeVisible()
  })
})
