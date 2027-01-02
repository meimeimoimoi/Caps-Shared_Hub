import { test, expect, type Page } from '@playwright/test'

const id = '00000000-0000-0000-0000-000000000003'
const at = (hours: number) =>
  new Date(Date.now() + hours * 3_600_000).toISOString()
const reviewCase = {
  id,
  status: 'COMPLETED',
  result: 'VERIFIED',
  reviewSummary: 'Số liệu khớp sổ cái.',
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
  paymentDeadline: at(-900),
  responseDeadline: at(-890),
  deliveryDeadline: at(-870),
  acceptanceDeadline: at(-840),
  paidAt: at(-900),
  acceptedAt: at(-890),
  deliveredAt: at(-880),
  settlement: null,
  infoRequests: [],
  agreedContractVersion: '1.2',
  fixAvailable: false,
  fixRequest: null,
  createdAt: at(-901),
  updatedAt: at(-850),
}
const claim = {
  id: 'claim',
  status: 'SUBMITTED',
  description: 'Áp sai thuế suất nên bị phạt',
  fineAmount: 5_000_000,
  lateInterestAmount: 320_000,
  fixingCostAmount: 0,
  documentId: 'doc',
  documentName: 'quyet-dinh-xu-phat.pdf',
  submittedAt: at(-30),
  checkedAt: null,
  checkNote: null,
  replyDueBy: null,
  expertReply: null,
  expertReplyAt: null,
  secondOpinion: null,
  secondOpinionAt: null,
  negotiateBy: null,
  agreed: null,
  outcomeNote: null,
  closedAt: null,
}
const evidence = {
  versions: [
    {
      kind: 'ORIGINAL',
      createdAt: at(-901),
      fileName: 'to-khai.pdf',
      content: null,
      result: null,
      summary: null,
      cannotVerifyReason: null,
      citations: [],
      contentHash: 'x',
      hashMatches: true,
    },
  ],
  fix: null,
  steps: [],
  fileOpens: [],
}

