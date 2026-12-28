import { test, expect } from '@playwright/test'

async function signIn(page: import('@playwright/test').Page, maker = false) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'checklist-ui-test',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: [maker ? 'KNOWLEDGE_ADMIN' : 'SYSTEM_ADMIN'],
    permissions: maker
      ? ['KnowledgeManage']
      : ['UserManage', 'PricingManage', 'TemplateApprove'],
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
const template = {
  id: 't1',
  code: 'T-1',
  name: 'Mẫu đề xuất',
  description: 'Hồ sơ năm 2026',
  isActive: true,
  createdAt: '2026-12-01T00:00:00Z',
}
const version = {
  id: 'v1',
  versionNo: 1,
  status: 'PENDING_APPROVAL',
  revision: 'rev1',
  taxYear: 2026,
  fieldSchema: [{ id: 'year', type: 'year', label: 'Year' }],
  // The server refuses to submit or approve a version without its Word file
  hasFile: true,
  legalMetadata: { purpose: 'Kiểm tra hồ sơ' },
  createdAt: template.createdAt,
  proposal: {
    name: template.name,
    description: template.description,
    expertFields: ['AUDIT'],
    requiresChecklist: false,
    items: null,
  },
}
const base = '**/api/v1/admin/templates'

for (const language of ['vi', 'en'] as const) {
  test(`approval file error uses ${language} language`, async ({ page }) => {
    await signIn(page)
    await page.addInitScript((lang) => localStorage.setItem('shared-hub-language', lang), language)
    await page.route(base + '/approvals/t1', (route) =>
      route.fulfill({ json: { data: { ...template, versions: [version] } } })
    )
    await page.route(base + '/approvals/t1/decision', (route) =>
      route.fulfill({
        status: 503,
        json: { code: 'WORKFLOW_EXPORT_UNAVAILABLE', message: 'Document export is temporarily unavailable. Please try again later.' },
      })
    )
    await page.goto('/admin/review-checklists?id=t1&revision=rev1')
    await page.getByRole('button', { name: /Phê duyệt và công bố|Approve and publish/ }).click()
    await expect(page.getByText(language === 'vi'
      ? 'Không thể kiểm tra file mẫu lúc này. Vui lòng thử lại sau.'
      : 'The template file cannot be checked right now. Please try again later.'
    )).toBeVisible()
  })
}

for (const reject of [true, false]) {
  test(
    'checker reviews a read-only template and ' +
      (reject ? 'rejects with reason' : 'explicitly approves'),
    async ({ page }) => {
      await signIn(page)
      let decision: unknown
      await page.route(base + '/approvals', (route) =>
        route.fulfill({
          json: {
            data: decision
              ? []
              : [
                  {
                    ...template,
                    latestVersionNo: 1,
                    revision: version.revision,
                  },
                ],
          },
        })
      )
      const proposal = reject
        ? version.proposal
        : {
            ...version.proposal,
            requiresChecklist: true,
            items: [
              {
                code: 'BOOK',
                name: 'Sổ kế toán',
                level: 'REQUIRED',
                purpose: 'Đối chiếu',
                basis: 'Quy định',
                source: 'Khách hàng',
              },
            ],
          }
      await page.route(base + '/approvals/t1', (route) =>
        route.fulfill({
          json: { data: { ...template, versions: [{ ...version, proposal }] } },
        })
      )
      await page.route(base + '/approvals/t1/decision', (route) => {
        decision = route.request().postDataJSON()
        return route.fulfill({ json: { success: true } })
      })
      await page.goto('/admin/review-checklists')
      await page.getByRole('button', { name: /T-1 · Mẫu đề xuất/ }).click()
      await expect(
        page
          .getByText(reject ? 'Không yêu cầu tài liệu đi kèm' : 'Sổ kế toán', {
            exact: true,
          })
          // The 4-part summary repeats "no papers"; check the papers block itself
          .last()
      ).toBeVisible()
      await expect(
        page.getByRole('button', { name: 'Thêm tài liệu' })
      ).toHaveCount(0)
      const rejectButton = page.getByRole('button', {
        name: 'Từ chối',
        exact: true,
      })
      await page.getByLabel('Lý do từ chối').fill('   ')
      await expect(rejectButton).toBeDisabled()
      if (reject) {
        await page.getByLabel('Lý do từ chối').fill('  Kiểm tra năm  ')
        await rejectButton.click()
      } else
        await page.getByRole('button', { name: 'Phê duyệt và công bố' }).click()
      await expect(
        page.getByText('Không có mẫu nào chờ xét duyệt.')
      ).toBeVisible()
      expect(decision).toEqual({
        expectedRevision: 'rev1',
        decision: reject ? 'REJECT' : 'APPROVE',
        ...(reject ? { reason: 'Kiểm tra năm' } : {}),
      })
    }
  )
}

