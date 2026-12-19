import { test, expect } from '@playwright/test'

test('the expert chats from the same floating button as the client', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const id = '00000000-0000-0000-0000-000000000001'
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
  const now = Date.now()
  const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString()
  const reviewCase = {
    id,
    status: 'IN_REVIEW',
    result: null,
    citations: [],
    sourceContent: null,
    sourceFileName: '03.TNDN.docx',
    revisedContent: null,
    documentId: 'd1',
    sourceVersionId: 'v1',
    expertProfileId: 'e1',
    requesterUserId: 'client',
    serviceCode: 'HUMAN_VERIFICATION',
    fee: 550000,
    turnaroundHours: 24,
    problemDescription: 'Kiểm tra giúp tôi',
    expectedOutcome: null,
    paymentDeadline: at(-2),
    responseDeadline: at(20),
    deliveryDeadline: at(22),
    acceptanceDeadline: null,
    paidAt: at(-2),
    acceptedAt: at(-1),
    deliveredAt: null,
    settlement: null,
    infoRequests: [],
    createdAt: at(-3),
    updatedAt: at(-1),
  }
  const paper = (fileName: string, contentType: string) => ({
    id: fileName,
    fileName,
    contentType,
    sizeBytes: 2048,
    uploadedBy: 'client',
    uploadedAt: at(-3),
    paperName: 'Sổ doanh thu, chi phí',
  })
  await answer('**/api/v1/review-cases', [reviewCase])
  await answer(`**/api/v1/review-cases/${id}`, reviewCase)
  await answer(`**/api/v1/review-cases/${id}/attachments`, [
    paper('so-cai.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
    paper('chung-tu.pdf', 'application/pdf'),
  ])
  await page.route(`**/api/v1/review-cases/${id}/attachments/so-cai.xlsx/file`, (route) =>
    route.fulfill({
      path: 'e2e/fixtures/so-cai.xlsx',
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
  )
  const message = (n: number, senderRole: string, content: string) => ({
    id: `m${n}`,
    senderUserId: senderRole,
    senderRole,
    content,
    createdAt: at(-1 + n / 60),
  })
  await answer('**/api/v1/review-cases/messages/unread', [
    { reviewCaseId: id, unreadCount: 2 },
  ])
  let read = false
  await page.route(`**/api/v1/review-cases/${id}/messages/read`, (route) => {
    read = true
    return route.fulfill({ json: { success: true } })
  })
  await page.route(new RegExp(`${id}/messages(\\?.*)?$`), (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          json: { data: message(2, 'EXPERT', route.request().postDataJSON().content) },
        })
      : route.fulfill({ json: { data: [message(1, 'CLIENT', 'Chào chuyên gia')] } })
  )

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/expert/cases/${id}`)
  const trigger = page.getByRole('button', { name: 'Trao đổi với khách hàng' })
  await expect(trigger).toContainText('2')
  // Closed: nothing is marked read behind the expert's back
  await page.screenshot({ path: 'test-results/expert-chat-closed.png' })
  expect(read).toBe(false)

  // Every file of the client is view-only, Excel included: it opens as a table, with no way to download
  await expect(page.getByRole('button', { name: /Tải/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Xem so-cai.xlsx' }).click()
  const viewer = page.getByRole('dialog')
  // Text, a merged title, a date, a grouped amount, a year, a tax code with its leading zero, a formula
  for (const text of ['SỔ DOANH THU', '15/01/2026', '12.500.000', '2026', '0312345678', '=SUM(C3:C4)', '8,5%'])
    await expect(viewer.getByRole('cell', { name: text, exact: true })).toBeVisible()
  await expect(viewer.getByRole('cell', { name: 'SỔ DOANH THU' })).toHaveAttribute('colspan', '5')
  await expect(viewer.getByRole('button', { name: /Tải/ })).toHaveCount(0)
  await page.screenshot({ path: 'test-results/expert-excel.png' })
  await viewer.getByRole('button', { name: 'Chi phí' }).click()
  await expect(viewer.getByRole('cell', { name: 'Tiền thuê nhà' })).toBeVisible()
  await expect(viewer.getByRole('cell', { name: 'Dòng 600' })).toHaveCount(0)
  await viewer.getByRole('button', { name: /Xem thêm/ }).click()
  await expect(viewer.getByRole('cell', { name: 'Dòng 600' })).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Xem chung-tu.pdf' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tải về chung-tu.pdf' })).toHaveCount(0)

  await trigger.click()
  const composer = page.getByRole('textbox', { name: 'Tin nhắn' })
  await expect(composer).toBeFocused()
  await expect(page.getByText('Chào chuyên gia')).toBeVisible()
  await expect.poll(() => read).toBe(true)
  await composer.fill('Tôi đang xem hồ sơ')
  await composer.press('Enter')
  await expect(composer).toHaveValue('')
  // The expert's own message sits on the right
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Tôi đang xem hồ sơ' }).locator('.justify-end')
  ).toBeVisible()
  await page.screenshot({ path: 'test-results/expert-chat-open.png' })

  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})
