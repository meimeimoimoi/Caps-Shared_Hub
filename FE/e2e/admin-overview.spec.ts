import { test, expect, type Page } from '@playwright/test'

async function prepareAdmin(page: Page) {
  const user = {
    id: 'admin-overview-test',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: [
      'UserManage',
      'ExpertApprove',
      'PayoutManage',
      'PricingManage',
    ],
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
  return backend
}

test('staff verification precedes dashboard access and device management', async ({ page }) => {
  test.skip(process.env.VITE_STAFF_VERIFICATION !== 'true')
  const backend = await prepareAdmin(page)
  let verified = false
  await page.addInitScript(() => {
    Object.defineProperty(navigator.credentials, 'get', {
      value: async () => Object.create(PublicKeyCredential.prototype, {
        toJSON: { value: () => ({ id: 'test-key' }) },
      }),
    })
  })
  await page.route(/\/api\/v1\//, async (route) => {
    const path = new URL(route.request().url()).pathname
    const ok = (data: unknown) => route.fulfill({ json: { success: true, data } })
    if (path.endsWith('/users/me')) return ok(backend)
    if (path.endsWith('/auth/refresh-token'))
      return ok({ accessToken: 'test-token', expiresIn: 3600, user: backend })
    if (path.endsWith('/staff-verification/state')) return ok(verified ? 'VERIFIED' : 'VERIFY')
    if (path.endsWith('/staff-verification/add-device'))
      return route.fulfill({status:403,json:{code:'STAFF_ACTION_VERIFICATION_REQUIRED'}})
    if (path.endsWith('/staff-verification/recovery'))
      return ok(new URL(route.request().url()).searchParams.has('search')
        ? [{id:'staff-id',name:'Nguyễn An',email:'an@example.test',requestId:null,waiting:false}]
        : [])
    if (path.endsWith('/staff-verification/begin'))
      return ok({ id: 'test', options: { challenge: 'dGVzdA' } })
    if (path.endsWith('/staff-verification/finish')) {
      verified = true
      return ok({ proof: null })
    }
    return route.fulfill({
      status: verified ? 503 : 403,
      json: { success: false, code: verified ? 'UNAVAILABLE' : 'STAFF_VERIFICATION_REQUIRED' },
    })
  })
  await page.goto('/admin')
  await expect(page).toHaveURL(/login\/verify/)
  await expect(page.getByRole('heading', {name: 'Xác minh danh tính'})).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Chờ phê duyệt cuối')).toHaveCount(0)
  await page.getByRole('button', { name: /Xác minh ngay/ }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByText('Chờ phê duyệt cuối').first()).toBeVisible()
  await expect(page.getByText('Quản lý thiết bị xác minh')).toHaveCount(0)
  await page.goto('/admin/account')
  await page.getByText('Quản lý thiết bị xác minh', { exact: true }).click()
  await expect(page.getByText('Thêm thiết bị cho tài khoản của tôi')).toBeVisible()
  await page.getByText('Thêm thiết bị cho tài khoản của tôi').click()
  const dialog = page.getByRole('dialog', {name:'Xác nhận thêm thiết bị'})
  await expect(dialog.getByText(/xác minh bằng thiết bị đã đăng ký/)).toBeVisible()
  await expect(dialog.locator('details, code')).toHaveCount(0)
  await dialog.getByRole('button',{name:'Hủy'}).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Không xác minh được/)).toBeHidden()
  await page.route('**/staff-verification/add-device', route => route.fulfill({status:503}))
  await page.getByText('Thêm thiết bị cho tài khoản của tôi').click()
  const errorToast = page.locator('[popover="manual"]').filter({hasText:/Không xác minh được/})
  await expect(errorToast.getByRole('alert')).toBeVisible()
  await errorToast.getByRole('button').click()
  await expect(errorToast).toBeHidden()
  const recovery = page.locator('button[aria-controls="staff-recovery"]')
  await recovery.click()
  await expect(page.getByText(/Chưa có yêu cầu chờ duyệt/)).toBeVisible()
  await page.getByLabel('Tìm nhân viên theo tên hoặc email').fill('An')
  await page.getByRole('button',{name:/Nguyễn An/}).click()
  await expect(page.getByRole('button',{name:'Tạo yêu cầu phục hồi'})).toBeVisible()
  await expect(recovery).toHaveCSS('outline-style', 'none')
  await recovery.click()
  await expect(recovery).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: 'Xác minh ngay' })).toHaveCount(0)
})

