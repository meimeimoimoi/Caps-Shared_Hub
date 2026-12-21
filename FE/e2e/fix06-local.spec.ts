import { expect, test, type Page } from '@playwright/test'
import { gateway } from './support/gateway'

test.skip(
  process.env.VITE_FIX06_CLOSURE !== 'true',
  'Requires the isolated FIX06 dev environment'
)

async function prepare(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { user } = await gateway(page)
  user.roles.push('SYSTEM_ADMIN')
  user.permissions.push('ExpertApprove', 'UserManage')
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const send = (data: unknown) =>
      route.fulfill({ json: { success: true, data } })
    if (path.endsWith('/billing/wallet'))
      return send({ balance: 50000, held: 200 })
    if (path.endsWith('/billing/wallet/payments'))
      return send([{ status: 'PENDING', amount: 47000 }])
    if (path.endsWith('/review-cases'))
      return send([{ status: 'DISPUTED' }, { status: 'COMPLETED' }])
    return route.fallback()
  })
  return user
}

test.beforeEach(async ({ context }) => {
  await context.route('**/*', (route) =>
    new URL(route.request().url()).hostname === 'localhost'
      ? route.continue()
      : route.abort()
  )
})

test('closure requires informed consent, clears two tabs and supports private tracking', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  for (const p of [page, other]) {
    await prepare(p)
    await p.goto('/local/account-closure')
    await expect(p.getByText(/1 hồ sơ đang mở/)).toBeVisible()
  }
  const key = await page.locator('input[readonly]').inputValue()
  let submitted = 0
  await page.route('**/auth/local-closure**', async (route) => {
    const request = route.request()
    expect(request.method()).toBe('POST')
    expect(request.url()).not.toContain(key)
    expect(request.postDataJSON().trackingKey).toBe(key)
    if (!request.url().endsWith('/track')) {
      expect(request.postDataJSON().confirm).toBe(true)
      submitted++
    }
    return route.fulfill({
      json: {
        data: {
          ticket: 'example-ticket',
          status: 'AwaitingObligations',
          pending: ['Billing', 'Recovery'],
          acknowledgeBy: '2027-01-04T02:00:00Z',
          completeBy: '2027-01-22T02:00:00Z',
          receipts: [
            { service: 'Billing', state: 'Held', reason: 'WalletBalance' },
          ],
        },
      },
    })
  })
  const submit = page.getByRole('button', { name: 'Đóng tài khoản thử nghiệm' })
  await page.getByLabel('Mật khẩu hiện tại').fill('demo-only')
  await submit.click()
  expect(submitted).toBe(0)
  await page.getByRole('checkbox').check()
  await submit.click()
  for (const p of [page, other]) {
    await expect(p.locator('input[readonly]')).toHaveCount(0)
    expect(
      await p.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
    ).not.toContain(key)
  }
  expect(submitted).toBe(1)
  await page.locator('input[name=key]').fill(key)
  await page.getByRole('button', { name: 'Xem tiến độ' }).click()
  await expect(page.getByText('Chờ xử lý nghĩa vụ')).toBeVisible()
  await expect(page.getByText(/Ví còn số dư/)).toBeVisible()
  await expect(page.locator('input[name=key]')).toHaveValue('')
  await page.getByRole('button', { name: 'Ẩn kết quả' }).click()
  await expect(page.getByText(/example-ticket/)).toHaveCount(0)
})

