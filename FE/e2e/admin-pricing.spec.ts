import { test, expect } from '@playwright/test'

test('pricing overview separates AI settings, range and service status', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'pricing-ui-test',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: ['UserManage', 'ExpertApprove', 'PricingManage'],
  }
  const backend = { ...user, userId: user.id, displayName: user.name }
  await page.addInitScript(
    (account) =>
      localStorage.setItem(
        'caps-auth',
        JSON.stringify({
          state: { user: account, isAuthenticated: true },
          version: 1,
        })
      ),
    user
  )
  await page.route(/\/api\/v1\//, (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } })
  )
  await page.route('**/api/v1/auth/refresh-token', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: { accessToken: 'test-token', expiresIn: 3600, user: backend },
      },
    })
  )
  await page.route('**/api/v1/users/me', (route) =>
    route.fulfill({ json: { success: true, data: backend } })
  )
  await page.route('**/api/v1/admin/experts/policy', (route) =>
    route.fulfill({
      json: {
        data: {
          settings: [
            { key: 'PricingMinFee', value: 500000 },
            { key: 'PricingMaxFee', value: 30000000 },
          ],
        },
      },
    })
  )
  await page.route('**/api/v1/experts/admin/platform-fees', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            serviceCode: 'review',
            serviceName: 'Xác minh bởi chuyên gia',
            percent: 40,
          },
        ],
      },
    })
  )
  await page.route('**/api/v1/admin/experts/managed', (route) =>
    route.fulfill({ json: { data: [] } })
  )
  let billing = {
    enabled: false,
    freeQuotaEnabled: true,
    initialFreeQuota: 10,
    chatCreditCost: 1000,
    draftCreditCost: 2000,
    updatedAt: null,
  }
  await page.route('**/api/v1/admin/ai-billing', async (route) => {
    if (route.request().method() !== 'GET') {
      await new Promise((resolve) => setTimeout(resolve, 700))
      billing = { ...billing, ...route.request().postDataJSON() }
    }
    return route.fulfill({ json: { data: billing } })
  })
  await page.goto('/admin/pricing')
  await expect(
    page.getByRole('heading', {
      name: 'Khung giá dịch vụ',
      exact: true,
      level: 1,
    })
  ).toBeVisible()
  await expect(page.getByRole('switch')).toHaveAttribute(
    'aria-checked',
    'false'
  )
  await expect(page.getByRole('checkbox')).toBeChecked()
  await expect(
    page.getByRole('cell', { name: '40%', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Lưu cấu hình', exact: true })
  ).toBeVisible()
  const saveButton = page.getByRole('button', {
    name: 'Lưu cấu hình',
    exact: true,
  })
  const before = await saveButton.boundingBox()
  await page.getByRole('spinbutton').nth(1).fill('1234')
  await page.getByRole('switch').click()
  await expect(page.getByRole('switch')).toHaveAttribute('aria-busy', 'true')
  await expect(saveButton).toHaveText('Lưu cấu hình')
  expect(await saveButton.boundingBox()).toEqual(before)
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('spinbutton').nth(1)).toHaveValue('1234')
  await expect(saveButton).toBeEnabled()
  await expect(page.getByRole('switch')).toHaveCSS('outline-style', 'none')
  await page.screenshot({
    path: 'test-results/admin-pricing-desktop.png',
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/admin-pricing-mobile.png',
    fullPage: true,
  })
})
