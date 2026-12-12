import { test, expect } from '@playwright/test'

test('overview preserves available metrics, retries failures and fits mobile', async ({
  page,
}) => {
  test.setTimeout(60000)
  const user = {
    id: 'admin-overview-test',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: [
      'UserManage',
      'ExpertApprove',
      'PayoutManage',
      'PricingManage',
    ],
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
  let failStats = false
  let statsCalls = 0
  let growthCalls = 0
  await page.route(/\/api\/v1\//, async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/billing/stats') || path.endsWith('/users/stats'))
      growthCalls++
    if (path.endsWith('/auth/refresh-token'))
      return route.fulfill({
        json: {
          success: true,
          data: { accessToken: 'test-token', expiresIn: 3600, user: backend },
        },
      })
    if (path.endsWith('/users/me'))
      return route.fulfill({ json: { success: true, data: backend } })
    if (path.endsWith('/experts/stats')) {
      statsCalls++
      await new Promise((resolve) => setTimeout(resolve, 600))
      if (!failStats)
        return route.fulfill({
          json: {
            success: true,
            data: {
              servingExperts: 82,
              suspendedExperts: 2,
              periods: [{ start: '2026-12-01', partial: true, newExperts: 7 }],
            },
          },
        })
    }
    return route.fulfill({
      status: 503,
      json: { success: false, message: 'Service unavailable' },
    })
  })
  await page.goto('/admin')
  await expect(
    page.getByRole('heading', { name: 'Tổng quan', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Đang cập nhật…', exact: true })
  ).toBeVisible()
  await expect(
    page.locator('main a[href="/admin/experts"]').filter({ hasText: '82' })
  ).toBeVisible()
  await expect(
    page.getByText(
      'Một số nguồn dữ liệu chưa tải được. Các số liệu đã tải vẫn được hiển thị.'
    )
  ).toBeVisible({ timeout: 30000 })
  await expect(
    page.getByText('Chưa tải được lịch thay đổi. Hãy thử làm mới.')
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/admin-overview-desktop.png',
    fullPage: true,
  })
  // The work panel keeps its space while loading and goes once no work is found; measure after that
  await expect(
    page.getByRole('heading', { name: 'Cần xử lý ngay', exact: true })
  ).toBeHidden()
  const requestsBeforeSwitch = growthCalls
  const growthTop = await page
    .getByRole('heading', { name: 'Tăng trưởng', exact: true })
    .evaluate((element) => element.getBoundingClientRect().top + window.scrollY)
  await page.getByRole('button', { name: 'Theo quý', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Theo quý', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Theo tháng', exact: true }).click()
  expect(growthCalls).toBe(requestsBeforeSwitch)
  expect(
    await page
      .getByRole('heading', { name: 'Tăng trưởng', exact: true })
      .evaluate(
        (element) => element.getBoundingClientRect().top + window.scrollY
      )
  ).toBe(growthTop)
  await expect(
    page.getByRole('button', { name: 'Theo tháng', exact: true })
  ).toHaveCSS('outline-style', 'none')
  failStats = true
  const previous = statsCalls
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  await expect.poll(() => statsCalls).toBeGreaterThan(previous)
  await expect(
    page.locator('main a[href="/admin/experts"]').filter({ hasText: '82' })
  ).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/admin-overview-mobile.png',
    fullPage: true,
  })
})
