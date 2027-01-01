import { test, expect } from '@playwright/test'

test('dispute detail distinguishes waiting, ready and resolved states without submitting', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'ui-admin',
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
  await page.route('**/api/v1/auth/staff-verification/state', (route) =>
    route.fulfill({ json: { success: true, data: 'VERIFIED' } })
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
  await page.route('**/api/v1/marketplace/experts/expert', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          expertId: 'expert',
          displayName: 'Trần Quốc Bảo',
          fields: [],
          services: [],
          freeSlots: 2,
        },
      },
    })
  )
  const id = 'e6a00000-0000-4000-8000-000000000001'
  const stamp = (hours: number) =>
    new Date(Date.now() + hours * 3600000).toISOString()
  let state: 'waiting' | 'ready' | 'resolved' = 'waiting'
  let writes = 0
  let legacyAttachmentReads = 0
  const version = (kind: string, vat: string) => ({
    kind,
    createdAt: stamp(-50),
    fileName: null,
    content: { vat },
    result: kind === 'ORIGINAL' ? null : 'VERIFIED',
    summary: kind === 'ORIGINAL' ? null : `Tóm tắt ${kind}`,
    cannotVerifyReason: null,
    citations: [],
    contentHash: 'x',
    hashMatches: kind === 'ORIGINAL' ? null : true,
  })
  await page.route(`**/api/v1/admin/review-cases/${id}/evidence`, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          versions: [
            version('ORIGINAL', '8%'),
            version('DELIVERY', '9%'),
            version('FIXED', '10%'),
          ],
          fix: {
            items: [
              { error: 'Sai thuế suất', fixed: true, reply: 'Đã sửa 10%' },
            ],
            requestedAt: stamp(-40),
            dueAt: stamp(-20),
            answeredAt: stamp(-30),
          },
          steps: [
            {
              fromStatus: 'AWAITING_ACCEPTANCE',
              toStatus: 'AWAITING_FIX',
              actor: 'CLIENT',
              note: null,
              at: stamp(-40),
            },
          ],
          fileOpens: [
            { role: 'EXPERT', fileName: 'to-khai.pdf', openedAt: stamp(-45) },
          ],
        },
      },
    })
  )
  await page.route('**/api/v1/admin/review-cases/disputes?*', (route) => {
    const closed =
      new URL(route.request().url()).searchParams.get('closed') === 'true'
    const show = closed === (state === 'resolved')
    return route.fulfill({
      json: {
        success: true,
        data: show
          ? [
              {
                reviewCaseId: id,
                requesterUserId: 'client',
                requesterEmail: 'client@example.test',
                expertProfileId: 'expert',
                fee: 2500000,
                platformFeePct: 40,
                // Contract 1.4: an upheld dispute refunds half and the rest splits as booked
                ifUpheld: {
                  clientRefund: 1250000,
                  platformFee: 500000,
                  expertAmount: 750000,
                },
                ifRejected: {
                  clientRefund: 0,
                  platformFee: 1000000,
                  expertAmount: 1500000,
                },
                assignedToMe: state !== 'resolved',
                sourceFileName: 'Ho-so-thue-2026.pdf',
                result: 'VERIFIED',
                reviewSummary:
                  'Đã rà soát căn cứ pháp lý và đối chiếu chứng từ, cần xác nhận phần phân bổ chi phí.',
                overdue: false,
                dispute: {
                  id: 'dispute',
                  reason: 'DELIVERABLE_INCOMPLETE',
                  description:
                    'Khách hàng yêu cầu đối chiếu lại phần phân bổ chi phí và các chứng từ trong hồ sơ.',
                  status: state === 'resolved' ? 'RESOLVED' : 'OPEN',
                  openedAt: stamp(-12),
                  decideBy: stamp(36),
                  extended: false,
                  expertStatement:
                    state === 'ready'
                      ? 'Đã bổ sung căn cứ và tài liệu đối chiếu theo yêu cầu.'
                      : null,
                  statementDueBy: stamp(12),
                  closedAt: state === 'resolved' ? stamp(-1) : null,
                  refundPct: state === 'resolved' ? 50 : null,
                  resolutionNote:
                    state === 'resolved'
                      ? 'Đã kiểm tra và chấp thuận hoàn một phần phí.'
                      : null,
                },
              },
            ]
          : [],
      },
    })
  })
  await page.route(
    `**/api/v1/admin/review-cases/${id}/attachments`,
    (route) => {
      legacyAttachmentReads++
      return route.fulfill({
        json: {
          success: true,
          data: [
            {
              id: 'paper-1',
              fileName: 'so-doanh-thu.pdf',
              contentType: 'application/pdf',
              sizeBytes: 2048,
              uploadedBy: 'client',
              uploadedAt: '2026-01-01T00:00:00Z',
              paperName: 'Sổ doanh thu, chi phí',
            },
          ],
        },
      })
    }
  )
  await page.route(`**/api/v1/admin/review-cases/${id}/dispute/**`, (route) => {
    writes++
    return route.fulfill({ status: 400, json: {} })
  })
  await page.route(
    `**/api/v1/admin/review-cases/${id}/dispute/files`,
    (route) =>
      route.fulfill({
        json: {
          success: true,
          data: {
            assignedToMe: true,
            canClaim: false,
            originalsUnlockedUntil: null,
            files: [],
          },
        },
      })
  )
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.goto(`/admin/disputes/${id}`)
  await expect(page.getByText('Nguyễn Minh Anh', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Mở tài liệu gốc của vụ' })
  ).toBeVisible()
  await expect(
    page.getByText('Sổ doanh thu, chi phí', { exact: true })
  ).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Tải bản gốc' })).toHaveCount(0)
  // The three locked versions, each compared with the one before it
  await expect(
    page.getByText('Bản gốc của khách hàng', { exact: true })
  ).toBeVisible()
  await expect(page.getByText('Nội dung còn nguyên')).toHaveCount(2)
  await page.getByText('So sánh với: Bản chuyên gia bàn giao lần đầu').click()
  await expect(page.getByText(/→\s*10%/)).toBeVisible()
  await expect(page.getByText('Đã sửa 10%')).toBeVisible()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByText('2.500.000 ₫', { exact: true })).toBeVisible()
  await page.screenshot({
    path: 'test-results/dispute-review-waiting.png',
    fullPage: true,
  })
  await page
    .getByRole('button', { name: 'Gia hạn quyết định', exact: true })
    .click()
  const extension = page.getByRole('dialog')
  const extendButton = extension.getByRole('button', {
    name: 'Gia hạn quyết định',
    exact: true,
  })
  await expect(extendButton).toBeDisabled()
  await extension.getByRole('textbox').fill('ngắn')
  await extension.getByRole('textbox').blur()
  await expect(extension.getByRole('alert')).toBeVisible()
  await extension
    .getByRole('textbox')
    .fill('Cần thêm thời gian đối chiếu các chứng từ bổ sung.')
  await expect(extendButton).toBeEnabled()
  await page.screenshot({
    path: 'test-results/dispute-extension-modal.png',
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      extension.evaluate(
        (element) => element.scrollWidth <= element.clientWidth
      )
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/dispute-extension-modal-mobile.png',
    fullPage: true,
  })
  await extension.getByRole('button', { name: 'Hủy', exact: true }).click()
  await page.setViewportSize({ width: 1920, height: 1080 })
  state = 'ready'
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  await expect(page.getByRole('radio')).toHaveCount(2)
  await page.getByRole('radio').first().check()
  await page
    .locator('form textarea')
    .fill('Đã đối chiếu đầy đủ chứng từ và nội dung khiếu nại.')
  await page.locator('form button[type=submit]').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  const confirmation = page.getByRole('dialog')
  await expect(
    confirmation.getByRole('heading', { name: 'Xác nhận quyết định' })
  ).toBeVisible()
  await expect(
    confirmation.getByText('1.250.000 ₫', { exact: true })
  ).toHaveCount(1)
  await expect(
    confirmation.getByText('750.000 ₫', { exact: true })
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/dispute-decision-modal.png',
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      confirmation.evaluate(
        (element) => element.scrollWidth <= element.clientWidth
      )
    )
    .toBe(true)
  await expect(
    confirmation.getByRole('button', { name: 'Ra quyết định', exact: true })
  ).toBeVisible()
  await page.screenshot({
    path: 'test-results/dispute-decision-modal-mobile.png',
    fullPage: true,
  })

  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Hủy', exact: true })
    .click()
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.getByRole('radio').last().check()
  await page.locator('form button[type=submit]').click()
  await expect(
    page.getByRole('dialog').getByText('1.500.000 ₫', { exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('dialog').getByText('1.000.000 ₫', { exact: true })
  ).toBeVisible()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Hủy', exact: true })
    .click()
  await page.screenshot({
    path: 'test-results/dispute-review-ready.png',
    fullPage: true,
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/dispute-review-mobile.png',
    fullPage: true,
  })
  state = 'resolved'
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByText('2.500.000 ₫', { exact: true })).toBeVisible()
  await page.getByText('Nhật ký xử lý', { exact: true }).click()
  await expect(
    page.getByText(/Đã kiểm tra và chấp thuận hoàn một phần phí/)
  ).toBeVisible()
  expect(writes).toBe(0)
  expect(legacyAttachmentReads).toBe(0)
})