/** Signs in as one role and serves the case and its claim; each action is recorded and answers with `next`. */
async function open(
  page: Page,
  userId: 'client' | 'expert' | 'admin',
  start: object | null,
  next: (path: string) => object,
  overrides: object = {},
  others: object[] = []
) {
  const shown = { ...reviewCase, ...overrides }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const admin = userId === 'admin'
  const user = {
    id: userId,
    name: userId,
    email: `${userId}@example.test`,
    status: 'ACTIVE',
    emailVerified: true,
    roles: [admin ? 'SYSTEM_ADMIN' : 'CUSTOMER'],
    permissions: admin ? ['UserManage', 'DisputeResolve'] : [],
  }
  const backend = { ...user, userId, displayName: user.name }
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
  const answer = (url: string | RegExp, data: unknown) =>
    page.route(url, (route) => route.fulfill({ json: { success: true, data } }))
  await answer('**/api/v1/auth/refresh-token', {
    accessToken: 'test-token',
    expiresIn: 3600,
    user: backend,
  })
  await answer('**/api/v1/users/me', backend)
  // Staff verification may be on locally; the admin is already verified, as in the other admin specs
  await answer('**/api/v1/auth/staff-verification/state', 'VERIFIED')
  await answer('**/api/v1/experts/me/context', {
    expertId: 'e1',
    displayName: 'Expert',
    email: user.email,
    accountStatus: 'ACTIVE',
    stage: userId === 'expert' ? 'ACTIVE' : 'NONE',
    applicationStatus: userId === 'expert' ? 'APPROVED' : null,
    portalAccess: {
      allowed: userId === 'expert',
      reason: null,
      capabilities: userId === 'expert' ? ['cases.work'] : [],
    },
    generatedAt: '2026-12-01T00:00:00Z',
    version: '1',
    services: [],
  })
  await answer('**/api/v1/review-cases', [shown])
  await answer(`**/api/v1/review-cases/${id}`, shown)
  await answer(/\/review-cases\/[^/]+\/attachments$/, [])
  await answer(/\/review-cases\/[^/]+\/evidence$/, evidence)
  await answer('**/api/v1/review-cases/messages/unread', [])

  let current = start
  const row = () =>
    current && {
      reviewCaseId: id,
      requesterEmail: 'client@example.test',
      requesterUserId: 'client',
      expertUserId: 'expert',
      fee: 500000,
      claim: current,
      others,
    }
  await page.route('**/admin/review-cases/claims?*', (route) =>
    route.fulfill({ json: { success: true, data: [row()] } })
  )
  const sent: { path: string; body: unknown }[] = []
  await page.route(/\/review-cases\/[^/]+\/claim(\/\w+)?$/, (route) => {
    const request = route.request()
    if (request.method() === 'POST') {
      const path = request.url().split('/').pop()!
      sent.push({
        path,
        body: path === 'claim' ? request.postData() : request.postDataJSON(),
      })
      current = next(path)
    }
    return route.fulfill({
      json: { success: true, data: admin ? row() : current },
    })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  return sent
}

test('the client claims damage with the tax authority document', async ({
  page,
}) => {
  const sent = await open(page, 'client', null, () => claim)
  await page.goto(`/cases/${id}`)

  await page.getByRole('button', { name: 'Gửi yêu cầu bồi thường' }).click()
  const send = page.getByRole('button', { name: 'Gửi yêu cầu', exact: true })
  await send.click()
  await expect(
    page.getByText('Nhập ít nhất một khoản lớn hơn 0.')
  ).toBeVisible()
  await expect(page.getByText('Chọn văn bản của cơ quan thuế.')).toBeVisible()
  expect(sent).toHaveLength(0)

  // Pasted with separators: only the digits count
  await page.getByLabel('Tiền phạt').fill('5.000.000')
  await page.getByLabel('Tiền chậm nộp').fill('320000')
  await page
    .getByRole('textbox', { name: 'Chuyện gì đã xảy ra?' })
    .fill('Áp sai thuế suất nên bị phạt')
  // Editing in the middle regroups the digits and keeps the caret in place
  const interest = page.getByLabel('Tiền chậm nộp')
  await expect(interest).toHaveValue('320.000')
  await interest.press('Home')
  await interest.press('ArrowRight')
  await page.keyboard.type('15', { delay: 50 })
  await expect(interest).toHaveValue('31.520.000')
  await interest.fill('320000')
  await expect(
    page.getByText('Còn thiếu: văn bản của cơ quan thuế')
  ).toBeVisible()
  await page.locator('#case-claim input[type=file]').setInputFiles({
    name: 'quyet-dinh-xu-phat.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7'),
  })
  await expect(page.getByText(/5\.320\.000/)).toBeVisible()
  await page
    .locator('#case-claim')
    .screenshot({ path: 'test-results/claim-form.png' })
  await send.click()

  await expect(page.getByText('Chờ kiểm tra giấy tờ')).toBeVisible()
  const body = String(sent[0].body)
  expect(body).toMatch(/name="fineAmount"\s+5000000\s/)
  expect(body).toContain('quyet-dinh-xu-phat.pdf')
  // One claim per case: the button is gone
  await expect(
    page.getByRole('button', { name: 'Gửi yêu cầu bồi thường' })
  ).toHaveCount(0)
  await page.screenshot({
    path: 'test-results/claim-client.png',
    fullPage: true,
  })
})

// A missed tax deadline can be claimed without a result, unless the case was handed back without fault
for (const [name, ending, offered] of [
  ['never delivered', { status: 'DELIVERY_OVERDUE' }, true],
  ['withdrew', { status: 'EXPERT_DECLINED', declineReason: 'Ốm' }, true],
  [
    'handed the case back',
    { status: 'EXPERT_DECLINED', declineReason: 'FILES_UNREADABLE: lỗi' },
    false,
  ],
] as const)
  test(`the client ${offered ? 'can' : 'cannot'} claim when the expert ${name}`, async ({
    page,
  }) => {
    await open(page, 'client', null, () => claim, {
      ...ending,
      result: null,
      reviewSummary: null,
      deliveredAt: null,
    })
    await page.goto(`/cases/${id}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Gửi yêu cầu bồi thường' })
    ).toHaveCount(offered ? 1 : 0)
    await page.screenshot({
      path: `test-results/claim-${ending.status}.png`,
      fullPage: true,
    })
  })

// A late answer still counts while the parties negotiate
for (const status of ['AWAITING_EXPERT', 'NEGOTIATING'])
  test(`the expert answers the claim once: ${status}`, async ({ page }) => {
    const waiting = {
      ...claim,
      status,
      replyDueBy: at(100),
      negotiateBy: at(720),
    }
    const sent = await open(page, 'expert', waiting, () => ({
      ...waiting,
      expertReply: 'Tôi áp sai thuế suất',
    }))
    await page.goto(`/expert/cases/${id}`)

    await page
      .getByLabel('Trả lời yêu cầu bồi thường')
      .fill('Tôi áp sai thuế suất')
    await page.screenshot({
      path: 'test-results/claim-expert.png',
      fullPage: true,
    })
    await page.getByRole('button', { name: 'Gửi trả lời' }).click()

    await expect(page.getByLabel('Trả lời yêu cầu bồi thường')).toHaveCount(0)
    await expect(page.getByText('Tôi áp sai thuế suất')).toBeVisible()
    expect(sent).toEqual([
      { path: 'reply', body: { reply: 'Tôi áp sai thuế suất' } },
    ])
  })

test('the admin must explain why a second claim of the same client is not the same damage', async ({
  page,
}) => {
  const other = {
    reviewCaseId: '00000000-0000-0000-0000-000000000009',
    requesterEmail: 'client@example.test',
    requesterUserId: 'client',
    expertUserId: 'expert-2',
    fee: 700000,
    claim: { ...claim, id: 'other', documentName: 'quyet-dinh-ban-2.pdf' },
  }
  const sent = await open(
    page,
    'admin',
    claim,
    () => ({ ...claim, status: 'AWAITING_EXPERT', replyDueBy: at(100) }),
    {},
    [other]
  )
  await page.goto(`/admin/claims/${id}`)

  await expect(page.getByText('Yêu cầu khác của khách này')).toBeVisible()
  await expect(page.getByText(/quyet-dinh-ban-2\.pdf/)).toBeVisible()
  await expect(
    page.locator(`a[href="/admin/claims/${other.reviewCaseId}"]`)
  ).toBeVisible()
  const accept = page.getByRole('button', {
    name: 'Giấy tờ đủ, báo chuyên gia',
  })
  await accept.click()
  await expect(page.getByText('Nhập nội dung trước khi gửi.')).toBeVisible()
  expect(sent).toHaveLength(0)
  await page.screenshot({
    path: 'test-results/claim-others.png',
    fullPage: true,
  })

  await page.getByLabel(/Ghi chú kiểm tra giấy tờ/).fill('Khác kỳ tính thuế')
  await accept.click()
  await expect
    .poll(() => sent)
    .toEqual([
      { path: 'check', body: { accepted: true, note: 'Khác kỳ tính thuế' } },
    ])
})

test('the admin checks the papers and records the outcome of the negotiation', async ({
  page,
}) => {
  const steps: Record<string, object> = {
    // The expert stayed silent: the server starts the 30 days by itself, it is no admission
    check: {
      status: 'NEGOTIATING',
      replyDueBy: at(-1),
      negotiateBy: at(720),
    },
    close: {
      status: 'CLOSED',
      agreed: false,
      outcomeNote: 'Khách chọn khởi kiện',
    },
  }
  const sent = await open(page, 'admin', claim, (path) => ({
    ...claim,
    ...steps[path],
  }))
  await page.goto('/admin/claims')
  await page.locator(`a[href="/admin/claims/${id}"]`).click()

  // Sending the papers back needs a reason
  await page.getByRole('button', { name: 'Trả lại để bổ sung' }).click()
  await expect(page.getByText('Nhập nội dung trước khi gửi.')).toBeVisible()
  expect(sent).toHaveLength(0)
  await page.screenshot({
    path: 'test-results/claim-admin.png',
    fullPage: true,
  })
  await page.getByRole('button', { name: 'Giấy tờ đủ, báo chuyên gia' }).click()

  await page.getByLabel('Kết quả thương lượng').fill('Khách chọn khởi kiện')
  await page.getByRole('button', { name: 'Không thỏa thuận được' }).click()
  await expect(page.getByText(/hòa giải hoặc khởi kiện/)).toBeVisible()
  expect(sent).toEqual([
    { path: 'check', body: { accepted: true, note: '' } },
    { path: 'close', body: { agreed: false, note: 'Khách chọn khởi kiện' } },
  ])

  // The printed file holds the claim and the locked versions, not the buttons
  await page.emulateMedia({ media: 'print' })
  await expect(page.getByText('Bản gốc của khách hàng')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'In hồ sơ bằng chứng' })
  ).toBeHidden()
})
