import { test, expect, type Page } from '@playwright/test'

async function mockBankReview(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'billing-admin',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: [
      'UserManage',
      'DisputeResolve',
      'PayoutManage',
      'BillingManage',
    ],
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
  await page.route('**/api/v1/auth/staff-verification/state', (route) =>
    route.fulfill({ json: { success: true, data: 'VERIFIED' } })
  )
  await page.route('**/api/v1/admin/users?*', (route) =>
    route.fulfill({
      json: {
        data: {
          total: 2,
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
            {
              id: 'expert',
              fullName: 'Trần Quốc Bảo',
              email: 'expert@example.test',
              roles: ['EXPERT'],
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
  let writes = 0
  await page.route('**/api/v1/admin/billing/bank-accounts**', async (route) => {
    if (route.request().method() !== 'GET') {
      writes++
      await route.fulfill({
        status: 400,
        json: { message: 'Blocked in preview' },
      })
      return
    }
    const client =
      new URL(route.request().url()).searchParams.get('owner') === 'CLIENT'
    await route.fulfill({
      json: {
        success: true,
        data: {
          items: [
            {
              id: 'bank-1',
              userId: client ? 'client' : 'expert',
              bankBin: '970436',
              bankName: 'Vietcombank',
              accountNumber: '000000001234',
              accountHolderName: 'NGUYEN MINH ANH',
              isDefault: true,
              status: 'UNVERIFIED',
              rejectionReason: null,
              reviewedBy: null,
              reviewedAt: null,
              createdAt: '2026-12-07T12:00:00Z',
              ownerEmail: client
                ? 'client@example.test'
                : 'expert@example.test',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        },
      },
    })
  })
  return () => writes
}

test('bank rows show an accessible orange detail icon for both account types', async ({ page }) => {
  const writes = await mockBankReview(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  for (const path of ['/admin/bank-accounts', '/admin/refund-accounts']) {
    await page.goto(path)
    const details = page.getByRole('button', { name: 'Xem chi tiết', exact: true })
    await expect(details).toBeVisible()
    await details.hover()
    await expect(page.getByRole('tooltip')).toHaveText('Xem chi tiết')
    await expect(details).toHaveCSS('background-color', 'rgb(204, 74, 0)')
    await expect(details.locator('svg')).toHaveCSS('color', 'rgb(255, 255, 255)')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await details.click()
    await expect(page.getByRole('dialog')).toContainText('000000001234')
  }
  expect(writes()).toBe(0)
})

test('bank review pages isolate approval, rejection and QR details', async ({
  page,
}) => {
  const writes = await mockBankReview(page)
  for (const path of ['/admin/bank-accounts', '/admin/refund-accounts']) {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(path)
    await expect(
      page.getByRole('button', { name: 'Xem chi tiết', exact: true })
    ).toBeVisible()
    await expect(page.locator('table')).not.toContainText('000000001234')
    const bell = page.getByRole('button', { name: /^Thông báo,/ })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await bell.click()
    await expect(page.locator('[popover]:popover-open')).toHaveCSS(
      'animation-name',
      'notification-enter'
    )
    await page.locator('[popover]:popover-open').evaluate(async (el) => {
      await Promise.all(
        el.getAnimations().map((animation) => animation.finished)
      )
    })
    await expect(page.locator('[popover]:popover-open')).toHaveCSS(
      'opacity',
      '1'
    )
    await page.keyboard.press('Escape')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const pageSearch = page.getByRole('combobox', {
      name: /Tìm trang chức năng/,
    })
    await pageSearch.fill('chuyen gia')
    await expect(page.getByRole('listbox')).toBeVisible()
    await expect(
      page.getByRole('option', { name: 'Quản lý chuyên gia' })
    ).toBeVisible()
    await pageSearch.press('ArrowDown')
    await expect(page.getByRole('option', { selected: true })).toHaveCount(1)
    await pageSearch.press('Escape')
    await expect(page.getByRole('listbox')).toHaveCount(0)
    await pageSearch.fill('')
    const beforeBell = await bell.boundingBox()
    await bell.click()
    await expect(page.locator('[popover]:popover-open')).toBeVisible()
    expect(await bell.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe(
      'none'
    )
    expect(
      await page
        .locator('[popover]:popover-open')
        .evaluate((el) => el.getAnimations().length)
    ).toBe(0)
    expect(await bell.boundingBox()).toEqual(beforeBell)
    await page.keyboard.press('Escape')
    await expect(page.locator('[popover]:popover-open')).toHaveCount(0)

    const searchBox = await page
      .getByRole('searchbox', { name: /Tìm tên, ngân hàng/ })
      .locator('..')
      .boundingBox()
    const statusBox = await page
      .getByRole('combobox', { name: /^Trạng thái/ })
      .boundingBox()
    const refreshBox = await page
      .getByRole('button', { name: 'Làm mới', exact: true })
      .boundingBox()
    expect(searchBox && statusBox && refreshBox).toBeTruthy()
    expect(Math.abs(searchBox!.y - statusBox!.y)).toBeLessThanOrEqual(1)
    expect(Math.abs(searchBox!.y - refreshBox!.y)).toBeLessThanOrEqual(1)
    expect(statusBox!.height).toBe(searchBox!.height)
    expect(refreshBox!.height).toBe(searchBox!.height)

    await page.locator('tbody tr').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('000000001234')
    await dialog.getByRole('button', { name: 'Quét QR', exact: true }).click()
    await expect(dialog.getByRole('img')).toBeVisible()
    await dialog.getByRole('button', { name: 'Xác minh', exact: true }).click()
    await expect(dialog).toContainText('Chỉ xác nhận khi')
    await dialog.getByRole('button', { name: 'Hủy', exact: true }).click()
    await dialog.getByRole('button', { name: 'Từ chối', exact: true }).click()
    await expect(
      dialog.getByRole('button', { name: 'Xác nhận từ chối', exact: true })
    ).toBeDisabled()
    await dialog.getByRole('textbox').fill('Tên chủ tài khoản không khớp')
    await expect(
      dialog.getByRole('button', { name: 'Xác nhận từ chối', exact: true })
    ).toBeEnabled()
    await page.setViewportSize({ width: 390, height: 844 })
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBeTruthy()
    await page.screenshot({
      path: `test-results/bank-review-${path.endsWith('refund-accounts') ? 'client' : 'expert'}-mobile.png`,
      fullPage: true,
    })
    await dialog.getByRole('button', { name: 'Hủy', exact: true }).click()
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.screenshot({
      path: `test-results/bank-review-${path.endsWith('refund-accounts') ? 'client' : 'expert'}-detail.png`,
      fullPage: true,
    })
    await dialog
      .getByRole('button', { name: 'Đóng', exact: true })
      .last()
      .click()
    await page.screenshot({
      path: `test-results/bank-review-${path.endsWith('refund-accounts') ? 'client' : 'expert'}-list.png`,
      fullPage: true,
    })
  }
  expect(writes()).toBe(0)
})
