import { test, expect } from '@playwright/test'

test('expert reports support filters, detail investigation and audited closure', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'report-admin',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: ['UserManage', 'DisputeResolve'],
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
          total: 1,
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
  const rows = [1, 2, 3].map((n) => ({
    id: `report-${n}`,
    reviewCaseId: `e6a00000-0000-4000-8000-00000000000${n}`,
    expertUserId: 'expert',
    // The second one was filed by the system
    reporterUserId: n === 2 ? '00000000-0000-0000-0000-000000000000' : 'client',
    reason:
      n === 1
        ? 'Chuyên gia đề nghị chuyển khoản và trao đổi ngoài nền tảng.'
        : 'Khách hàng đề nghị kiểm tra việc đối chiếu chứng từ trong hồ sơ.',
    createdAt: `2026-12-07T0${8 - n}:00:00Z`,
    closedBy: n === 3 ? user.id : null,
    closedAt: n === 3 ? '2026-12-07T09:00:00Z' : null,
    outcome: n === 3 ? 'Đã kiểm tra nội dung trao đổi và xử lý báo cáo.' : null,
  }))
  let failList = true
  let failClose = true
  let writes = 0
  await page.route('**/api/v1/admin/review-cases/reports?*', (route) => {
    const closed =
      new URL(route.request().url()).searchParams.get('closed') === 'true'
    if (!closed && failList)
      return route.fulfill({ status: 503, json: { message: 'Unavailable' } })
    return route.fulfill({
      json: {
        success: true,
        data: rows.filter((row) => !!row.closedAt === closed),
      },
    })
  })
  await page.route('**/api/v1/admin/review-cases/*/messages', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 200))
    return route.fulfill({
      json: {
        data: [
          {
            id: 'message',
            senderRole: 'CLIENT',
            content: 'Tôi đề nghị trao đổi và thanh toán trên nền tảng.',
            createdAt: '2026-12-07T08:00:00Z',
          },
        ],
      },
    })
  })
  await page.route(
    '**/api/v1/admin/review-cases/*/report/close',
    async (route) => {
      writes++
      await new Promise((resolve) => setTimeout(resolve, 200))
      if (failClose)
        return route.fulfill({ status: 503, json: { message: 'Unavailable' } })
      // A case can hold the client's report and the system's: the body says which one to close
      const record = rows.find(
        (row) => row.id === route.request().postDataJSON().reportId
      )!
      record.closedAt = '2026-12-08T09:00:00Z'
      record.closedBy = user.id
      record.outcome = route.request().postDataJSON().outcome
      return route.fulfill({ json: { success: true, data: {} } })
    }
  )
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto('/admin/expert-reports')
  await expect(page.locator('main').getByRole('alert').first()).toBeVisible()
  await expect(
    page.getByText('Không có báo cáo nào đang chờ.', { exact: true })
  ).toHaveCount(0)
  failList = false
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  const tableRows = page.locator('main table tbody tr')
  await expect(tableRows).toHaveCount(2)
  await expect(tableRows.getByText('Hệ thống', { exact: true })).toBeVisible()
  await expect(page.locator('main table th')).toHaveCount(6)
  for (const width of [1920, 1536, 1440, 1280]) {
    await page.setViewportSize({ width, height: 1080 })
    const scrollArea = page.locator('main table').locator('..')
    if (width >= 1440)
      await expect
        .poll(() =>
          scrollArea.evaluate(
            (element) => element.scrollWidth <= element.clientWidth
          )
        )
        .toBe(true)
    const action = tableRows
      .first()
      .getByRole('link', { name: 'Xem chi tiết', exact: true })
    await expect
      .poll(() =>
        action.evaluate((element) => {
          const box = element.getBoundingClientRect()
          return box.left >= 0 && box.right <= innerWidth
        })
      )
      .toBe(true)
    for (const index of [0, 1, 2, 3, 4, 5])
      await expect
        .poll(() =>
          tableRows
            .first()
            .locator('td')
            .nth(index)
            .evaluate((cell) => cell.scrollWidth <= cell.clientWidth)
        )
        .toBe(true)
  }
  await page.setViewportSize({ width: 1536, height: 960 })

  await page.screenshot({
    path: 'test-results/expert-reports-list.png',
    fullPage: true,
  })
  const search = page.getByPlaceholder(
    'Tìm mã hồ sơ, người báo cáo, chuyên gia hoặc nội dung'
  )
  await search.fill('khong-co-du-lieu-ui')
  await expect(
    page.getByText('Không có báo cáo phù hợp với bộ lọc', { exact: true })
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Xóa bộ lọc', exact: true })
    .last()
    .click()
  await tableRows.first().locator('td').nth(1).click()
  await expect(page).toHaveURL(/report=report-1/)
  await expect(
    page.getByRole('heading', { name: 'Nội dung báo cáo', exact: true })
  ).toBeVisible()
  await expect(page.getByText('Nguyễn Minh Anh', { exact: true })).toBeVisible()
  await page.getByText('Tin nhắn hồ sơ', { exact: true }).click()
  await expect(
    page.getByText('Tôi đề nghị trao đổi và thanh toán trên nền tảng.', {
      exact: true,
    })
  ).toBeVisible()
  await page.locator('main form button[type=submit]').click()
  await expect(page.locator('main form').getByRole('alert')).toBeVisible()
  await page
    .locator('main form textarea')
    .fill(
      'Đã kiểm tra tin nhắn, đối chiếu thông tin và ghi nhận biện pháp xử lý.'
    )
  await page.locator('main form button[type=submit]').click()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.getByRole('heading', { name: 'Xác nhận đóng báo cáo' })
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/expert-report-confirmation.png',
    fullPage: true,
  })
  await dialog
    .getByRole('button', { name: 'Đóng báo cáo', exact: true })
    .click()
  await expect(dialog.getByRole('alert')).toHaveText(
    'Chưa đóng được báo cáo. Vui lòng thử lại.'
  )
  failClose = false
  await dialog
    .getByRole('button', { name: 'Đóng báo cáo', exact: true })
    .click()
  await expect(dialog).toHaveCount(0)
  await expect(
    page.getByRole('heading', { name: 'Kết quả xử lý', exact: true })
  ).toBeVisible()
  await expect(page.locator('main form textarea')).toHaveCount(0)
  await page.screenshot({
    path: 'test-results/expert-report-detail.png',
    fullPage: true,
  })
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click()
  await expect(tableRows).toHaveCount(1)
  await page.getByRole('combobox', { name: /^Trạng thái/ }).click()
  await page.getByRole('option', { name: 'Đã đóng', exact: true }).click()
  await expect(tableRows).toHaveCount(2)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    )
    .toBe(true)
  for (const index of [0, 1, 2, 3])
    await expect
      .poll(() =>
        tableRows
          .first()
          .locator('td')
          .nth(index)
          .evaluate((cell) => cell.scrollWidth <= cell.clientWidth)
      )
      .toBe(true)
  await expect
    .poll(() =>
      tableRows
        .first()
        .getByRole('link', { name: 'Xem chi tiết', exact: true })
        .evaluate(
          (element) => element.getBoundingClientRect().right <= innerWidth
        )
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/expert-reports-list-mobile.png',
    fullPage: true,
  })
  await tableRows.first().locator('td').nth(2).click()
  await expect(
    page.getByRole('heading', { name: 'Nội dung báo cáo', exact: true })
  ).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/expert-report-detail-mobile.png',
    fullPage: true,
  })
  expect(writes).toBe(2)
})
