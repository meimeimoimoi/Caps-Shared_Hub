import { test, expect } from '@playwright/test'

test('disputes support row navigation, filters and review confirmation without submitting', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'ui-admin',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: ['UserManage', 'DisputeResolve'],
  }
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
  const backend = { ...user, userId: user.id, displayName: user.name }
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
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/admin/disputes')
  await expect(
    page.getByRole('heading', { name: 'Khiếu nại', exact: true })
  ).toBeVisible()
  const rows = page.locator('main table tbody tr')
  await expect(rows.first()).toBeVisible()
  await expect(page.locator('main table thead th')).toHaveCount(8)
  for (const index of [0, 1, 2, 3]) {
    const cell = rows.first().locator('td').nth(index)
    await expect.poll(() => cell.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  }

  await page.screenshot({
    path: 'test-results/disputes-list.png',
    fullPage: true,
  })
  await rows.first().locator('td').nth(1).click()
  await expect(page).toHaveURL(/\/admin\/disputes\/.+/)
  await expect(page.getByRole('radio').first()).toBeVisible()
  await page.getByRole('radio').first().check()
  await page
    .locator('form textarea')
    .first()
    .fill('Đã đối chiếu nội dung hồ sơ và chứng từ liên quan.')
  await page.locator('form button[type=submit]').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.screenshot({
    path: 'test-results/disputes-confirmation.png',
    fullPage: true,
  })
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Hủy', exact: true })
    .click()
  await page.screenshot({
    path: 'test-results/disputes-detail.png',
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/disputes-detail-mobile.png',
    fullPage: true,
  })
  await page.goto('/admin/disputes')
  await expect(rows.first()).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    )
    .toBe(true)
  await page
    .getByPlaceholder('Tìm mã hồ sơ, khách, chuyên gia')
    .fill('khong-co-du-lieu-ui')
  await expect(
    page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).last()
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Xóa bộ lọc', exact: true })
    .last()
    .click()
  await expect(rows.first()).toBeVisible()
  await page.screenshot({
    path: 'test-results/disputes-list-mobile.png',
    fullPage: true,
  })
})
