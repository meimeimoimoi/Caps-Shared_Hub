import { test, expect } from '@playwright/test'

test('payout and escrow views preserve guarded money actions and fit the viewport', async ({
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
            expertUserId: 'expert',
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
  await page.route('**/api/v1/admin/review-cases/disputes?*', (route) =>
    route.fulfill({ json: { success: true, data: [] } })
  )
  const stamp = (hours: number) =>
    new Date(Date.now() + hours * 3600000).toISOString()
  const caseId = (n: number) => `e6a00000-0000-4000-8000-00000000000${n}`
  const items = [1, 2, 3, 4].map((n) => ({
    id: `payout-${n}`,
    settlementId: `settlement-${n}`,
    reviewCaseId: caseId(n),
    payoutType: n === 3 ? 'USER_REFUND' : 'EXPERT_PAYOUT',
    recipientUserId: n === 3 ? 'client' : 'expert',
    amount: n === 3 ? 1250000 : 1500000,
    bankName: 'Vietcombank',
    accountLast4: '0123',
    holderName: n === 3 ? 'NGUYEN MINH ANH' : 'TRAN QUOC BAO',
    status: n === 4 ? 'SUCCEEDED' : 'PENDING',
    attemptCount: n === 4 ? 1 : 0,
    lastError: null,
    providerRef: null,
    createdAt: stamp(-240),
    completedAt: n === 4 ? stamp(-24) : null,
    transferableFrom: stamp(-48),
    dueAt: stamp(24),
    remindAt: stamp(12),
    attemptsExhausted: false,
    holdReason: n === 2 ? 'Cần đối chiếu thông tin trước khi chi trả.' : null,
    holdReviewBy: n === 2 ? stamp(72) : null,
    transferFee: n === 4 ? 5000 : null,
    history: [
      {
        status: 'PENDING',
        attemptNo: 0,
        accountLast4: '0123',
        actorUserId: null,
        note: 'Tạo lệnh sau khi hoàn tất hồ sơ.',
        at: stamp(-240),
      },
    ],
  }))
  let failList = true
  let channelAvailable = true
  let failSummary = false
  let writes = 0
  await page.route('**/api/v1/admin/billing/payouts?*', (route) => {
    if (failList)
      return route.fulfill({ status: 503, json: { message: 'Unavailable' } })
    const url = new URL(route.request().url())
    const filtered = items.filter(
      (p) =>
        (!url.searchParams.get('status') ||
          p.status === url.searchParams.get('status')) &&
        (!url.searchParams.get('payoutType') ||
          p.payoutType === url.searchParams.get('payoutType')) &&
        (!url.searchParams.get('recipientUserId') ||
          p.recipientUserId === url.searchParams.get('recipientUserId')) &&
        (!url.searchParams.get('minAmount') ||
          p.amount >= Number(url.searchParams.get('minAmount')))
    )
    return route.fulfill({
      json: {
        success: true,
        data: {
          items: filtered,
          total: filtered.length,
          page: 1,
          pageSize: 20,
        },
      },
    })
  })
  await page.route('**/api/v1/admin/billing/payouts/summary', (route) =>
    failSummary
      ? route.fulfill({ status: 503, json: { message: 'Unavailable' } })
      : route.fulfill({
          json: {
            success: true,
            data: {
              channelAvailable,
              balance: 50000000,
              summary: {
                overdue: 0,
                overdueAmount: 0,
                dueSoon: 0,
                ready: 0,
                waitingForAccount: 0,
                amountToSend: 0,
                heldPastReview: 0,
              },
            },
          },
        })
  )
  await page.route('**/api/v1/admin/billing/payouts/recipients', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          {
            recipientUserId: 'expert',
            payoutType: 'EXPERT_PAYOUT',
            holderName: 'TRAN QUOC BAO',
            email: 'expert@example.test',
            total: 3,
            unsent: 2,
          },
          {
            recipientUserId: 'client',
            payoutType: 'USER_REFUND',
            holderName: 'NGUYEN MINH ANH',
            email: 'client@example.test',
            total: 1,
            unsent: 1,
          },
        ],
      },
    })
  )
  await page.route('**/api/v1/admin/billing/payouts/*/manual', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          payoutId: 'payout-1',
          bankBin: '970436',
          bankName: 'Vietcombank',
          accountNumber: '000000000123',
          accountHolderName: 'TRAN QUOC BAO',
          amount: 1500000,
          description: 'THU NGHIEM UI',
        },
      },
    })
  )
  await page.route('**/api/v1/admin/billing/payouts/*/*', (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    writes++
    return route.fulfill({ status: 400, json: {} })
  })
  await page.route('**/api/v1/admin/billing/escrows?*', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          items: [1, 2].map((n) => ({
            id: `escrow-${n}`,
            reviewCaseId: caseId(n),
            userId: 'client',
            amount: 2500000,
            status: n === 1 ? 'HELD' : 'RELEASED',
            payoutStatus: n === 2 ? 'PENDING' : null,
            refundStatus: null,
            createdAt: stamp(-240),
            updatedAt: stamp(-24),
            transferredAt: null,
          })),
          total: 2,
        },
      },
    })
  )
  await page.route('**/api/v1/admin/review-cases/parties?*', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [1, 2].map((n) => ({
          reviewCaseId: caseId(n),
          requesterEmail: 'client@example.test',
          expertProfileId: 'profile',
          status: 'COMPLETED',
          nextDeadline: null,
        })),
      },
    })
  )
  await page.route('**/api/v1/marketplace/experts/profile', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          expertId: 'profile',
          displayName: 'Trần Quốc Bảo',
          fields: [],
          services: [],
          freeSlots: 2,
        },
      },
    })
  )
  await page.setViewportSize({ width: 1536, height: 1000 })
  await page.goto('/admin/escrow')
  await expect(
    page.getByRole('heading', { name: 'Hoàn tiền và chi trả', exact: true })
  ).toBeVisible()
  await expect(page.locator('main').getByRole('alert').first()).toBeVisible()
  failList = false
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  const rows = page.locator('main table tbody tr')
  await expect(rows).toHaveCount(4)
  await expect(page.locator('main table th')).toHaveCount(6)
  await expect
    .poll(() =>
      page
        .locator('main table')
        .locator('..')
        .evaluate((element) => element.scrollWidth <= element.clientWidth)
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/payouts-list.png',
    fullPage: true,
  })
  await page.getByText('Bộ lọc nâng cao', { exact: true }).click()
  await page
    .getByRole('spinbutton', { name: 'Từ số tiền', exact: true })
    .fill('9999999')
  await expect(
    page.getByText('Không có lệnh chi phù hợp với bộ lọc', { exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click()
  await expect(rows).toHaveCount(4)
  await page.getByText('Bộ lọc nâng cao', { exact: true }).click()
  await rows.first().locator('td').nth(1).click()
  await expect(
    page.getByRole('heading', { name: 'Thao tác xử lý', exact: true })
  ).toBeVisible()
  await expect(page.getByText('Trần Quốc Bảo', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Chuyển khoản', exact: true }).click()
  await expect(
    page
      .getByRole('dialog')
      .getByRole('heading', { name: 'Xác nhận chuyển tiền' })
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/payout-transfer-confirmation.png',
    fullPage: true,
  })
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Hủy', exact: true })
    .click()
  await page.screenshot({
    path: 'test-results/payout-detail.png',
    fullPage: true,
  })
  failSummary = true
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  await expect(
    page.getByText('Chưa tải được cấu hình chuyển tiền. Làm mới để thử lại.', {
      exact: true,
    })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Chuyển khoản', exact: true })
  ).toHaveCount(0)
  failSummary = false
  channelAvailable = false
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  await page
    .getByRole('button', { name: 'Xác nhận đã chuyển', exact: true })
    .click()
  await page
    .getByLabel('Mã giao dịch ngân hàng', { exact: true })
    .fill('UI-ONLY')
  await page.getByLabel(/Nhập lại số tiền đã chuyển/).fill('1')
  await expect(
    page.getByText('Số tiền nhập lại không khớp với lệnh chi.', { exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Xác nhận đã chuyển', exact: true })
  ).toBeDisabled()
  await page.getByLabel(/Nhập lại số tiền đã chuyển/).fill('1500000')
  await expect(
    page.getByRole('button', { name: 'Xác nhận đã chuyển', exact: true })
  ).toBeEnabled()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/payout-manual-mobile.png',
    fullPage: true,
  })
  await page.getByRole('button', { name: 'Hủy', exact: true }).click()
  await page
    .getByRole('button', { name: 'Xem thông tin chuyển khoản', exact: true })
    .click()
  await expect(page.getByRole('img', { name: /VietQR/ })).toBeVisible()
  await page.getByRole('button', { name: 'Hủy', exact: true }).click()
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click()
  await expect(rows).toHaveCount(4)
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    )
    .toBe(true)
  await expect
    .poll(() =>
      rows
        .first()
        .getByRole('button', { name: 'Xem chi tiết', exact: true })
        .evaluate(
          (element) => element.getBoundingClientRect().right <= innerWidth
        )
    )
    .toBe(true)
  await page.setViewportSize({ width: 1536, height: 1000 })
  // The escrow view is a sidebar link since the admin navigation moved its tabs there
  await page.getByRole('link', { name: 'Tiền ký quỹ', exact: true }).click()
  await expect(rows).toHaveCount(2)
  await page.screenshot({
    path: 'test-results/escrow-list.png',
    fullPage: true,
  })
  await rows.first().locator('td').nth(1).click()
  await expect(
    page.getByRole('heading', { name: /Tiền ký quỹ · RC-/ })
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/escrow-detail.png',
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/escrow-detail-mobile.png',
    fullPage: true,
  })
  await page.getByRole('button', { name: 'Xem lệnh chi', exact: true }).click()
  await expect(rows).toHaveCount(4)
  expect(writes).toBe(0)
})
