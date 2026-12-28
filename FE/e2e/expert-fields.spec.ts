import { test, expect, type Page } from '@playwright/test'

const request = {
  id: '00000000-0000-0000-0000-00000000000a',
  field: 'AUDIT',
  replacesField: 'TAX_ADVISORY',
  status: 'PENDING_REVIEW',
  explanation: 'Sáu năm kiểm toán báo cáo tài chính',
  results: [],
  files: [{ id: 'f1', fileName: 'chung-chi.pdf', contentType: 'application/pdf', sizeBytes: 2048 }],
  submittedAt: '2026-12-18T02:00:00Z',
  decidedAt: null,
  earliestReapplyAt: null,
}

async function signIn(page: Page, permissions: string[]) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'fields-ui-test',
    name: 'Người dùng',
    email: 'fields@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['CUSTOMER'],
    permissions,
  }
  const backend = { ...user, userId: user.id, displayName: user.name }
  await page.addInitScript(
    (account) =>
      localStorage.setItem(
        'caps-auth',
        JSON.stringify({ state: { user: account, isAuthenticated: true }, version: 1 })
      ),
    user
  )
  await page.route(/\/api\/v1\//, (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } })
  )
  const answer = (url: string, data: unknown) =>
    page.route(url, (route) => route.fulfill({ json: { success: true, data } }))
  await answer('**/api/v1/auth/refresh-token', { accessToken: 'test-token', expiresIn: 3600, user: backend })
  await answer('**/api/v1/users/me', backend)
  return answer
}

test('the expert removes a spare field and asks to replace another with evidence', async ({ page }) => {
  const answer = await signIn(page, [])
  await answer('**/api/v1/experts/me/context', {
    expertId: 'e1',
    displayName: 'Chuyên gia',
    email: 'fields@example.test',
    accountStatus: 'ACTIVE',
    stage: 'ACTIVE',
    applicationStatus: 'APPROVED',
    portalAccess: { allowed: true, reason: null, capabilities: ['profile.public'] },
    generatedAt: '2026-12-18T00:00:00Z',
    version: '1',
    services: [],
  })
  await answer('**/api/v1/experts/me/bio', {
    id: 'e1',
    displayName: 'Chuyên gia',
    title: 'Chuyên gia thuế',
    location: 'Hà Nội',
    bio: 'Rà soát hồ sơ thuế',
    yearsExperience: 8,
    fields: ['CORPORATE_INCOME_TAX'],
    highlights: '',
    services: [],
  })
  let fields = {
    fields: ['CORPORATE_INCOME_TAX', 'TAX_ADVISORY', 'TAX_FINALIZATION'],
    requiredFields: ['CORPORATE_INCOME_TAX'],
    maxFields: 3,
    canChange: true,
    requests: [] as unknown[],
  }
  const reply = () => ({ json: { success: true, data: fields } })
  await page.route('**/api/v1/experts/me/fields', (route) => route.fulfill(reply()))
  await page.route('**/api/v1/experts/me/fields/TAX_FINALIZATION', (route) => {
    expect(route.request().method()).toBe('DELETE')
    fields = { ...fields, fields: ['CORPORATE_INCOME_TAX', 'TAX_ADVISORY'] }
    return route.fulfill(reply())
  })
  let sent = ''
  await page.route('**/api/v1/experts/me/fields/requests', (route) => {
    sent = route.request().postDataBuffer()?.toString('utf8') ?? ''
    fields = { ...fields, requests: [request] }
    return route.fulfill(reply())
  })

  // The decision on an earlier request is told in the bell
  await answer('**/api/v1/notifications/me', {
    items: [
      {
        id: 'n1',
        type: 'EXPERT_FIELD_CHANGE_DECIDED',
        data: { field: 'AUDIT', outcome: 'NEED_MORE_INFORMATION', link: '/expert/bio' },
        createdAt: '2026-12-18T02:00:00Z',
        readAt: null,
      },
    ],
    unreadCount: 1,
  })

  await page.setViewportSize({ width: 1440, height: 1200 })
  await page.goto('/expert/bio')
  await page.getByRole('button', { name: 'Thông báo, 1 chưa đọc' }).click()
  await expect(page.getByRole('link', { name: 'Lĩnh vực Kiểm toán cần bổ sung minh chứng' })).toHaveAttribute('href', '/expert/bio')
  await page.screenshot({ path: 'test-results/expert-fields-bell.png' })
  await page.keyboard.press('Escape')
  await expect(page.getByText('3/3 lĩnh vực')).toBeVisible()
  // The field the approved service needs has a reason instead of a button
  await expect(page.getByText('Dịch vụ đang nhận cần lĩnh vực này')).toBeVisible()

  // At the limit a new field can only take the place of another one
  await page.getByText('Thêm hoặc thay lĩnh vực', { exact: true }).click()
  const how = page.getByLabel('Hình thức')
  await expect(how.getByRole('option', { name: 'Thêm mới' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Gỡ Quyết toán thuế' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Gỡ lĩnh vực' }).click()
  await expect(page.getByText('2/3 lĩnh vực')).toBeVisible()
  await expect(how.getByRole('option', { name: 'Thêm mới' })).toHaveCount(1)

  const send = page.getByRole('button', { name: 'Gửi yêu cầu duyệt' })
  await page.getByLabel('Lĩnh vực muốn có').selectOption('AUDIT')
  await how.selectOption('TAX_ADVISORY')
  await page.getByLabel('Kinh nghiệm của bạn trong lĩnh vực này').fill(request.explanation)
  await expect(send).toBeDisabled()
  await page.getByLabel(/^Minh chứng/).setInputFiles({
    name: 'chung-chi.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n%%EOF\n'),
  })
  await page.screenshot({ path: 'test-results/expert-fields-form.png', fullPage: true })
  await send.click()
  await expect(page.getByText('Chờ duyệt')).toBeVisible()
  await expect(page.getByText('Đang chờ thay thế')).toBeVisible()
  for (const part of ['AUDIT', 'TAX_ADVISORY', request.explanation, 'chung-chi.pdf']) expect(sent).toContain(part)
  await page.screenshot({ path: 'test-results/expert-fields-sent.png', fullPage: true })

  // Cancelling asks first: the evidence would have to be sent again
  await page.route(`**/api/v1/experts/me/fields/requests/${request.id}/cancel`, (route) => {
    fields = { ...fields, requests: [{ ...request, status: 'CANCELLED' }] }
    return route.fulfill(reply())
  })
  await page.getByRole('button', { name: 'Hủy yêu cầu' }).click()
  await page.screenshot({ path: 'test-results/expert-fields-cancel.png' })
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy yêu cầu' }).click()
  await expect(page.getByText('Đã hủy')).toBeVisible()
})