test('first sign-in opens activation before the workspace', async ({
  page,
}) => {
  test.skip(process.env.VITE_STAFF_VERIFICATION !== 'true')
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0) Chrome' })
  })
  const backend = await prepareAdmin(page)
  await page.route(/\/api\/v1\//, async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/staff-verification/state'))
      return route.fulfill({ json: { success: true, data: 'ENROLL' } })
    if (path.endsWith('/staff-verification/activation'))
      return route.fulfill({ status: 204 })
    if (path.endsWith('/auth/refresh-token') || path.endsWith('/users/me'))
      return route.fulfill({
        json: {
          success: true,
          data: path.endsWith('/users/me')
            ? backend
            : { accessToken: 'test-token', expiresIn: 3600, user: backend },
        },
      })
    return route.fulfill({
      status: 403,
      json: { success: false, code: 'STAFF_VERIFICATION_REQUIRED' },
    })
  })
  await page.goto('/admin')
  await expect(page).toHaveURL(/login\/verify/)
  await expect(page.getByRole('heading', {name:'Thiết lập lần đầu'})).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
    const boxes=page.getByRole('group',{name:'Mã kích hoạt'}).getByRole('textbox')
    await expect(boxes).toHaveCount(6)
    const code=boxes.first()
    await expect(code).toBeEnabled()
    const setup=page.getByRole('button',{name:'Thiết lập xác minh',exact:true})
    await expect(setup).toBeDisabled()
    await code.fill('1')
    await expect(boxes.nth(1)).toBeFocused()
    await code.fill('123456')
    await expect(boxes.last()).toHaveValue('6')
    await expect(page.getByRole('button',{name:'Tiếp tục trên thiết bị'})).toBeEnabled()
    await expect(page.getByText('Save another way')).toBeVisible()
    await expect(page.getByText('Windows Hello or external security key')).toBeVisible()
    const resend = page.waitForRequest('**/staff-verification/activation?resend=true')
    await page.getByRole('button', { name: 'Gửi lại mã' }).click()
    expect((await resend).method()).toBe('POST')
    await expect(page.getByText(/Đã yêu cầu gửi mã mới/)).toBeVisible()
    await expect(code).toHaveValue('')
    await expect(setup).toBeDisabled()
    await expect(page.getByRole('button',{name:/Gửi lại sau/})).toBeDisabled()
    await expect(page.getByText('Thêm thiết bị cho tài khoản của tôi')).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    )
    .toBe(true)
})

test('overview preserves available metrics, retries failures and fits mobile', async ({
  page,
}) => {
  test.setTimeout(60000)
  const backend = await prepareAdmin(page)
  let failStats = false
  let statsCalls = 0
  let growthCalls = 0
  await page.route(/\/api\/v1\//, async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/staff-verification/state'))
      return route.fulfill({ json: { success: true, data: 'VERIFIED' } })
    if (path.endsWith('/billing/stats') || path.endsWith('/users/stats'))
      growthCalls++
    if (path.endsWith('/auth/refresh-token'))
      return route.fulfill({
        json: {
          success: true,
          data: { accessToken: 'test-token', expiresIn: 3600, user: backend },
        },
      })
    if (path.endsWith('/users/me'))
      return route.fulfill({ json: { success: true, data: backend } })
    if (path.endsWith('/experts/stats')) {
      statsCalls++
      await new Promise((resolve) => setTimeout(resolve, 600))
      if (!failStats)
        return route.fulfill({
          json: {
            success: true,
            data: {
              servingExperts: 82,
              suspendedExperts: 2,
              periods: [{ start: '2026-12-01', partial: true, newExperts: 7 }],
            },
          },
        })
    }
    return route.fulfill({
      status: 503,
      json: { success: false, message: 'Service unavailable' },
    })
  })
  await page.goto('/admin')
  await expect(
    page.getByRole('heading', { name: 'Tổng quan', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Đang cập nhật…', exact: true })
  ).toBeVisible()
  await expect(
    page.locator('main a[href="/admin/experts"]').filter({ hasText: '82' })
  ).toBeVisible()
  await expect(
    page.getByText(
      'Một số nguồn dữ liệu chưa tải được. Các số liệu đã tải vẫn được hiển thị.'
    )
  ).toBeVisible({ timeout: 30000 })
  await expect(
    page.getByText('Chưa tải được lịch thay đổi. Hãy thử làm mới.')
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/admin-overview-desktop.png',
    fullPage: true,
  })
  // The work panel keeps its space while loading and goes once no work is found; measure after that
  await expect(
    page.getByRole('heading', { name: 'Cần xử lý ngay', exact: true })
  ).toBeHidden()
  const requestsBeforeSwitch = growthCalls
  const growthTop = await page
    .getByRole('heading', { name: 'Tăng trưởng', exact: true })
    .evaluate((element) => element.getBoundingClientRect().top + window.scrollY)
  await page.getByRole('button', { name: 'Theo quý', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Theo quý', exact: true })
  ).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Theo tháng', exact: true }).click()
  expect(growthCalls).toBe(requestsBeforeSwitch)
  expect(
    await page
      .getByRole('heading', { name: 'Tăng trưởng', exact: true })
      .evaluate(
        (element) => element.getBoundingClientRect().top + window.scrollY
      )
  ).toBe(growthTop)
  await expect(
    page.getByRole('button', { name: 'Theo tháng', exact: true })
  ).toHaveCSS('outline-style', 'none')
  failStats = true
  const previous = statsCalls
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  await expect.poll(() => statsCalls).toBeGreaterThan(previous)
  await expect(
    page.locator('main a[href="/admin/experts"]').filter({ hasText: '82' })
  ).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/admin-overview-mobile.png',
    fullPage: true,
  })
})
