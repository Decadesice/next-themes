import { expect, test } from '@playwright/test'
import { checkStoredTheme, makeBrowserContext } from './util'

test.describe('stored theme classes', () => {
  for (const { stored, expected } of [
    { stored: 'dark', expected: 'dark' },
    { stored: 'dark light', expected: 'light' }
  ]) {
    test(`applies ${expected} before hydration for "${stored}"`, async ({ browser, baseURL }) => {
      const context = await makeBrowserContext(browser, {
        baseURL,
        colorScheme: 'light',
        localStorage: [{ name: 'theme', value: stored }]
      })
      const page = await context.newPage()
      let resume: () => void
      const gate = new Promise<void>(resolve => {
        resume = resolve
      })

      // Keep the inline theme script active while holding back the React bundles.
      await page.route('**/*', async route => {
        if (route.request().resourceType() === 'script') await gate
        await route.continue()
      })

      try {
        await page.goto('/', { waitUntil: 'commit' })
        const selector = page.locator('[data-test-id="theme-selector"]')
        await expect(selector).toBeVisible()
        await expect(selector.locator('option[value="dark"]')).toHaveCount(0)
        await expect(page.locator('html')).toHaveClass(expected)
        await expect(page.locator('html')).toHaveAttribute('data-theme', expected)
        await checkStoredTheme(page, stored)

        resume!()
        await expect(selector.locator('option[value="dark"]')).toHaveCount(1)
        await expect(selector).toHaveValue(stored === 'dark' ? 'dark' : 'system')
        await expect(page.locator('html')).toHaveClass(expected)
        await checkStoredTheme(page, stored)
      } finally {
        resume!()
        await context.close()
      }
    })
  }

  test('recovers after another tab stores an invalid class', async ({ browser, baseURL }) => {
    const context = await makeBrowserContext(browser, {
      baseURL,
      colorScheme: 'light',
      localStorage: [{ name: 'theme', value: 'dark' }]
    })

    try {
      const reader = await context.newPage()
      const writer = await context.newPage()
      const errors: Error[] = []
      reader.on('pageerror', error => errors.push(error))
      await Promise.all([reader.goto('/'), writer.goto('/')])
      const selector = reader.locator('[data-test-id="theme-selector"]')
      await expect(selector).toHaveValue('dark')

      await writer.evaluate(() => localStorage.setItem('theme', 'dark light'))
      await expect(selector).toHaveValue('system')
      await expect(reader.locator('html')).toHaveClass('light')
      await checkStoredTheme(reader, 'dark light')

      await writer.evaluate(() => localStorage.setItem('theme', 'dark'))
      await expect(selector).toHaveValue('dark')
      await expect(reader.locator('html')).toHaveClass('dark')
      await checkStoredTheme(reader, 'dark')
      expect(errors).toEqual([])
    } finally {
      await context.close()
    }
  })
})
