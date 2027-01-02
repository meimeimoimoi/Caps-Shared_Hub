import { test, expect, type Page } from '@playwright/test'

const id = '00000000-0000-0000-0000-000000000002'
const at = (hours: number) =>
  new Date(Date.now() + hours * 3_600_000).toISOString()
const base = {
  id,
  status: 'AWAITING_ACCEPTANCE',
  result: 'VERIFIED',
  reviewSummary: 'Số liệu khớp sổ cái.',
  cannotVerifyReason: null,
  citations: ['Điều 9 Luật Thuế TNDN'],
  sourceContent: { lai_vay: '100' },
  sourceFileName: null,
  revisedContent: { lai_vay: '120' },
  documentId: 'd1',
  sourceVersionId: 'v1',
  expertProfileId: 'e1',
  requesterUserId: 'client',
  serviceCode: 'HUMAN_VERIFICATION',
  fee: 500000,
  turnaroundHours: 24,
  problemDescription: 'Kiểm tra tờ khai giúp tôi',
  expectedOutcome: null,
  paymentDeadline: at(-30),
  responseDeadline: at(-20),
  deliveryDeadline: at(2),
  acceptanceDeadline: at(20),
  paidAt: at(-30),
  acceptedAt: at(-22),
  deliveredAt: at(-1),
  settlement: null,
  infoRequests: [],
  agreedContractVersion: '1.2',
  fixAvailable: true,
  fixRequest: null,
  createdAt: at(-31),
  updatedAt: at(-1),
}

/** Signs in as one party and serves the case; each action records its body and moves the case on. */
async function open(page: Page, userId: string, start: object, next: object) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: userId,
    name: userId,
    email: `${userId}@example.test`,
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['CUSTOMER'],
    permissions: [],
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
    stage: userId === 'client' ? 'NONE' : 'ACTIVE',
    applicationStatus: userId === 'client' ? null : 'APPROVED',
    portalAccess: {
      allowed: userId !== 'client',
      reason: null,
      capabilities: userId === 'client' ? [] : ['cases.work'],
    },
    generatedAt: '2026-12-01T00:00:00Z',
    version: '1',
    services: [],
  })
  await answer(`**/api/v1/review-cases/${id}/attachments`, [])
  await answer('**/api/v1/review-cases/messages/unread', [])
  let current: object = start
  const sent: { path: string; body: unknown }[] = []
  await page.route(`**/api/v1/review-cases/${id}`, (route) =>
    route.fulfill({ json: { success: true, data: current } })
  )
  await page.route('**/api/v1/review-cases', (route) =>
    route.fulfill({ json: { success: true, data: [current] } })
  )
  await page.route(/\/review-cases\/[^/]+\/(request-fix|deliver|request-information|provide-information)$/, (route) => {
    sent.push({
      path: route.request().url().split('/').pop()!,
      body: route.request().postDataJSON(),
    })
    current = next
    return route.fulfill({ json: { success: true, data: current } })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  return sent
}

const asked = {
  ...base,
  status: 'AWAITING_FIX',
  fixAvailable: false,
  fixRequest: {
    items: [
      { error: 'Thiếu lãi vay tháng 12', fixed: null, reply: null },
      { error: 'Sai mã số thuế', fixed: null, reply: null },
    ],
    requestedAt: at(0),
    dueAt: at(24),
    answeredAt: null,
  },
}

test('the client sends the result back once, listing each error', async ({
  page,
}) => {
  const sent = await open(page, 'client', base, asked)
  await page.goto(`/cases/${id}`)

  // Until the fix round is used, only a serious breach goes straight to an admin
  await page.getByRole('button', { name: 'Thao tác khác' }).click()
  await page.getByRole('button', { name: 'Báo vi phạm nghiêm trọng' }).click()
  await expect(
    page.getByRole('dialog').getByText('Gian lận, lộ thông tin')
  ).toBeVisible()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Quay lại kiểm tra' })
    .click()

  await page.getByRole('button', { name: 'Yêu cầu chuyên gia sửa' }).click()
  const dialog = page.getByRole('dialog')
  const send = dialog.getByRole('button', { name: 'Gửi yêu cầu sửa' })
  await send.click()
  // The dialog hides the inline error and repeats it in its toast, so check the toast
  await expect(dialog.getByRole('alert').getByText('Nêu ít nhất một lỗi.')).toBeVisible()
  await dialog.getByLabel('Lỗi 1', { exact: true }).fill('Thiếu lãi vay tháng 12')
  await dialog.getByRole('button', { name: 'Thêm lỗi' }).click()
  await dialog.getByLabel('Lỗi 2', { exact: true }).fill('Sai mã số thuế')
  await page.screenshot({ path: 'test-results/fix-client-dialog.png' })
  await send.click()
  await expect(dialog).toHaveCount(0)
  expect(sent).toEqual([
    {
      path: 'request-fix',
      body: { errors: ['Thiếu lãi vay tháng 12', 'Sai mã số thuế'] },
    },
  ])
  await expect(
    page.getByRole('heading', {
      name: 'Chuyên gia đang sửa theo yêu cầu của bạn',
    })
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/fix-client-waiting.png',
    fullPage: true,
  })
})