test('maker sets fields and optional papers while creating a template', async ({
  page,
}) => {
  await signIn(page, true)
  await page.route(base, (route) =>
    route.fulfill({ json: { success: true, data: [] } })
  )
  await page.goto('/knowledge/templates/new')
  await page.getByRole('combobox', { name: 'Lĩnh vực chuyên gia' }).click()
  await page.getByRole('option').first().click()
  await page.keyboard.press('Escape')
  await page
    .getByRole('radio', { name: 'Yêu cầu tài liệu đi kèm', exact: true })
    .check()
  await page.getByRole('button', { name: 'Thêm tài liệu', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: /Tên tài liệu/ }).fill('Sổ kế toán')
  await dialog
    .getByRole('textbox', { name: /Chuyên gia dùng/ })
    .fill('Đối chiếu')
  await dialog.getByRole('textbox', { name: /Căn cứ/ }).fill('Quy định')
  await dialog.getByRole('textbox', { name: /Khách lấy/ }).fill('Phòng kế toán')
  await dialog.getByRole('button', { name: 'Thêm tài liệu' }).click()
  const paper = page.getByText('Sổ kế toán', { exact: true })
  await expect(paper).toBeVisible()
  await page.getByRole('button', { name: 'Bỏ Sổ kế toán' }).click()
  await expect(paper).toHaveCount(0)
  await page.getByRole('button', { name: 'Hoàn tác' }).click()
  await expect(paper).toBeVisible()
  await page
    .getByRole('radio', { name: 'Không yêu cầu tài liệu đi kèm' })
    .check()
  await expect(paper).toHaveCount(0)
})

test('maker revises a rejected proposal and resubmits the saved revision', async ({
  page,
}) => {
  await signIn(page, true)
  let status = 'REJECTED'
  let revision = 'rev1'
  await page.route(base + '/t1', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          ...template,
          versions: [
            {
              ...version,
              status,
              revision,
              proposal: {
                ...version.proposal,
                rejectionReason: status === 'REJECTED' ? 'Sai mô tả' : null,
              },
            },
          ],
        },
      },
    })
  )
  await page.route(base, (route) => {
    const payload = route.request().postDataJSON()
    expect(payload).toMatchObject({
      name: template.name,
      description: 'Mô tả mới',
      expertFields: ['AUDIT'],
      requiresChecklist: false,
      expectedRevision: 'rev1',
    })
    status = 'DRAFT'
    revision = 'rev2'
    return route.fulfill({
      json: { success: true, data: { templateId: 't1', revision } },
    })
  })
  await page.route(base + '/t1/submit', (route) => {
    expect(route.request().postDataJSON()).toEqual({ expectedRevision: 'rev2' })
    status = 'PENDING_APPROVAL'
    revision = 'rev3'
    return route.fulfill({ json: { success: true } })
  })
  await page.goto('/knowledge/templates/t1')
  await expect(page.getByText(/Sai mô tả/)).toBeVisible()
  await expect(page.getByText(/Chỉnh sửa và lưu nháp.*thay file mẫu/)).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Kích hoạt|Phê duyệt/ })
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Chỉnh sửa và lưu nháp' }).click()
  await page
    .getByRole('textbox', { name: 'Mô tả', exact: true })
    .fill('Mô tả mới')
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click()
  await expect(page.getByText('Thay file mẫu', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Gửi phiên bản 1 đi duyệt' }).click()
  await expect(
    page.getByRole('heading', { name: /Chờ xét duyệt/ })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Chỉnh sửa|đi duyệt|Kích hoạt/ })
  ).toHaveCount(0)
})
