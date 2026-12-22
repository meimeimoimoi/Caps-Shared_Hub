import { test, expect, type Page } from '@playwright/test'

const id = '00000000-0000-0000-0000-000000000003'
const at = (hours: number) =>
  new Date(Date.now() + hours * 3_600_000).toISOString()
const ok = (data: unknown) => ({ json: { success: true, data } })

/** Signs in as one role; any endpoint a test does not serve is down. */
async function signIn(page: Page, role: 'client' | 'expert' | 'admin') {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const admin = role === 'admin'
  const user = {
    id: role,
    name: role,
    email: `${role}@example.test`,
    status: 'ACTIVE',
    emailVerified: true,
    roles: [admin ? 'SYSTEM_ADMIN' : 'CUSTOMER'],
    permissions: admin ? ['UserManage', 'DisputeResolve', 'PayoutManage'] : [],
  }
  const backend = { ...user, userId: role, displayName: role }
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
    route.fulfill(
      ok({ accessToken: 'test-token', expiresIn: 3600, user: backend })
    )
  )
  await page.route('**/api/v1/users/me', (route) => route.fulfill(ok(backend)))
  await page.route('**/api/v1/experts/me/context', (route) =>
    route.fulfill(
      ok({
        expertId: 'e1',
        displayName: 'Expert',
        email: user.email,
        accountStatus: 'ACTIVE',
        stage: role === 'expert' ? 'ACTIVE' : 'NONE',
        applicationStatus: role === 'expert' ? 'APPROVED' : null,
        portalAccess: {
          allowed: role === 'expert',
          reason: null,
          capabilities: role === 'expert' ? ['cases.work'] : [],
        },
        generatedAt: '2026-12-01T00:00:00Z',
        version: '1',
        services: [],
      })
    )
  )
  await page.setViewportSize({ width: 1440, height: 900 })
}

const review = {
  id: 'review',
  status: 'OPEN',
  byClient: true,
  reason: 'Tôi đã gửi giấy tờ qua khung chat',
  requestedAt: at(-1),
  decideBy: at(48),
  decisionNote: null,
  decidedAt: null,
}

for (const [role, status, url] of [
  ['client', 'TERMINATED', `/cases/${id}`],
  ['expert', 'DELIVERY_OVERDUE', `/expert/cases/${id}`],
] as const)
  test(`the ${role} asks an admin to look at an automatic ending again`, async ({
    page,
  }) => {
    await signIn(page, role)
    const shown = {
      id,
      status,
      result: null,
      reviewSummary: null,
      cannotVerifyReason: null,
      citations: [],
      sourceContent: null,
      sourceFileName: 'to-khai.pdf',
      revisedContent: null,
      documentId: 'd1',
      sourceVersionId: 'v1',
      expertProfileId: 'e1',
      requesterUserId: 'client',
      serviceCode: 'HUMAN_VERIFICATION',
      fee: 500000,
      turnaroundHours: 24,
      problemDescription: 'Kiểm tra tờ khai giúp tôi',
      expectedOutcome: null,
      paymentDeadline: at(-90),
      responseDeadline: at(-80),
      deliveryDeadline: at(-26),
      acceptanceDeadline: null,
      paidAt: at(-90),
      acceptedAt: at(-80),
      deliveredAt: null,
      settlement: null,
      infoRequests: [],
      agreedContractVersion: '1.3',
      fixAvailable: false,
      fixRequest: null,
      createdAt: at(-91),
      updatedAt: at(-2),
    }
    await page.route('**/api/v1/review-cases', (r) => r.fulfill(ok([shown])))
    await page.route(`**/api/v1/review-cases/${id}`, (r) =>
      r.fulfill(ok(shown))
    )
    const mine = { ...review, byClient: role === 'client' }
    let asked: unknown = null
    await page.route(/\/review-cases\/[^/]+\/outcome-review$/, (route) => {
      if (route.request().method() === 'POST') {
        asked = route.request().postDataJSON()
        return route.fulfill(ok(mine))
      }
      return route.fulfill(
        ok(
          asked
            ? { askUntil: null, review: mine }
            : { askUntil: at(20), review: null }
        )
      )
    })
    await page.goto(url)

    const box = page.locator('#case-outcome-review')
    await box.getByRole('button', { name: 'Yêu cầu xem lại' }).click()
    await box.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).click()
    await expect(box.getByText('Nhập nội dung trước khi gửi.')).toBeVisible()
    expect(asked).toBeNull()
    await box.getByRole('textbox').fill(mine.reason)
    await page.screenshot({
      path: `test-results/outcome-${role}.png`,
      fullPage: true,
    })
    await box.getByRole('button', { name: 'Gửi yêu cầu', exact: true }).click()

    await expect(box.getByText('Chờ quản trị viên')).toBeVisible()
    await expect(
      box.getByRole('button', { name: 'Yêu cầu xem lại' })
    ).toHaveCount(0)
    expect(asked).toEqual({ reason: mine.reason })
  })