test('the expert answers every listed error before sending the fixed result', async ({
  page,
}) => {
  const answered = {
    ...asked,
    status: 'AWAITING_ACCEPTANCE',
    fixRequest: {
      ...asked.fixRequest,
      items: [
        { error: 'Thiếu lãi vay tháng 12', fixed: true, reply: 'Đã cộng thêm' },
        { error: 'Sai mã số thuế', fixed: false, reply: 'Khớp giấy ĐKKD' },
      ],
      answeredAt: at(0),
    },
  }
  const sent = await open(page, 'expert-ui-test', asked, answered)
  await page.goto(`/expert/cases/${id}`)
  for (const name of [
    'Rà soát thông tin và chứng từ',
    'Rà soát tài liệu khách gửi',
    'Đối chiếu căn cứ pháp lý',
  ])
    await page.getByRole('checkbox', { name }).check()
  const deliver = page.getByRole('button', { name: 'Gửi kết quả đã sửa' })
  await deliver.click()
  await expect(page.getByText(/trả lời từng lỗi khách đã nêu/)).toBeVisible()

  const first = page.getByRole('group', { name: 'Lỗi 1' })
  await first.getByLabel('Đã sửa').check()
  await first.getByLabel('Trả lời lỗi 1').fill('Đã cộng thêm')
  const second = page.getByRole('group', { name: 'Lỗi 2' })
  await second.getByLabel('Giữ nguyên').check()
  await second.getByLabel('Trả lời lỗi 2').fill('Khớp giấy ĐKKD')
  await page.screenshot({
    path: 'test-results/fix-expert-form.png',
    fullPage: true,
  })
  const confirm = page
    .getByRole('dialog')
    .getByRole('button', { name: 'Xác nhận bàn giao' })
  // "Fixed" with nothing changed: the server refuses, the answers stay in the form
  await page.route(
    '**/deliver',
    (route) => route.fulfill({ status: 400, json: { code: 'FIX_UNCHANGED', message: 'x' } }),
    { times: 1 }
  )
  await deliver.click()
  await confirm.click()
  await expect(page.getByText(/kết quả chưa thay đổi gì/)).toBeVisible()
  await expect(first.getByLabel('Trả lời lỗi 1')).toHaveValue('Đã cộng thêm')
  const summary = `${base.reviewSummary} Đã cộng lãi vay tháng 12.`
  await page.getByRole('textbox', { name: 'Nội dung kết luận' }).fill(summary)
  await deliver.click()
  await confirm.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent).toHaveLength(1)
  expect(sent[0].path).toBe('deliver')
  // The form starts from the first result, so the unchanged citations go back with it
  expect(sent[0].body).toMatchObject({
    result: 'VERIFIED',
    summary,
    citations: base.citations,
    revisedContent: { lai_vay: '120' },
    fixReplies: [
      { fixed: true, reply: 'Đã cộng thêm' },
      { fixed: false, reply: 'Khớp giấy ĐKKD' },
    ],
  })
})

