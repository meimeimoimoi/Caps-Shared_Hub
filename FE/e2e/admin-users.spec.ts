import { test, expect } from '@playwright/test'

test('user and locked-account lists support filtering, details and truthful empty states', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'directory-admin',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: ['UserManage'],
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
  let includeLocked = true
  let longContent = false
  await page.route('**/api/v1/admin/users?*', (route) => {
    const active = {
      id: 'active-one',
      fullName: 'Nguyễn Minh',
      email: 'minh@example.test',
      phone: '0912345678',
      roles: ['USER'],
      status: 'ACTIVE',
      createdAt: '2026-12-01',
      lastSignInAt: '2026-12-02',
      suspendedReason: null,
    }
    const items = [
      longContent
        ? {
            ...active,
            fullName: 'Nguyễn Hoàng Minh Châu tên dài để kiểm tra bố cục',
            email: 'a-very-long-email-address-for-layout-checking@example.test',
            roles: ['SYSTEM_ADMIN', 'KNOWLEDGE_ADMIN'],
            status: 'PENDING_VERIFICATION',
          }
        : active,
      ...(includeLocked
        ? [
            {
              ...active,
              id: 'locked-one',
              fullName: 'Trần Anh',
              email: 'anh@example.test',
              status: 'SUSPENDED',
              suspendedReason: 'Cần xác minh thông tin tài khoản',
              suspendedAt: '2026-12-01',
            },
          ]
        : []),
    ]
    return route.fulfill({ json: { data: { items, total: items.length } } })
  })
  await page.goto('/admin/users')
  if (process.env.VITE_STAFF_VERIFICATION === 'true') {
    await page.route('**/api/v1/admin/users/invite', route => route.fulfill({status:204}))
    await page.getByRole('button', {name: 'Mời nhân viên'}).click()
    const modal = page.getByRole('dialog')
    await modal.getByLabel('Họ và tên').fill('Nhân viên mẫu')
    await modal.getByLabel('Email công việc').fill('staff@example.test')
    const sent = page.waitForRequest('**/api/v1/admin/users/invite')
    await modal.getByRole('button', {name: 'Gửi lời mời'}).click()
    expect((await sent).postDataJSON()).toEqual({email:'staff@example.test',fullName:'Nhân viên mẫu',role:'AUTHOR_REVIEWER'})
    await expect(modal).toBeHidden()
  }
  await expect(
    page.getByRole('columnheader', { name: 'Thao tác', exact: true })
  ).toBeVisible()
  await page
    .getByRole('row')
    .filter({ hasText: 'minh@example.test' })
    .getByRole('cell')
    .nth(1)
    .click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(
    page.getByRole('dialog').getByText('0912345678', { exact: true })
  ).toBeVisible()
  await page.screenshot({ path: 'test-results/admin-user-detail.png' })
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Gửi email đặt lại mật khẩu', exact: true })
    .click()
  await expect(
    page
      .getByRole('dialog')
      .getByRole('heading', {
        name: 'Gửi email đặt lại mật khẩu?',
        exact: true,
      })
  ).toBeVisible()
  await page.getByRole('dialog').getByRole('textbox').fill('abc')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Gửi email', exact: true })
    .click()
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  await page.screenshot({ path: 'test-results/admin-user-reset-confirm.png' })
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Hủy', exact: true })
    .click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Khóa tài khoản', exact: true })
    .click()
  await expect(page.getByRole('dialog').getByRole('textbox')).toBeVisible()
  await page.screenshot({ path: 'test-results/admin-user-lock-confirm.png' })
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Hủy', exact: true })
    .click()
  await page.keyboard.press('Escape')
  await page
    .getByRole('searchbox', { name: 'Tìm theo tên hoặc email', exact: true })
    .fill('minh@example.test')
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page
    .getByRole('button', { name: 'Xóa bộ lọc', exact: true })
    .first()
    .click()
  await expect(page.locator('tbody tr')).toHaveCount(2)
  await page.screenshot({
    path: 'test-results/admin-users-page.png',
    fullPage: true,
  })
  await page.goto('/admin/users/locked')
  await expect(page.getByRole('heading', { name: /Trần Anh/ })).toBeVisible()
  await page
    .getByRole('searchbox', { name: 'Tìm theo tên hoặc email', exact: true })
    .fill('missing-user')
  await expect(
    page.getByText('Không có tài khoản phù hợp với bộ lọc', { exact: true })
  ).toBeVisible()
  await page
    .getByRole('button', { name: 'Xóa bộ lọc', exact: true })
    .first()
    .click()
  includeLocked = false
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  await expect(
    page.getByText('Không có tài khoản nào đang bị khóa.', { exact: true })
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/admin-locked-empty.png',
    fullPage: true,
  })
  longContent = true
  await page.goto('/admin/users')
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  const email = page.locator(
    'tbody span[title="a-very-long-email-address-for-layout-checking@example.test"]'
  )
  await expect(email).toBeVisible()
  await expect(email).toHaveCSS('text-overflow', 'ellipsis')
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        )
      )
      .toBe(true)
    expect(
      await page
        .locator('tbody td')
        .evaluateAll((cells) =>
          cells.every((cell) => cell.scrollWidth <= cell.clientWidth + 1)
        )
    ).toBe(true)
    await page.screenshot({
      path: `test-results/admin-users-aligned-${width}.png`,
      fullPage: true,
    })
  }
})