test('customer bell separates upcoming policies, expiry reminders and server read receipts', async ({ page }) => {
  const { calls } = await gateway(page)
  const at = '2032-01-08T17:00:00Z'
  const due = '2032-01-15T17:00:00Z'
  const data = (value: unknown) => ({ json: { data: value } })
  await page.route('**/review-cases', (route) => route.fulfill(data([])))
  await page.route('**/notifications/me', (route) => route.fulfill(data({ items: [] })))
  await page.route('**/chat/policy-notices', (route) => route.fulfill(data([
    { version: 2, key: 'draft', label: 'Bản nháp', unit: 'ngày', previous: 90, value: 60, retroactive: true, effectiveAt: at },
    { version: 0, key: 'draft', label: 'OLD_POLICY', unit: 'ngày', previous: 70, value: 90, retroactive: false, effectiveAt: '2021-01-01T00:00:00Z' },
  ])))
  await page.route('**/chat/retention-notices', (route) => route.fulfill(data([
    { id: 'fake-draft', kind: 'draft-final-warning', deadline: due },
    { id: 'fake-case', kind: 'archive-warning', deadline: due },
    { id: 'fake-history', kind: 'chat-warning', deadline: '2021-01-01T00:00:00Z' },
  ])))
  await page.goto('/cases')
  await page.getByRole('button', { name: 'Thông báo, 3 chưa đọc' }).first().click()
  await expect(page.getByRole('link', { name: /90 ngày → 60 ngày.*Áp dụng cả dữ liệu cũ/ })).toHaveAttribute('href', '/privacy')
  await expect(page.getByRole('link', { name: /Nhắc lần cuối trước khi xóa bản nháp/ })).toHaveAttribute('href', '/drafts/fake-draft/history')
  await expect(page.getByRole('link', { name: /Sắp hết hạn tải hồ sơ/ })).toHaveAttribute('href', '/cases/fake-case')
  await page.getByRole('button', { name: 'Đánh dấu đã đọc tất cả' }).click()
  await expect(page.getByRole('button', { name: 'Thông báo, 0 chưa đọc' }).first()).toBeVisible()
  expect(calls.filter(call => call.startsWith('POST /api/v1/notifications/me/'))).toEqual([])
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(/fake-draft|fake-case|90 ngày/)
})