const question = {
  id: 'q1',
  message:
    'Bảng kê hóa đơn quý 3\n\nVì sao cần: Doanh thu trên tờ khai lệch với sổ sách',
  dueAt: at(24),
  status: 'OPEN',
  response: null,
  respondedAt: null,
  createdAt: at(0),
}
const reviewing = {
  ...base,
  status: 'IN_REVIEW',
  result: null,
  reviewSummary: null,
  deliveredAt: null,
  acceptanceDeadline: null,
}
const waiting = {
  ...reviewing,
  status: 'AWAITING_USER_INFORMATION',
  infoRequests: [question],
}

test('the expert must say what is missing and why before asking', async ({
  page,
}) => {
  const sent = await open(page, 'expert-ui-test', reviewing, waiting)
  await page.goto(`/expert/cases/${id}`)

  const card = page.locator('#expert-ask-information')
  const ask = card.getByRole('button', { name: 'Gửi yêu cầu' })
  await card.getByLabel('Bạn cần gì từ khách').fill('Bảng kê hóa đơn quý 3')
  await expect(ask).toBeDisabled()
  await card
    .getByLabel('Vì sao cần')
    .fill('Doanh thu trên tờ khai lệch với sổ sách')
  await card.screenshot({ path: 'test-results/info-expert-ask.png' })
  await ask.click()
  await expect(page.locator('#expert-info-request')).toContainText(
    'Vì sao cần: Doanh thu'
  )
  expect(sent).toEqual([
    {
      path: 'request-information',
      body: {
        message: 'Bảng kê hóa đơn quý 3',
        reason: 'Doanh thu trên tờ khai lệch với sổ sách',
      },
    },
  ])
})

test('a quick answer fills the box and goes out only when sent', async ({
  page,
}) => {
  const sent = await open(page, 'client', waiting, reviewing)
  await page.goto(`/cases/${id}`)

  await expect(page.getByText('Vì sao cần: Doanh thu')).toBeVisible()
  const box = page.getByRole('textbox', { name: 'Nội dung phản hồi' })
  await box.fill('Xem tệp số 2.')
  const quick = page.getByRole('button', { name: 'Tôi đã nộp rồi' })
  await quick.click()
  await quick.click()
  // What was typed stays, and a second tap adds nothing
  await expect(box).toHaveValue(
    'Xem tệp số 2.\nTài liệu này đã có trong hồ sơ tôi gửi.'
  )
  expect(sent).toEqual([])
  await page.screenshot({
    path: 'test-results/info-client-answer.png',
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({
    path: 'test-results/info-client-answer-phone.png',
    fullPage: true,
  })
  await page.getByRole('button', { name: 'Gửi phản hồi' }).click()
  await expect.poll(() => sent).toEqual([
    {
      path: 'provide-information',
      body: {
        message: 'Xem tệp số 2.\nTài liệu này đã có trong hồ sơ tôi gửi.',
      },
    },
  ])
})

test('withdrawing after an ignored fix warns that the expert is still paid', async ({
  page,
}) => {
  const disputed = { ...asked, status: 'DISPUTED' }
  await open(page, 'client', disputed, disputed)
  await page.route(`**/api/v1/review-cases/${id}/dispute`, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          id: 'x1',
          reviewCaseId: id,
          reason: 'FIX_NOT_DELIVERED',
          description: '1. Thiếu lãi vay tháng 12',
          status: 'OPEN',
          openedAt: at(-1),
          decideBy: at(47),
          extended: false,
          statementDueBy: at(23),
        },
      },
    })
  )
  await page.goto(`/cases/${id}`)

  await page.getByRole('button', { name: 'Rút khiếu nại và nghiệm thu' }).click()
  await expect(page.getByRole('dialog')).toContainText(
    'Chuyên gia chưa trả lời yêu cầu sửa'
  )
  await page.screenshot({ path: 'test-results/fix-ignored-withdraw.png' })
})
