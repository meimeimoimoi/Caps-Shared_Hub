import { test, expect, type Page } from '@playwright/test'

const at = '2026-12-20T03:00:00Z'
const id = (n: number) => `0000000${n}-0000-0000-0000-00000000000${n}`
const reviewCase = (n: number, status: string) => ({
  id: id(n),
  status,
  citations: [],
  documentId: 'd1',
  sourceVersionId: 'v1',
  expertProfileId: 'e1',
  requesterUserId: 'client',
  serviceCode: 'HUMAN_VERIFICATION',
  fee: 550000,
  turnaroundHours: 24,
  problemDescription: `Hồ sơ số ${n}`,
  paymentDeadline: null,
  responseDeadline: null,
  deliveryDeadline: null,
  acceptanceDeadline: null,
  settlement: null,
  infoRequests: [],
  createdAt: at,
  updatedAt: at,
})
const refund = (n: number, over: object = {}) => ({
  id: `p${n}`,
  reviewCaseId: id(n),
  amount: 550000,
  bankName: null,
  accountLast4: null,
  status: 'PENDING',
  isHeld: false,
  attemptsExhausted: false,
  createdAt: at,
  transferableFrom: at,
  completedAt: null,
  dueAt: null,
  ...over,
})
const account = (last4: string, over: object = {}) => ({
  id: last4,
  bankBin: '970436',
  bankName: 'Vietcombank',
  accountLast4: last4,
  accountHolderName: 'KHACH TEST',
  isDefault: false,
  status: 'VERIFIED',
  rejectionReason: null,
  createdAt: at,
  ...over,
})

async function open(page: Page, accounts: object[], refunds: object[]) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'client',
    name: 'Khách',
    email: 'client@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['CUSTOMER'],
    permissions: [],
  }
  const backend = { ...user, userId: user.id, displayName: user.name }
  await page.addInitScript(
    (value) =>
      localStorage.setItem(
        'caps-auth',
        JSON.stringify({
          state: { user: value, isAuthenticated: true },
          version: 1,
        })
      ),
    user
  )
  await page.route(/\/api\/v1\//, (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } })
  )
  const answer = (url: string, data: unknown) =>
    page.route(url, (route) => route.fulfill({ json: { success: true, data } }))
  await answer('**/api/v1/auth/refresh-token', {
    accessToken: 'test-token',
    expiresIn: 3600,
    user: backend,
  })
  await answer('**/api/v1/users/me', backend)
  await answer('**/api/v1/review-cases', [
    reviewCase(5, 'IN_REVIEW'),
    reviewCase(6, 'IN_REVIEW'),
  ])
  await answer('**/api/v1/billing/bank-accounts', accounts)
  await answer('**/api/v1/billing/payouts?*', {
    items: refunds,
    page: 1,
    pageSize: 10,
    total: refunds.length,
    paidAmount: 700000,
    unsentAmount: 1650000,
  })
  await page.goto('/wallet')
}
const waiting = 'Khoản hoàn đang chờ tài khoản nhận tiền'
const sent = refund(3, {
  status: 'SUCCEEDED',
  completedAt: at,
  bankName: 'Vietcombank',
  accountLast4: '4314',
  bankRef: 'FT26354018',
})

test('a rejected default account blocks refunds and the alert opens its form', async ({
  page,
}) => {
  await open(
    page,
    [
      account('8981', {
        isDefault: true,
        status: 'REJECTED',
        rejectionReason: 'Tên chủ tài khoản không khớp',
      }),
      account('4314'),
    ],
    [
      // Copied the account before staff rejected it
      refund(1, { bankName: 'Vietcombank', accountLast4: '8981' }),
      refund(2, {
        bankName: 'Vietcombank',
        accountLast4: '4314',
        dueAt: '2026-12-28T03:00:00Z',
      }),
      sent,
    ]
  )
  await expect(page.getByText(waiting)).toBeVisible()
  const total = (label: string) =>
    page.locator('dl > div').filter({ hasText: label })
  await expect(total('Đang giữ hộ')).toContainText('1.100.000')
  await expect(total('Chờ hoàn cho bạn')).toContainText('1.650.000')
  await expect(total('Đã hoàn')).toContainText('700.000')

  const rows = page.getByRole('tabpanel').getByRole('row')
  await expect(rows.nth(1)).toContainText('Chờ tài khoản nhận tiền')
  await expect(rows.nth(2)).toContainText('Trước 28/12/2026')
  await expect(rows.nth(3)).toContainText('20/12/2026, mã giao dịch FT26354018')

  await page.getByRole('tab', { name: 'Khoản hoàn 3' }).press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Phí đã trả 2' })).toBeFocused()
  await expect(rows.nth(1)).toContainText('Hồ sơ số')

  await page.getByRole('button', { name: 'Sửa tài khoản', exact: true }).click()
  await expect(
    page.getByRole('dialog', { name: 'Chỉnh sửa tài khoản nhận tiền' })
  ).toBeVisible()
})

test('without an account the alert offers to add one', async ({ page }) => {
  await open(page, [], [refund(1)])
  await expect(page.getByText(waiting)).toBeVisible()
  await page
    .getByRole('status')
    .getByRole('button', { name: 'Thêm tài khoản' })
    .click()
  await expect(
    page.getByRole('dialog', { name: 'Thêm tài khoản nhận tiền' })
  ).toBeVisible()
})

test('no alert while staff still check the default account', async ({
  page,
}) => {
  await open(
    page,
    [account('8981', { isDefault: true, status: 'UNVERIFIED' })],
    [refund(1), sent]
  )
  await expect(page.getByText('Đang xử lý')).toBeVisible()
  await expect(page.getByText(waiting)).toHaveCount(0)
})