test('a policy preview is invalidated after editing and an author cannot approve it', async ({
  page,
}) => {
  const user = await prepare(page)
  let identityWindow: unknown
  const anchor = '2030-05-02T13:15:32.123456Z'
  await page.route('**/admin/experts/identity/response-windows', (route) =>
    route.fulfill({
      json: {
        data: [
          {
            application: 'app-one',
            kind: 'IDENTITY_BACK',
            version: 'version-one',
            anchor,
            held: true,
            stage: identityWindow ? 'awaiting-response' : 'response-required',
            deadline: identityWindow ? '2030-05-03T10:00:00Z' : null,
            canRecord: !identityWindow,
          },
          {
            application: 'app-two',
            kind: 'PASSPORT',
            version: 'version-two',
            anchor,
            held: false,
            stage: 'response-required',
            deadline: null,
            canRecord: false,
          },
        ],
      },
    })
  )
  await page.route(
    '**/admin/experts/applications/app-one/identity/IDENTITY_BACK/version-one/response-window',
    (route) => {
      identityWindow = route.request().postDataJSON()
      return route.fulfill({ status: 204 })
    }
  )
  let decision: unknown
  const dueTomorrow = new Date(Date.now() + 86400000).toISOString()
  await page.route('**/auth/local-closure/work', async (route) => {
    const req = route.request()
    if (req.method() === 'POST')
      decision = { ...req.postDataJSON(), author: 'admin' }
    return route.fulfill({
      json: {
        data: {
          actor: 'admin',
          canPropose: true,
          canReview: true,
          reviews: decision ? [decision] : [],
          progress: {
            ticket: 'synthetic-closure',
            pending: ['Billing', 'Storage', 'Recovery'],
            extendedDays: 0,
            acknowledgeBy: '2031-01-01T00:00:00Z',
            completeBy: dueTomorrow,
          },
        },
      },
    })
  })
  let change: unknown
  await page.route('**/review-cases/local-privacy**', async (route) => {
    const req = route.request()
    const send = (data: unknown) => route.fulfill({ json: { data } })
    if (req.url().endsWith('/preview'))
      return send({ users: 1, records: 2, files: 2, due: 1, protected: 0, dueAtEffective: 2 })
    if (req.url().endsWith('/propose')) {
      change = {
        author: 'admin',
        input: req.postDataJSON(),
        inventory: { users: 1, records: 2, files: 2, due: 1, protected: 0, dueAtEffective: 2 },
        previous: 90,
        createdAt: new Date().toISOString(),
      }
      return send({})
    }
    if (req.url().endsWith('/operations'))
      return send({ requests: [], events: [] })
    if (req.url().endsWith('/telemetry'))
      return send({
        rows: [],
        policyUnavailable: true,
        dropped: 0,
        warning: false,
      })
    return send({
      actor: 'admin',
      version: change ? 1 : 0,
      canEdit: true,
      canApprove: true,
      canOperate: true,
      changes: change ? [change] : [],
      rules: [
        {
          rule: {
            key: 'draft',
            label: 'Bản nháp',
            unit: 'ngày',
            group: 1,
            minimum: 30,
            maximum: 365,
            defaultValue: 90,
            anchor: 'Lưu thay đổi',
          },
          current: 90,
          publishedVersion: 2,
          updatedBy: 'editor-one',
          approvedBy: 'reviewer-two',
          effectiveAt: '2024-01-02T17:00:00Z',
        },
      ],
    })
  })
  await page.goto('/admin/data-policy')
  await page.getByText('v2', { exact: true }).click()
  await expect(page.getByText('Người sửa · editor-one')).toBeVisible()
  await expect(page.getByText('Người duyệt · reviewer-two')).toBeVisible()
  await expect(page.getByRole('cell', { name: /3\/1\/2024/ })).toBeVisible()
  await page
    .getByRole('button', { name: 'Sửa', exact: true })
    .click({ timeout: 10000 })
  await page.getByRole('spinbutton').fill('60')
  await page.locator('input[type=date]').fill('2031-12-01')
  await page.getByLabel('Lý do thay đổi').fill('Synthetic test')
  await page.getByLabel('Áp dụng cả cho dữ liệu cũ').check()
  const preview = page.getByRole('button', { name: 'Xem tác động' })
  await preview.click()
  await expect(page.getByText(/2 bản ghi/)).toBeVisible()
  await page.getByRole('spinbutton').fill('61')
  const submit = page.getByRole('button', { name: 'Gửi duyệt' })
  await expect(submit).toHaveCount(0)
  await preview.click()
  await submit.click()
  await expect(page.getByText(/Chờ người khác duyệt/)).toBeVisible()
  await expect(page.getByText(/Kiểm kê khi đề xuất.*Dự kiến 2 bản ghi/)).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Phê duyệt', exact: true })
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Giám sát', exact: true }).click()
  await expect(page.getByText(/Không đọc được cấu hình đã duyệt/)).toBeVisible()
  await page.getByRole('button', { name: /^Thông báo,/ }).first().click()
  if (process.env.VITE_FIX06_IDENTITY === 'true')
    await expect(page.getByText('1 giấy tờ định danh cần rà soát')).toBeVisible()
  await page.getByRole('link', { name: /^Sắp đến hạn xử lý yêu cầu đóng tài khoản/ }).click()
  await expect(page).toHaveURL(/data-policy\?view=requests$/)
  if (process.env.VITE_FIX06_IDENTITY === 'true') {
    await expect(
      page.getByText('Chờ người phê duyệt độc lập ghi hạn.')
    ).toBeVisible()
    const date = page.getByLabel('Hạn giải trình theo giờ Việt Nam')
    await date.fill('2030-05-02T20:15')
    const submitWindow = page.getByRole('button', {
      name: 'Ghi hạn giải trình',
    })
    await expect(submitWindow).toBeDisabled()
    await date.fill('2030-05-03T17:00')
    page.once('dialog', (dialog) => dialog.accept())
    await submitWindow.click()
    await expect(
      page.getByText('Đã ghi hạn giải trình · Đang có lệnh giữ')
    ).toBeVisible()
    expect(identityWindow).toEqual({
      decisionAt: anchor,
      end: '2030-05-03T10:00:00.000Z',
    })
    await expect(submitWindow).toHaveCount(0)
  }
  await page.getByRole('combobox', { name: 'Đề xuất' }).selectOption('Storage')
  await expect(
    page.getByText('Chưa có biên nhận hợp lệ cho bước này.')
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Gửi kiểm tra độc lập' })
  ).toBeDisabled()
  await page
    .getByRole('combobox', { name: 'Đề xuất' })
    .selectOption('Extension')
  await page.getByLabel('Số ngày').fill('10')
  await page
    .getByLabel('Mã biên nhận (UUID)')
    .fill('dfaeffa5-2392-4a3d-b294-1b61fbebe0b7')
  await page.getByRole('button', { name: 'Gửi kiểm tra độc lập' }).click()
  await expect(page.getByText('Chờ người khác kiểm tra.')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Xác nhận đã đối chiếu' })
  ).toHaveCount(0)

  await test.step('restoring a frozen page rechecks the account before displaying private data', async () => {
    const action = page.getByRole('button', { name: 'Yêu cầu xóa', exact: true })
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }))
    })
    await expect(action).toBeVisible()
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    })
    await expect(page.locator('html')).toBeHidden()
    user.userId = 'another-user'
    user.roles = ['USER']
    user.permissions = ['ProfileRead']
    const refresh = page.waitForResponse('**/auth/refresh-token')
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    await refresh
    await expect(page.locator('html')).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Bạn không có quyền vào trang này.' })
    ).toBeVisible()
    await expect(action).toHaveCount(0)
    await expect(page.getByText('Chờ người khác kiểm tra.')).toHaveCount(0)
  })
})


