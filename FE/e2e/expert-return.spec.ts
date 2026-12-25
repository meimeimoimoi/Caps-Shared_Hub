import { test, expect } from '@playwright/test'

test('the expert signs the contract to accept, then hands back a case of another document type', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const id = '00000000-0000-0000-0000-000000000002'
  const user = {
    id: 'expert-ui-test',
    name: 'Expert',
    email: 'expert@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['CUSTOMER'],
    permissions: [],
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
  const answer = (url: string, data: unknown) =>
    page.route(url, (route) => route.fulfill({ json: { success: true, data } }))
  await answer('**/api/v1/auth/refresh-token', {
    accessToken: 'test-token',
    expiresIn: 3600,
    user: backend,
  })
  await answer('**/api/v1/users/me', backend)
  await answer('**/api/v1/experts/me/context', {
    expertId: 'e1',
    displayName: 'Expert',
    email: user.email,
    accountStatus: 'ACTIVE',
    stage: 'ACTIVE',
    applicationStatus: 'APPROVED',
    portalAccess: { allowed: true, reason: null, capabilities: ['cases.work'] },
    generatedAt: '2026-12-01T00:00:00Z',
    version: '1',
    services: [],
  })
  await answer('**/api/v1/templates?includeSuspended=true', [
    {
      id: 't2',
      code: 'GIAI_TRINH',
      name: 'Công văn giải trình',
      expertFields: ['CIT'],
      openTaxYears: [2026],
    },
  ])
  await answer(`**/api/v1/review-cases/${id}/attachments`, [])
  await answer('**/api/v1/review-cases/messages/unread', [])
  const at = (hours: number) =>
    new Date(Date.now() + hours * 3_600_000).toISOString()
  let reviewCase: Record<string, unknown> = {
    id,
    status: 'PENDING_EXPERT_RESPONSE',
    result: null,
    citations: [],
    sourceContent: null,
    sourceFileName: null,
    revisedContent: null,
    documentId: 'd1',
    sourceVersionId: 'v1',
    expertProfileId: 'e1',
    requesterUserId: 'client',
    serviceCode: 'HUMAN_VERIFICATION',
    fee: 500000,
    turnaroundHours: 24,
    problemDescription: 'Kiểm tra công văn giúp tôi',
    expectedOutcome: null,
    paymentDeadline: at(-2),
    responseDeadline: at(20),
    deliveryDeadline: null,
    acceptanceDeadline: null,
    paidAt: at(-2),
    acceptedAt: null,
    deliveredAt: null,
    settlement: null,
    infoRequests: [],
    agreedContractVersion: '1.2',
    documentType: 'GIAI_TRINH',
    periodStart: '2025-01-01',
    periodEnd: '2025-12-31',
    createdAt: at(-3),
    updatedAt: at(-2),
  }
  await page.route(`**/api/v1/review-cases/${id}`, (route) =>
    route.fulfill({ json: { success: true, data: reviewCase } })
  )
  await page.route('**/api/v1/review-cases', (route) =>
    route.fulfill({ json: { success: true, data: [reviewCase] } })
  )
  const sent: Record<string, unknown> = {}
  await page.route(`**/api/v1/review-cases/${id}/accept`, (route) => {
    sent.accept = route.request().postDataJSON()
    reviewCase = {
      ...reviewCase,
      status: 'IN_REVIEW',
      acceptedAt: at(0),
      deliveryDeadline: at(24),
      expertContractVersion: '1.2',
    }
    return route.fulfill({ json: { success: true, data: reviewCase } })
  })
  await page.route(`**/api/v1/review-cases/${id}/return`, (route) => {
    sent.return = route.request().postDataJSON()
    reviewCase = {
      ...reviewCase,
      status: 'EXPERT_DECLINED',
      declineReason: 'WRONG_DOCUMENT_TYPE: Tờ khai 03/TNDN',
    }
    return route.fulfill({ json: { success: true, data: reviewCase } })
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/expert/cases/${id}`)
  // Before signing: the booked type and no file of the client
  // The booked type and period sit on one line of the decision card
  await expect(page.getByText('Công văn giải trình · Kỳ 2025')).toBeVisible()
  await expect(
    page.getByText(/chỉ mở được sau khi bạn ký hợp đồng/)
  ).toBeVisible()

  await page.getByRole('button', { name: 'Nhận hồ sơ', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const sign = dialog.getByRole('button', { name: 'Ký và nhận hồ sơ' })
  await expect(sign).toBeDisabled()
  await dialog.getByRole('checkbox').check()
  await page.screenshot({ path: 'test-results/expert-sign-contract.png' })
  await sign.click()
  await expect(dialog).toHaveCount(0)
  expect(sent.accept).toEqual({ contractVersion: '1.2' })

  // After 2 hours only the report is left; before that its dialog points to the hand-back
  const withdraw = page.getByRole('button', {
    name: 'Báo không thể hoàn thành',
    exact: true,
  })
  // The files block has a second one that picks "wrong document type" first
  const handBack = page
    .getByRole('button', { name: 'Trả lại hồ sơ', exact: true })
    .first()
  const accepted = reviewCase
  reviewCase = { ...accepted, acceptedAt: at(-2.1) }
  await page.reload()
  await expect(withdraw).toBeVisible()
  await expect(handBack).toHaveCount(0)

  // 12 working hours before the deadline the report turns from 2 points into "not delivered", 3 points
  for (const [noticeDeadline, infoRequests, points] of [
    [at(1), [], 2],
    [at(-1), [], 3],
    // A question stopped the clock before the mark
    [
      at(-1),
      [
        {
          id: 'q',
          message: 'Sổ cái?',
          status: 'OPEN',
          dueAt: at(20),
          createdAt: at(-1.5),
          response: null,
          respondedAt: null,
        },
      ],
      2,
    ],
  ] as const) {
    reviewCase = {
      ...reviewCase,
      status: infoRequests.length ? 'AWAITING_USER_INFORMATION' : 'IN_REVIEW',
      noticeDeadline,
      infoRequests,
    }
    await page.reload()
    await withdraw.click()
    await expect(
      page
        .getByRole('dialog')
        .getByText(new RegExp(`bị cộng ${points} điểm vi phạm`))
    ).toBeVisible()
    if (points === 3)
      await page.screenshot({
        path: 'test-results/expert-cannot-complete-late.png',
      })
  }
  reviewCase = {
    ...reviewCase,
    status: 'EXPERT_DECLINED',
    declineReason: 'Ốm',
    infoRequests: [],
    settlement: {
      clientRefund: null,
      expertAmount: 0,
      refundReason: 'EXPERT_WITHDREW',
      settledAt: at(0),
    },
  }
  await page.reload()
  await expect(page.getByText('+3 điểm vi phạm')).toBeVisible()
  reviewCase = accepted
  await page.reload()

  await expect(handBack).toBeVisible()
  await withdraw.click()
  const back = page.getByRole('dialog')
  await back.getByRole('button', { name: 'Trả lại hồ sơ', exact: true }).click()
  const confirm = back.getByRole('button', { name: 'Xác nhận trả lại' })
  await back.getByRole('textbox').fill('Khách gửi tờ khai 03/TNDN')
  await expect(confirm).toBeDisabled()
  await back
    .getByRole('radio', {
      name: 'Tài liệu khác loại hoặc khác kỳ tính thuế khách đã đặt',
    })
    .check()
  await page.screenshot({ path: 'test-results/expert-return.png' })
  await confirm.click()
  expect(sent.return).toEqual({
    reasonCode: 'WRONG_DOCUMENT_TYPE',
    detail: 'Khách gửi tờ khai 03/TNDN',
  })
  await expect(
    page.getByText('Bạn đã trả lại hồ sơ trong 2 giờ đầu, không tính vi phạm')
  ).toBeVisible()
})
