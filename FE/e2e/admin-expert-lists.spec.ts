import { test, expect, type Page } from '@playwright/test'

async function session(page: Page) {
  const user = {
    id: 'admin-list-test',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: ['UserManage', 'ExpertApprove'],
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
}

test('assignments filters, clear and transfer dialog remain usable', async ({
  page,
}) => {
  await session(page)
  let lastSearch = ''
  await page.route('**/api/v1/admin/experts/review-assignments?*', (route) => {
    lastSearch = new URL(route.request().url()).searchParams.get('q') ?? ''
    return route.fulfill({
      json: {
        data: {
          items: lastSearch
            ? []
            : [
                {
                  id: 'review-one',
                  gate: 'GATE_1',
                  applicantUserId: 'expert-one',
                  displayName: 'Nguyễn Minh',
                  status: 'SUBMITTED',
                  submittedAt: '2026-12-01',
                  fields: [],
                },
              ],
          total: lastSearch ? 0 : 1,
          page: 1,
          pageSize: 10,
        },
      },
    })
  })
  await page.route(
    '**/api/v1/admin/experts/review-assignments/reviewers',
    (route) =>
      route.fulfill({
        json: {
          data: [
            {
              userId: 'reviewer-two',
              email: 'reviewer.two@example.test',
              lastSeenAt: '2026-12-01',
            },
          ],
        },
      })
  )
  await page.goto('/admin/experts/assignments')
  await expect(
    page.getByRole('cell', { name: 'Nguyễn Minh', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('columnheader', { name: 'Thao tác', exact: true })
  ).toBeVisible()
  await page
    .getByRole('searchbox', { name: 'Tìm theo tên chuyên gia', exact: true })
    .fill('không có')
  await expect.poll(() => lastSearch).toBe('không có')
  await page
    .getByRole('button', { name: 'Xóa bộ lọc', exact: true })
    .first()
    .click()
  await expect(
    page.getByRole('cell', { name: 'Nguyễn Minh', exact: true })
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/admin-assignments-desktop.png',
    fullPage: true,
  })
  await page
    .getByRole('row')
    .filter({ hasText: 'Nguyễn Minh' })
    .getByRole('cell')
    .nth(2)
    .click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const dialog = page.getByRole('dialog')
  const chooser = dialog.getByRole('combobox')
  await expect(chooser).toBeEnabled()
  const bodyHeight = await dialog.evaluate((element) => element.clientHeight)
  await chooser.click()
  await expect(
    page.getByRole('option', { name: 'reviewer.two@example.test', exact: true })
  ).toBeVisible()
  expect(await dialog.evaluate((element) => element.clientHeight)).toBe(
    bodyHeight
  )
  await page
    .getByRole('option', { name: 'reviewer.two@example.test', exact: true })
    .click()
  await expect(
    dialog.getByRole('button', { name: 'Chuyển hồ sơ', exact: true })
  ).toBeDisabled()
  await dialog
    .getByRole('textbox')
    .fill('Bàn giao hồ sơ do người chấm nghỉ phép')
  await expect(
    dialog.getByRole('button', { name: 'Chuyển hồ sơ', exact: true })
  ).toBeEnabled()
  await page.screenshot({ path: 'test-results/admin-reassign-modal.png' })
})

test('identity documents support lookup, placement and targeted release without technical IDs', async ({
  page,
}) => {
  await session(page)
  const submittedAt = '2026-12-01T12:00:00Z'
  const applicant = {
    id: 'empty-profile',
    gate: 'GATE_1',
    displayName: 'Chuyên gia mẫu',
    status: 'SUBMITTED',
    submittedAt,
  }
  const closed = {
    ...applicant,
    id: 'past-profile',
    displayName: 'Minh An',
    status: 'ELIGIBLE',
  }
  await page.route('**/api/v1/admin/experts/review-assignments?*', (route) => {
    const params = new URL(route.request().url()).searchParams
    const match =
      params.getAll('applicationStatus').includes('ELIGIBLE') &&
      params.get('q') === 'Minh An'
    return route.fulfill({
      json: { data: { items: [match ? closed : applicant], total: 1 } },
    })
  })
  const existing = {
    id: 'investigation-id',
    caseCode: 'DT-42',
    placedAt: submittedAt,
    placedBy: 'other-staff-id',
    releasedAt: null as string | null,
  }
  const holds: (typeof existing & { reason?: string })[] = [existing]
  const writes: string[] = []
  await page.route('**/admin/experts/identity-holds/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.split('identity-holds/')[1]
    if (request.method() === 'POST') {
      const { caseCode, reason } = request.postDataJSON()
      writes.push(path + ' ' + (caseCode ?? reason))
      if (path.endsWith('/release'))
        existing.releasedAt = '2026-12-02T00:00:00Z'
      else holds.push({ ...existing, id: 'new-id', caseCode: 'BT-0123456789ABCDEF', reason })
      return route.fulfill({ json: { success: true, data: 'hold-id' } })
    }
    const data =
      path === 'past-profile'
        ? [
            {
              documentId: 'front-id',
              kind: 'IDENTITY_FRONT',
              uploadedAt: submittedAt,
              submittedAt,
              holds,
            },
          ]
        : []
    return route.fulfill({ json: { success: true, data } })
  })
  await page.goto('/admin/experts/assignments')
  await page.getByRole('button', { name: /Quản lý giấy tờ/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Hồ sơ này chưa có giấy tờ định danh')
  await expect(dialog).not.toContainText(/chọn hồ sơ khác/i)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'Tra cứu giấy tờ' }).click()
  await dialog.getByRole('searchbox').fill('Minh An')
  await dialog.getByRole('button', { name: /Minh An/ }).click()
  await expect(dialog).toContainText('CCCD mặt trước')
  await expect(dialog.getByRole('button', { name: 'Chọn hồ sơ khác' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Bảo toàn', exact: true }).click()
  const reason = dialog.getByRole('textbox', { name: 'Lý do bảo toàn' })
  await reason.fill('   ')
  await expect(dialog.getByText('Xác nhận bảo toàn')).toBeDisabled()
  await reason.fill('  Cần đối chiếu hồ sơ  ')
  await dialog.getByText('Xác nhận bảo toàn').click()
  await expect(dialog).toContainText('2 lệnh đang giữ')
  await expect(dialog.getByText('BT-0123456789ABCDEF').first()).toBeVisible()
  await expect(dialog.getByText('Cần đối chiếu hồ sơ').first()).toBeVisible()
  await dialog.getByRole('button', { name: 'Gỡ lệnh' }).first().click()
  await expect(dialog).toContainText('DT-42')
  await dialog.getByText('Xác nhận gỡ lệnh').click()
  await expect(dialog).toContainText('1 lệnh đang giữ')
  const history = dialog.getByRole('button', { name: /Lịch sử bảo toàn/ })
  await expect(history).toHaveAttribute('aria-expanded', 'false')
  await history.click()
  await expect(history).toHaveAttribute('aria-expanded', 'true')
  await expect(dialog.locator('time[datetime="2026-12-02T00:00:00Z"]')).toBeVisible()
  await expect(history).toHaveCSS('outline-style', 'none')
  await expect(history).toHaveCSS('box-shadow', 'none')
  await expect(dialog.getByText('Đã gỡ lệnh', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Đang bảo toàn', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/đã đặt lệnh/).first()).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await history.click()
  await expect(history).toHaveAttribute('aria-expanded', 'false')
  await expect(dialog).not.toContainText(
    /past-profile|front-id|other-staff-id|UUID|EV-01/
  )
  expect(writes).toEqual([
    'past-profile/front-id Cần đối chiếu hồ sơ',
    'past-profile/front-id/investigation-id/release DT-42',
  ])
})

test('experts search clears and detail action opens the expert', async ({
  page,
}) => {
  await session(page)
  await page.route('**/api/v1/admin/experts/managed', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: 'managed-expert',
            applicationId: 'application-one',
            expertId: 'expert-one',
            displayName: 'Nguyễn Minh',
            email: 'expert@example.test',
            yearsExperience: 10,
            fields: [],
            serviceName: 'Xác minh bởi chuyên gia',
            status: 'APPROVED_FOR_SERVICE',
            acceptingRequests: true,
            fee: 1000000,
            capacity: 3,
            activeCases: 0,
            approvedAt: '2026-12-01',
            competencyReviewer: 'reviewer@example.test',
            history: [],
          },
        ],
      },
    })
  )
  await page.goto('/admin/experts')
  await expect(
    page.getByRole('button', { name: /^Xem chi tiết:/ }).first()
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/admin-experts-desktop.png',
    fullPage: true,
  })
  await page
    .getByRole('searchbox', {
      name: 'Tìm theo tên hoặc email chuyên gia',
      exact: true,
    })
    .fill('missing-expert-test')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page
    .getByRole('button', { name: 'Xóa bộ lọc', exact: true })
    .first()
    .click()
  await page
    .getByRole('button', { name: /^Xem chi tiết:/ })
    .first()
    .click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(
    page
      .getByRole('dialog')
      .getByRole('button', { name: 'Đóng', exact: true })
      .last()
  ).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1')
  await page.screenshot({ path: 'test-results/admin-expert-detail-modal.png' })
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/admin-experts-mobile.png',
    fullPage: true,
  })
})
