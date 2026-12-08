import { test, expect } from '@playwright/test'

test('platform fee forms keep review-before-save and stable floating controls', async ({
  page,
}) => {
  const user = {
    id: 'fee-ui-test',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: ['UserManage', 'PricingManage'],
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
  await page.route('**/api/v1/experts/admin/platform-fees', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          {
            serviceCode: 'review',
            serviceName: 'Xác minh bởi chuyên gia',
            percent: 40,
            late: {
              penaltyHours: 24,
              penaltyPercent: 20,
              cancelHours: 24,
              noDeliveryRefundPercent: 100,
            },
            noResponse: { days: 3, refundPercent: 0, expertPercent: 60 },
            effectiveFrom: '2026-11-21',
            pending: null,
            earliestEffectiveOn: '2099-01-01',
            noticeDays: 7,
            maxPercent: 50,
          },
        ],
      },
    })
  )
  await page.goto('/admin/platform-fees')
  await expect(
    page.getByRole('heading', { name: 'Phí nền tảng', exact: true, level: 1 })
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /^Sửa phí/ })).toBeVisible()
  await page.screenshot({
    path: 'test-results/platform-fees-page.png',
    fullPage: true,
  })
  for (const [button, name] of [
    ['Sửa phí', 'percent'],
    ['Sửa giao trễ', 'late'],
    ['Sửa khách không trả lời', 'silence'],
  ]) {
    await page.getByRole('button', { name: new RegExp(`^${button}`) }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveCSS('opacity', '1')
    await expect(
      dialog.locator('details:has(#fee-preview)')
    ).not.toHaveAttribute('open', '')
    await page.screenshot({
      path: `test-results/platform-fees-${name}-modal.png`,
    })
    if (name === 'percent') {
      await dialog.locator('#fee-percent').fill('35')
      await dialog
        .locator('#fee-reason')
        .fill('Điều chỉnh phí theo chính sách mới')
      await expect(
        dialog.getByRole('button', { name: 'Xem lại', exact: true })
      ).toBeEnabled()
      await dialog.getByRole('button', { name: 'Xem lại', exact: true }).click()
      await expect(
        dialog.getByRole('button', { name: /Xác nhận/ })
      ).toBeVisible()
      await page.reload()
    } else {
      await dialog.getByRole('button', { name: 'Hủy', exact: true }).click()
      await expect(dialog).not.toBeVisible()
    }
  }
})