test('the reviewer assesses the two criteria of a field request', async ({ page }) => {
  await signIn(page, ['ExpertReview'])
  let queue: unknown[] = [
    {
      request,
      expertName: 'Nguyễn Thanh Hà',
      expertEmail: 'ha@example.test',
      yearsExperience: 8,
      currentFields: ['CORPORATE_INCOME_TAX', 'TAX_ADVISORY'],
      canAskForInformation: false,
      previousRejection: {
        ...request,
        id: 'old',
        status: 'REJECTED',
        files: [{ ...request.files[0], fileName: 'lan-truoc.pdf' }],
      },
    },
  ]
  await page.route('**/api/v1/admin/experts/field-changes', (route) =>
    route.fulfill({ json: { success: true, data: queue } })
  )
  let decision: unknown
  let refused = false
  await page.route(`**/api/v1/admin/experts/field-changes/${request.id}/decision`, (route) => {
    decision = route.request().postDataJSON()
    // First try: the expert sent a supplement after this page was opened
    if (!refused) {
      refused = true
      return route.fulfill({ status: 409, json: { success: false, code: 'FIELD_CHANGE_UPDATED', message: '' } })
    }
    queue = []
    return route.fulfill({ status: 204 })
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/reviewer/field-changes')
  await expect(page.getByText('Nguyễn Thanh Hà')).toBeVisible()
  await page.screenshot({ path: 'test-results/reviewer-fields.png' })
  await page.getByText(/^Lần trước không đạt/).click()
  await expect(page.getByText('lan-truoc.pdf')).toBeVisible()
  await page.getByRole('button', { name: 'Đánh giá', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const knowledge = dialog.getByRole('group', { name: /^Kiến thức về/ })
  const applying = dialog.getByRole('group', { name: /^Phân tích và áp dụng/ })
  // Both information rounds are used up
  await expect(knowledge.getByRole('radio', { name: 'Cần bổ sung' })).toBeDisabled()
  await knowledge.getByRole('radio', { name: 'Đạt', exact: true }).check()
  await applying.getByRole('radio', { name: 'Không đạt' }).check()
  await expect(dialog.getByText(/^Kết luận: Không đạt/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Ghi quyết định' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await knowledge.getByRole('textbox').fill('Có chứng chỉ kiểm toán viên')
  await applying.getByRole('textbox').fill('Chưa có bài làm mẫu')
  await dialog.getByRole('button', { name: 'Ghi quyết định' }).click()
  await expect(dialog.getByText(/^Chuyên gia vừa gửi bổ sung/)).toBeVisible()
  await page.screenshot({ path: 'test-results/reviewer-fields-assess.png' })
  await dialog.getByRole('button', { name: 'Ghi quyết định' }).click()
  await expect(page.getByText('Không có yêu cầu nào đang chờ.')).toBeVisible()
  expect(decision).toEqual({
    competencies: [
      { code: 'C1', result: 'PASS', note: 'Có chứng chỉ kiểm toán viên' },
      { code: 'C4', result: 'FAIL', note: 'Chưa có bài làm mẫu' },
    ],
    submittedAt: request.submittedAt,
  })
})