test('the owner sees external exceptions and stale receipts stay pending', async ({ page }) => {
  const { user } = await gateway(page)
  user.permissions.push('BusinessWrite')
  const id = '037fb1f5-9af5-4eed-8c4b-6e0bf45ec903'
  const reply = (data: unknown) => ({ json: { success: true, data } })
  await page.route('**/review-cases/checklists', route => route.fulfill(reply([])))
  await page.route('**/review-cases', route => route.fulfill(reply([])))
  await page.route('**/documents?*', route => route.fulfill(reply({ items: [
    { id, source: 'EXTERNAL_FILE', title: 'Fixture receipt', status: 'DRAFT', periodStart: null, periodEnd: null },
  ] })))
  let stale = false
  await page.route('**/documents/*/erasure', route => route.fulfill({ json: {
    id, isComplete: false, workflowComplete: true, externalScopeComplete: false, inventoryVerified: true,
    copies: [{ versionId: 'test', status: 'Confirmed' }],
    externalCopies: [
      { location: 'Backup', state: stale ? 'Confirmed' : 'Pending' },
      { location: 'Download', state: stale ? 'Confirmed' : 'OutsideControl' },
      { location: 'Chatbox', state: 'NotPresent' },
      { location: 'Recipient', state: 'Confirmed' },
    ],
  } }))
  await page.goto('/cases/new')
  await page.getByRole('button', { name: 'Yêu cầu xóa tài liệu', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Yêu cầu xóa tài liệu' })
  await dialog.getByLabel('Tài liệu', { exact: true }).selectOption(id)
  await expect(dialog.getByText('Ngoài phạm vi kiểm soát')).toBeVisible()
  await expect(dialog.getByText('Chờ xác minh')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Thử xóa lại' })).toHaveCount(0)
  stale = true
  await dialog.getByRole('button', { name: 'Cập nhật trạng thái' }).click()
  await expect(dialog.getByText(/Biên nhận cũ cần được kiểm tra lại/)).toBeVisible()
  await expect(dialog.getByText(/Đã xác nhận xóa các bản tệp thuộc yêu cầu/)).toHaveCount(0)
})
