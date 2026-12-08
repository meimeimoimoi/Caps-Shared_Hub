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
