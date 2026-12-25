import { test, expect } from '@playwright/test'

const at = (hours: number) =>
  new Date(Date.now() + hours * 3_600_000).toISOString()
const reviewCase = (n: number, status: string, over: object = {}) => ({
  id: `0000000${n}-0000-0000-0000-000000000000`,
  status,
  citations: [],
  documentId: 'd1',
  sourceVersionId: 'v1',
  expertProfileId: 'e1',
  requesterUserId: 'client',
  serviceCode: 'HUMAN_VERIFICATION',
  fee: 500000,
  turnaroundHours: 24,
  problemDescription: `Hồ sơ số ${n}`,
  paymentDeadline: null,
  responseDeadline: null,
  deliveryDeadline: null,
  acceptanceDeadline: null,
  settlement: null,
  infoRequests: [],
  createdAt: at(-30),
  updatedAt: at(-n),
  ...over,
})

test('recent cases show the step and deadline while running and one line once closed', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'client',
    name: 'Khách',
    email: 'client@example.test',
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
  await answer('**/api/v1/review-cases', [
    reviewCase(1, 'IN_REVIEW', { deliveryDeadline: at(5) }),
    reviewCase(2, 'IN_REVIEW', { deliveryDeadline: at(-1) }),
    reviewCase(3, 'DISPUTED'),
    reviewCase(4, 'EXPERT_DECLINED'),
    reviewCase(5, 'COMPLETED'),
  ])
  await page.goto('/dashboard')

  const recent = page.getByRole('region', { name: 'Hồ sơ gần đây' })
  const row = (n: number) =>
    recent.getByRole('listitem').filter({ hasText: `Hồ sơ số ${n}` })
  await expect(row(1)).toContainText('Có kết quả trước')
  await expect(row(1).getByRole('img', { name: 'Bước 3 trên 4' })).toBeVisible()
  await expect(row(2)).toContainText('Đã quá hạn từ')
  await expect(row(3)).toContainText('Chờ quản trị viên kết luận')
  await expect(row(4)).toContainText('Chuyên gia từ chối')
  await expect(row(5)).toContainText('Hoàn tất')
  await expect(row(5).getByRole('img')).toHaveCount(0)
})