test('the admin decides with a split and a reason', async ({ page }) => {
  await signIn(page, 'admin')
  const current = {
    row: 'CURRENT',
    clientRefund: 0,
    platformFee: 200000,
    expertAmount: 300000,
  }
  const full = {
    row: 'NO_DELIVERY',
    clientRefund: 500000,
    platformFee: 0,
    expertAmount: 0,
  }
  let decided: unknown = null
  const row = () => ({
    reviewCaseId: id,
    caseStatus: 'TERMINATED',
    requesterEmail: 'client@example.test',
    expertUserId: 'expert',
    fee: 500000,
    splits: decided ? [{ ...full, row: 'CURRENT' }] : [current, full],
    review: decided
      ? {
          ...review,
          status: 'CHANGED',
          decisionNote: 'Khách đã gửi đủ',
          decidedAt: at(0),
        }
      : review,
  })
  await page.route('**/admin/review-cases/outcome-reviews?*', (route) =>
    route.fulfill(ok([row()]))
  )
  await page.route('**/admin/review-cases/*/outcome-review', (route) =>
    route.fulfill(ok(row()))
  )
  await page.route('**/outcome-review/decision', (route) => {
    decided = route.request().postDataJSON()
    return route.fulfill(ok(row()))
  })
  await page.goto('/admin/outcome-reviews')
  await page.locator(`a[href="/admin/outcome-reviews/${id}"]`).click()

  const submit = page.getByRole('button', { name: 'Xác nhận quyết định' })
  await submit.click()
  await expect(page.getByText('Chọn một quyết định.')).toBeVisible()
  await page.getByRole('radio', { name: /Chia như không giao kết quả/ }).check()
  await submit.click()
  await expect(page.getByText('Nhập nội dung trước khi gửi.')).toBeVisible()
  expect(decided).toBeNull()
  await page.screenshot({
    path: 'test-results/outcome-admin.png',
    fullPage: true,
  })
  await page.getByLabel(/^Lý do quyết định/).fill('Khách đã gửi đủ')
  await submit.click()

  await expect(page.getByText('Đã thay đổi kết quả')).toBeVisible()
  expect(decided).toEqual({ split: 'NO_DELIVERY', note: 'Khách đã gửi đủ' })
})

