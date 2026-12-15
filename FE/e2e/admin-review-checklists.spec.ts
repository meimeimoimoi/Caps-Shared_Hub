import { test, expect } from '@playwright/test'

test('system admin drafts, publishes and revises a document checklist', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'checklist-ui-test',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: ['UserManage', 'PricingManage'],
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

  // The document types are the published templates, not a fixed list
  await page.route('**/api/v1/templates?includeSuspended=true', (route) =>
    route.fulfill({
      json: {
        data: [
          { code: '03/TNDN', name: 'Mẫu 03 TNDN' },
          { code: 'GIAI_TRINH', name: 'Giải trình chi phí' },
        ],
      },
    })
  )

  // The same rules as ReviewChecklist.cs: a draft is rewritten, a published version starts the next one
  type Version = Record<string, unknown> & { id: string; status: string }
  let versions: Version[] = []
  let failNextSave = false
  const now = '2026-12-14T03:00:00Z'
  await page.route('**/api/v1/admin/review-cases/checklists', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { data: versions } })
    if (failNextSave) {
      failNextSave = false
      return route.fulfill({ status: 400, json: { code: 'CHECKLIST_INVALID' } })
    }
    const no = versions.length + (versions[0]?.status === 'DRAFT' ? 0 : 1)
    const draft = {
      ...route.request().postDataJSON(),
      documentName: 'Mẫu 03 TNDN',
      id: `v${no}`,
      versionNo: no,
      status: 'DRAFT',
      updatedAt: now,
      publishedAt: null,
    }
    versions = [draft, ...versions.filter((x) => x.id !== draft.id)]
    return route.fulfill({ json: { data: draft } })
  })
  await page.route(
    '**/api/v1/admin/review-cases/checklists/*/publish',
    (route) => {
      const id = route.request().url().split('/').at(-2)
      versions = versions.map((x) =>
        x.id === id
          ? { ...x, status: 'PUBLISHED', publishedAt: now }
          : { ...x, status: 'DEPRECATED' }
      )
      return route.fulfill({ json: { data: versions[0] } })
    }
  )

  await page.goto('/admin/review-checklists')
  await expect(
    page.getByRole('heading', { name: 'Danh mục hồ sơ', level: 1 })
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Danh mục hồ sơ' })
  ).toBeVisible()

  // The list finds a template without typing its accents; a row opens its checklist
  const search = page.getByRole('searchbox', { name: 'Tìm theo tên mẫu văn bản' })
  await expect(page.getByText('Chưa có danh mục', { exact: true })).toHaveCount(2)
  await search.fill('giai trinh')
  await expect(page.getByRole('row')).toHaveCount(2)
  await search.fill('khong co mau nay')
  await expect(page.getByText('Không có mẫu văn bản nào khớp')).toBeVisible()
  await search.fill('')
  await page.getByRole('link', { name: 'Mẫu 03 TNDN' }).click()
  await expect(
    page.getByRole('heading', { name: 'Mẫu 03 TNDN', level: 1 })
  ).toBeVisible()

  // Empty fields are refused in the dialog, before any request
  await page.getByRole('button', { name: 'Thêm tài liệu' }).click()
  const dialog = page.getByRole('dialog')
  const submit = dialog.locator('button[type=submit]')
  await submit.click()
  await expect(dialog.getByRole('alert')).toHaveCount(4)
  await expect(dialog.getByLabel('Tên tài liệu')).toBeFocused()
  await dialog.getByLabel('Tên tài liệu').fill('Sổ doanh thu, chi phí')
  await dialog.getByLabel('Chuyên gia dùng để kiểm tra gì').fill('Khớp sổ')
  await dialog.getByLabel('Căn cứ').fill('Đề xuất của nhóm')
  await dialog.getByLabel('Khách lấy ở đâu').fill('Kế toán công ty')
  await page.screenshot({ path: 'test-results/review-checklist-dialog.png' })

  // A refused save keeps the dialog and what was typed
  failNextSave = true
  await submit.click()
  await expect(page.getByText('Danh mục chưa hợp lệ')).toBeVisible()
  await expect(dialog.getByLabel('Căn cứ')).toHaveValue('Đề xuất của nhóm')
  await submit.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('row')).toHaveCount(2)
  // The row's code is made from its name and never shown
  expect(versions[0].items).toMatchObject([{ code: 'DOC_SO_DOANH_THU_CHI_PHI' }])
  await expect(page.getByText('DOC_SO')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Bỏ Sổ' })).toBeDisabled()

  await expect(page.getByText('Khách chưa thấy danh mục này')).toBeVisible()
  await page.getByRole('button', { name: 'Công bố' }).click()
  await dialog.getByRole('button', { name: 'Công bố' }).click()
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'Công bố', exact: true })
  ).toHaveCount(0)

  // Editing a published version starts version 2 and leaves version 1 readable but fixed
  await page.getByRole('button', { name: 'Sửa Sổ' }).click()
  await dialog.getByLabel('Tên tài liệu').fill('Sổ cái')
  await submit.click()
  await expect(
    page.getByRole('combobox', { name: 'Phiên bản' }).getByText('Phiên bản 2 · Bản nháp')
  ).toBeVisible()
  await expect(page.getByText('Khách vẫn đang dùng phiên bản 1')).toBeVisible()
  await expect(page.getByText('Sổ cái')).toBeVisible()
  await page.screenshot({
    path: 'test-results/review-checklists-desktop.png',
    fullPage: true,
  })
  await page.getByText('Phiên bản 2 · Bản nháp').first().click()
  await page.getByRole('option', { name: /Phiên bản 1/ }).click()
  await expect(page.getByText('Sổ doanh thu, chi phí')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Sửa/ })).toHaveCount(0)

  // Back to the list, which now shows both states
  await page.getByRole('link', { name: 'Danh mục hồ sơ' }).last().click()
  const listed = page.getByRole('row', { name: /Mẫu 03 TNDN/ })
  await expect(listed).toContainText('Đang công bố')
  await expect(listed).toContainText('Bản nháp')
  await page.screenshot({ path: 'test-results/review-checklists-list.png' })
  await listed.getByText('Đang công bố').click()
  await expect(
    page.getByRole('combobox', { name: 'Phiên bản' }).getByText('Phiên bản 2 · Bản nháp')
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
    path: 'test-results/review-checklists-mobile.png',
    fullPage: true,
  })

  // Publishing retires version 1, which leaves nothing to switch between
  await page.getByRole('button', { name: 'Công bố' }).click()
  await dialog.getByRole('button', { name: 'Công bố' }).click()
  await expect(page.getByText('Sổ cái')).toBeVisible()
  await expect(page.getByRole('combobox', { name: 'Phiên bản' })).toHaveCount(0)
})
