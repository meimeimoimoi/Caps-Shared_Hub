import { test, expect } from '@playwright/test'

const caseId = '00000000-0000-0000-0000-000000000003'
const violation = (kind: string, points: number) => ({
  reviewCaseId: caseId,
  kind,
  points,
  occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
  counted: true,
  excusedAt: null,
  excusedReason: null,
  excuseRequest: null,
  excuseRequestedAt: null,
  excuseDeclinedAt: null,
  excuseFiles: [],
})

test('two faults of one case add up and only the delivery one can be excused', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'expert',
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
    portalAccess: { allowed: true, reason: null, capabilities: ['services.manage'] },
    generatedAt: '2026-12-01T00:00:00Z',
    version: '1',
    services: [],
  })
  await answer('**/api/v1/experts/me/availability', {
    capacity: 3,
    activeCases: 0,
    maxCapacity: 20,
    services: [],
  })
  const list = {
    points: 3,
    excusesLeft: 2,
    windowDays: 90,
    items: [violation('DISPUTE_UPHELD', 2), violation('LATE', 1)],
  }
  await answer('**/api/v1/experts/me/violations', list)
  let asked = ''
  await page.route('**/excuse-request?*', (route) => {
    asked = route.request().url()
    return route.fulfill({ json: { success: true, data: list } })
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/expert/availability')

  const rows = page.getByRole('listitem').filter({ hasText: 'Hồ sơ' }).filter({ hasText: 'điểm' })
  const upheld = rows.filter({ hasText: 'Khiếu nại được chấp nhận' })
  const late = rows.filter({ hasText: 'Giao trễ' })
  await expect(page.getByText('3 điểm / 90 ngày')).toBeVisible()
  await expect(upheld).toHaveCount(1)
  await expect(late).toHaveCount(1)
  await expect(upheld.getByText('Xin miễn điểm vi phạm')).toHaveCount(0)

  await late.getByText('Xin miễn điểm vi phạm').click()
  await late.getByLabel('Lý do (bắt buộc)').fill('Nằm viện')
  await late.getByRole('button', { name: 'Gửi yêu cầu' }).click()
  await expect.poll(() => asked).toContain(`${caseId}/excuse-request?kind=LATE`)
  await page.screenshot({ path: process.env.SHOT ?? 'test-results/violations.png' })
})
