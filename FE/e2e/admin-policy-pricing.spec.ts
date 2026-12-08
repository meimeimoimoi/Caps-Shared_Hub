import { test, expect } from '@playwright/test'

test('expert policy and pricing stay readable and preserve review guards', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'billing-admin',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: [
      'UserManage',
      'DisputeResolve',
      'PayoutManage',
      'BillingManage',
      'ExpertApprove',
      'PricingManage',
    ],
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
  await page.route('**/api/v1/admin/users?*', (route) =>
    route.fulfill({
      json: {
        data: {
          total: 2,
          items: [
            {
              id: 'client',
              fullName: 'Nguyễn Minh Anh',
              email: 'client@example.test',
              roles: ['USER'],
              status: 'ACTIVE',
              createdAt: '2026-12-01',
              lastSignInAt: null,
            },
            {
              id: 'expert',
              fullName: 'Trần Quốc Bảo',
              email: 'expert@example.test',
              roles: ['EXPERT'],
              status: 'ACTIVE',
              createdAt: '2026-12-01',
              lastSignInAt: null,
            },
          ],
        },
      },
    })
  )
  await page.route('**/api/v1/admin/experts/managed', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          {
            id: 'expert-service',
            expertUserId: 'expert',
            history: [],
            fields: [],
            acceptingRequests: true,
            serviceName: 'Xác minh bởi chuyên gia',
            fee: 1000000,
            displayName: 'Trần Quốc Bảo',
            email: 'expert@example.test',
            status: 'ACTIVE',
            accountStatus: 'ACTIVE',
            violationPoints: 0,
          },
        ],
      },
    })
  )
  let writes = 0
  const values = {
    MinYearsExperience: 5,
    MaxInformationRequests: 2,
    ReviewClaimHours: 72,
    ReviewSlaDays: 7,
    FinalApprovalDays: 3,
    ReapplyNotEligibleDays: 30,
    ReapplyCompetencyFailDays: 90,
    PricingMinFee: 500000,
    PricingMaxFee: 30000000,
    PriceChangeWarningPercent: 50,
    PlatformFeeNoticeDays: 7,
  }
  await page.route('**/api/v1/admin/experts/policy', (route) => {
    if (route.request().method() !== 'GET') {
      writes++
      return route.fulfill({ status: 400, json: { message: 'Blocked' } })
    }
    return route.fulfill({
      json: {
        success: true,
        data: {
          settings: Object.entries(values).map(([key, value]) => ({
            key,
            value,
            defaultValue: value,
            minValue: 0,
            maxValue: 100000000,
            updatedAt: null,
            updatedByUserId: null,
          })),
        },
      },
    })
  })
  await page.route('**/api/v1/admin/experts/policy/history', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          {
            id: 'history',
            key: 'MinYearsExperience',
            oldValue: 4,
            newValue: 5,
            reason: 'Điều chỉnh tiêu chí kinh nghiệm',
            changedByUserId: 'billing-admin',
            changedAt: '2026-12-07T12:00:00Z',
          },
        ],
      },
    })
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
          },
        ],
      },
    })
  )
  await page.route('**/api/v1/admin/ai-billing', (route) =>
    route.fulfill({
      json: {
        data: {
          enabled: true,
          freeQuotaEnabled: true,
          initialFreeQuota: 10,
          chatCreditCost: 1000,
          draftCreditCost: 2000,
          updatedAt: null,
        },
      },
    })
  )
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/admin/experts/policy')
  await expect(
    page.getByRole('textbox', {
      name: 'Số năm kinh nghiệm tối thiểu',
      exact: true,
    })
  ).toBeVisible()
  await expect(
    page.getByRole('columnheader', { name: 'Sửa lần cuối', exact: true })
  ).toHaveCount(0)
  await page
    .getByRole('textbox', { name: 'Số năm kinh nghiệm tối thiểu', exact: true })
    .fill('6')
  await page
    .getByRole('button', { name: 'Xem lại và lưu', exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(
    dialog.getByRole('button', { name: 'Xác nhận lưu', exact: true })
  ).toBeDisabled()
  await dialog.getByRole('textbox').fill('Điều chỉnh theo chính sách mới')
  await expect(
    dialog.getByRole('button', { name: 'Xác nhận lưu', exact: true })
  ).toBeEnabled()
  await dialog.getByRole('button', { name: 'Hủy', exact: true }).click()
  await page.getByRole('button', { name: 'Bỏ chỉnh sửa', exact: true }).click()
  await page.screenshot({
    path: 'test-results/expert-policy-desktop.png',
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBeTruthy()
  await page.screenshot({
    path: 'test-results/expert-policy-mobile.png',
    fullPage: true,
  })
  await page.goto('/admin/pricing')
  await expect(page.getByText('Giá tối thiểu', { exact: true })).toBeVisible()
  await expect(page.getByText('Giá tối đa', { exact: true })).toBeVisible()
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBeTruthy()
  await page.screenshot({
    path: 'test-results/pricing-mobile.png',
    fullPage: true,
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.screenshot({
    path: 'test-results/pricing-desktop.png',
    fullPage: true,
  })
  expect(writes).toBe(0)
})
