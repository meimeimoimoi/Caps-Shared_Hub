import { test, expect, type Page } from '@playwright/test'

async function signIn(page: Page, permissions: string[]) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'pricing-ui-test',
    name: 'Người dùng',
    email: 'pricing@example.test',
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
  const answer = (url: string | RegExp, data: unknown) =>
    page.route(url, (route) => route.fulfill({ json: { success: true, data } }))
  await answer('**/api/v1/auth/refresh-token', { accessToken: 'test-token', expiresIn: 3600, user: backend })
  await answer('**/api/v1/users/me', backend)
  return answer
}

test('the expert reprices one document type and reads its history', async ({ page }) => {
  const answer = await signIn(page, [])
  await answer('**/api/v1/experts/me/context', {
    expertId: 'e1',
    displayName: 'Chuyên gia',
    email: 'pricing@example.test',
    accountStatus: 'ACTIVE',
    stage: 'ACTIVE',
    applicationStatus: 'ELIGIBLE',
    portalAccess: { allowed: true, reason: null, capabilities: ['profile.public', 'services.manage'] },
    generatedAt: '2026-12-18T00:00:00Z',
    version: '1',
    services: [{ serviceId: 'HUMAN_VERIFICATION', serviceName: 'Kiểm tra', qualificationStatus: 'APPROVED_FOR_SERVICE' }],
  })
  await answer('**/api/v1/experts/me/bio', {
    id: 'e1', displayName: 'Chuyên gia', title: 'Chuyên gia thuế', location: 'Hà Nội', bio: 'Rà soát hồ sơ thuế',
    yearsExperience: 8, fields: ['CORPORATE_INCOME_TAX'], highlights: '', services: [],
  })
  await answer(/\/api\/v1\/templates/, [
    { code: 'GT', name: 'Giải trình chi phí', expertFields: ['CORPORATE_INCOME_TAX'] },
    { code: 'TK', name: 'Tờ khai quyết toán thuế TNDN (Áp dụng đối với phương pháp doanh thu - chi phí)', expertFields: ['CORPORATE_INCOME_TAX'] },
    { code: 'KT', name: 'Báo cáo kiểm toán', expertFields: ['AUDIT'] },
  ])
  let offer = { documentType: 'GT', fee: 550000, accepting: true }
  await page.route('**/api/v1/experts/me/services', (route) =>
    route.fulfill({ json: { success: true, data: [{
      serviceCode: 'HUMAN_VERIFICATION', fee: 550000, turnaroundHours: 72, platformFeePercent: 40, netAmount: 330000,
      pendingPlatformFee: null, limits: { minFee: 100000, maxFee: 10000000, feeStep: 10000, changeWarningPercent: 50 }, types: [offer],
    }] } })
  )
  await answer('**/types/history', [
    { documentType: 'GT', oldFee: 550000, newFee: 550000, oldAccepting: false, newAccepting: true, changedAt: '2026-12-22T03:00:00Z' },
    { documentType: 'GT', oldFee: 550000, newFee: 550000, oldAccepting: true, newAccepting: false, changedAt: '2026-12-22T02:00:00Z' },
    { documentType: 'GT', oldFee: 1000000, newFee: 550000, oldAccepting: true, newAccepting: true, changedAt: '2026-12-21T02:00:00Z' },
  ])
  let sent: unknown
  await page.route('**/services/HUMAN_VERIFICATION/types/GT', (route) => {
    sent = route.request().postDataJSON()
    offer = { ...offer, ...(sent as object) }
    return route.fulfill({ json: { success: true, data: offer } })
  })

  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/expert/services/HUMAN_VERIFICATION/pricing')
  // The first type taken starts open
  await expect(page.getByText(/^Giá 1\.000\.000.*→ 550\.000/)).toBeVisible()
  await expect(page.getByText('Ngừng nhận', { exact: true })).toBeVisible()
  const save = page.getByRole('button', { name: 'Lưu', exact: true })
  await expect(save).toHaveCount(0)

  const price = page.getByLabel('Giá khách trả')
  await price.fill('605000')
  await save.click()
  await expect(page.getByText(/theo bước/)).toBeVisible()
  expect(sent).toBeUndefined()

  await price.fill('600000')
  await expect(price).toHaveValue('600.000')
  await expect(page.getByText(/^360\.000/)).toBeVisible()
  await page.screenshot({ path: 'test-results/expert-pricing.png', fullPage: true })
  await save.click()
  await expect(page.getByText('Đã lưu.')).toBeVisible()
  await expect(save).toHaveCount(0)
  expect(sent).toEqual({ fee: 600000, accepting: true })

  // Turning a type on opens its panel; it cannot be saved without a price, and Cancel restores it
  const take = page.getByRole('switch', { name: /Nhận làm Tờ khai/ })
  await take.click()
  // Only one panel at a time
  await expect(page.getByLabel('Giá khách trả')).toHaveCount(1)
  await save.click()
  await expect(page.getByText(/theo bước/)).toBeVisible()
  await page.setViewportSize({ width: 390, height: 900 })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await page.screenshot({ path: 'test-results/expert-pricing-mobile.png', fullPage: true })
  await page.getByRole('button', { name: 'Hủy', exact: true }).click()
  await expect(take).toHaveAttribute('aria-checked', 'false')
  await expect(save).toHaveCount(0)
})