test('a payout is held past 30 days only on a ground, and never sent while under review', async ({
  page,
}) => {
  await signIn(page, 'admin')
  const payout = (n: number, more: object) => ({
    id: `payout-${n}`,
    settlementId: `settlement-${n}`,
    reviewCaseId: `e6a00000-0000-4000-8000-00000000000${n}`,
    payoutType: 'EXPERT_PAYOUT',
    recipientUserId: 'expert',
    amount: 300000,
    bankName: 'Vietcombank',
    accountLast4: '0123',
    holderName: 'TRAN QUOC BAO',
    status: 'PENDING',
    attemptCount: 0,
    lastError: null,
    providerRef: null,
    createdAt: at(-900),
    completedAt: null,
    transferableFrom: at(-700),
    dueAt: at(24),
    remindAt: at(12),
    attemptsExhausted: false,
    holdReason: null,
    holdReviewBy: null,
    transferFee: null,
    history: [],
    ...more,
  })
  const items = [
    payout(1, {
      holdReason: 'Khách yêu cầu bồi thường',
      holdReviewBy: at(-1),
      holdDaysLeft: 0,
    }),
    payout(2, { underReview: true, holdDaysLeft: 30 }),
  ]
  await page.route('**/admin/billing/payouts?*', (route) =>
    route.fulfill(ok({ items, total: 2, page: 1, pageSize: 20 }))
  )
  let held: unknown = null
  await page.route('**/admin/billing/payouts/*/hold', (route) => {
    held = route.request().postDataJSON()
    return route.fulfill(ok({}))
  })
  await page.goto('/admin/escrow')
  const rows = page.locator('main table tbody tr')

  await rows.nth(1).locator('td').nth(1).click()
  await expect(
    page.getByRole('link', { name: 'Mở yêu cầu xem lại' })
  ).toHaveAttribute('href', `/admin/outcome-reviews/${items[1].reviewCaseId}`)
  await expect(page.getByRole('button', { name: /^Chuyển khoản/ })).toHaveCount(
    0
  )
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click()

  await rows.nth(0).locator('td').nth(1).click()
  await page.getByRole('button', { name: 'Giữ tiếp', exact: true }).click()
  await expect(page.getByText(/đã giữ đủ 30 ngày/)).toBeVisible()
  await page.getByLabel('Lý do tạm giữ').fill('Tòa án đã thụ lý vụ việc')
  const submit = page.getByRole('button', { name: 'Xác nhận tạm giữ' })
  await expect(submit).toBeDisabled()
  await page
    .getByLabel('Căn cứ giữ quá 30 ngày')
    .selectOption('AUTHORITY_REQUEST')
  await page.screenshot({
    path: 'test-results/payout-long-hold.png',
    fullPage: true,
  })
  await submit.click()
  await expect
    .poll(() => held)
    .toEqual({
      reason: 'Tòa án đã thụ lý vụ việc',
      reviewDays: 7,
      ground: 'AUTHORITY_REQUEST',
    })
})

test('the admin closes the case of a locked expert with a full refund', async ({
  page,
}) => {
  await signIn(page, 'admin')
  await page.route('**/admin/review-cases/reports?*', (route) =>
    route.fulfill(
      ok([
        {
          id: 'report',
          reviewCaseId: id,
          expertUserId: 'expert',
          reporterUserId: '00000000-0000-0000-0000-000000000000',
          reason: 'Hệ thống: tài khoản chuyên gia bị khóa khi đang làm hồ sơ.',
          createdAt: at(-1),
          closedBy: null,
          closedAt: null,
          outcome: null,
          canRefundCase: true,
        },
      ])
    )
  )
  const sent: unknown[] = []
  await page.route('**/admin/review-cases/*/report/*', (route) => {
    sent.push([
      route.request().url().split('/').pop(),
      route.request().postDataJSON(),
    ])
    return route.fulfill(ok({}))
  })
  await page.goto('/admin/expert-reports?report=report')
  await page
    .locator('main form textarea')
    .fill('Tài khoản bị khóa, chuyên gia không thể giao kết quả.')
  await page.getByRole('button', { name: 'Đóng hồ sơ và hoàn 100%' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/Không thể hoàn tác/)).toBeVisible()
  await page.screenshot({ path: 'test-results/report-refund.png' })
  await dialog.getByRole('button', { name: 'Đóng hồ sơ và hoàn 100%' }).click()
  await expect
    .poll(() => sent)
    .toEqual([
      [
        'refund',
        {
          reportId: 'report',
          outcome: 'Tài khoản bị khóa, chuyên gia không thể giao kết quả.',
        },
      ],
    ])
})
