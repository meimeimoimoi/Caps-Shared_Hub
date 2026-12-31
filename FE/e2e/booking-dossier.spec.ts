import { test, expect } from '@playwright/test'

test('a client sends the documents the published checklist asks for', async ({
  page,
}) => {
  test.setTimeout(60000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'booking-ui-test',
    name: 'Client',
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
  // DEV locks the consent until the contract in force is read; none is published here
  await answer('**/api/v1/users/legal/contract', {
    currentId: null,
    versions: [],
  })
  await answer('**/api/v1/auth/refresh-token', {
    accessToken: 'test-token',
    expiresIn: 3600,
    user: backend,
  })
  await answer('**/api/v1/users/me', backend)
  await answer('**/api/v1/marketplace/experts/e1', {
    expertId: 'e1',
    displayName: 'Nguyễn Văn An',
    title: null,
    company: null,
    location: null,
    yearsExperience: 5,
    fields: ['CIT'],
    bio: null,
    highlights: null,
    ratingAvg: 0,
    ratingCount: 0,
    services: [
      {
        serviceCode: 'HUMAN_VERIFICATION',
        serviceName: 'Thẩm định',
        price: 500000,
        slaHours: 24,
        approvedAt: null,
        rank: 1,
        // Prices are per document type
        types: ['03/TNDN', 'GIAI_TRINH', 'KHAC'].map((documentType) => ({
          documentType,
          fee: 500000,
          accepting: true,
        })),
      },
    ],
    freeSlots: 2,
    isNew: true,
  })
  const year = (title: string, id: string, y: number, templateId?: string) => ({
    id,
    title,
    source: 'TEMPLATE',
    templateId,
    status: 'DRAFT',
    periodStart: `${y}-01-01`,
    periodEnd: `${y}-12-31`,
  })
  await answer('**/api/v1/documents?*', {
    items: [
      year('Tờ khai năm nay', 'd26', 2026),
      year('Tờ khai cũ', 'd25', 2025),
      year('Công văn nháp', 'd27', 2026, 't2'),
    ],
  })
  await answer('**/api/v1/documents/*/versions', [
    {
      id: 'v1',
      versionNo: 1,
      versionType: 'AI_DRAFT',
      createdAt: '2026-12-01T00:00:00Z',
    },
  ])
  const row = (code: string, name: string, level: string) => ({
    code,
    name,
    level,
    purpose: `Kiểm tra ${code}`,
    basis: 'Đề xuất của nhóm',
    source: 'Kế toán',
  })
  const checklist = (
    id: string,
    documentType: string,
    documentName: string,
    items: unknown[]
  ) => ({
    id,
    documentType,
    documentName,
    taxYear: 2026,
    versionNo: 1,
    status: 'PUBLISHED',
    items,
    updatedAt: '2026-12-01T00:00:00Z',
    publishedAt: '2026-12-01T00:00:00Z',
  })
  await answer('**/api/v1/review-cases/checklists', [
    checklist('c1', '03/TNDN', 'Tờ khai 03/TNDN', [
      row('LEDGER', 'Sổ doanh thu, chi phí', 'REQUIRED'),
      row('LOSS', 'Bảng theo dõi lỗ', 'REQUIRED_IF_APPLICABLE'),
      row('PAID', 'Chứng từ tạm nộp', 'REQUIRED_IF_APPLICABLE'),
    ]),
    checklist('c2', 'GIAI_TRINH', 'Công văn giải trình', [
      row('NOTICE', 'Văn bản của cơ quan thuế', 'REQUIRED'),
    ]),
  ])
  await answer('**/api/v1/templates?includeSuspended=true', [
    {
      id: 't1',
      taxYear: 2026,
      requiresChecklist: true,
      checklistId: 'c1',
      code: '03/TNDN',
      name: 'Tờ khai 03/TNDN',
      expertFields: ['CIT'],
      openTaxYears: [2026],
      filingYears: [2026],
    },
    {
      id: 't2',
      taxYear: 2026,
      requiresChecklist: true,
      checklistId: 'c2',
      code: 'GIAI_TRINH',
      name: 'Công văn giải trình',
      expertFields: ['CIT'],
      openTaxYears: [2026],
    },
    {
      id: 't3',
      taxYear: 2026,
      requiresChecklist: false,
      checklistId: null,
      code: 'KHAC',
      name: 'Mẫu chưa có danh mục',
      expertFields: ['CIT'],
      openTaxYears: [2026, 2025],
    },
  ])
  await answer('**/api/v1/templates', [
    { id: 't1', code: '03/TNDN', name: 'Tờ khai 03/TNDN', versionId: 'tv1' },
  ])
  await answer('**/api/v1/templates/versions/tv1', {
    schema: { hasFile: true, fieldSchema: [] },
  })
  const uploads: string[] = []
  await page.route('**/api/v1/documents/upload', (route) => {
    uploads.push(route.request().postDataBuffer()?.toString('latin1') ?? '')
    const n = uploads.length
    return route.fulfill({
      json: { data: { id: `fv${n}`, documentId: `fd${n}` } },
    })
  })
  const deleted: string[] = []
  await page.route(/\/api\/v1\/documents\/fd\d$/, (route) => {
    deleted.push(route.request().url().split('/').at(-1)!)
    return route.fulfill({ status: 204 })
  })
  let sent: Record<string, unknown> | null = null
  await page.route('**/api/v1/review-cases', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { data: [] } })
    sent = route.request().postDataJSON()
    return route.fulfill({ status: 409, json: { code: 'CHECKLIST_CHANGED' } })
  })

  await page.goto('/cases/new?expert=e1&service=HUMAN_VERIFICATION')
  const section = page.getByRole('region', {
    name: 'Giấy tờ để đối chiếu số liệu',
  })
  // Without a checklist the second step asks for this document only
  const main = page.getByRole('region', { name: 'Tài liệu cần thẩm định' })
  const type = page.getByRole('combobox', { name: /Loại tài liệu/ })
  const pickType = async (name: string) => {
    await type.click()
    await page.getByRole('option', { name }).click()
  }
  const choose = async (name: string) => {
    await page.locator('[aria-controls$="document-options"]').click()
    await main.getByRole('button', { name: new RegExp(`^${name}`) }).click()
  }

  const next = page.getByRole('button', { name: 'Tiếp tục', exact: true })
  const back = page.getByRole('button', { name: 'Đổi', exact: true })
  const submit = page.getByRole('button', { name: 'Xác nhận và thanh toán' })
  const edit = page.getByRole('button', { name: 'Quay lại sửa' })

  const pickYear = async (year: string) => {
    await page.getByRole('combobox', { name: /^Năm\b/ }).click()
    await page.getByRole('option', { name: year, exact: true }).click()
  }

  // First step: the type and the tax period only
  await expect(type).toBeVisible()
  await expect(section).toHaveCount(0)
  await expect(submit).toHaveCount(0)
  await next.click()
  await expect(page.getByText('Chọn loại tài liệu để biết')).toBeVisible()
  await pickType('Tờ khai 03/TNDN')
  await page.screenshot({ path: 'test-results/booking-step1.png' })
  await next.click()

  // Second step: the papers, with documents of that tax year only; the browser's Back keeps the type
  await expect(section).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.screenshot({ path: 'test-results/booking-papers-empty.png' })
  await page.locator('[aria-controls$="document-options"]').click()
  await expect(page.getByRole('button', { name: /^Tờ khai cũ/ })).toHaveCount(0)
  // A draft made from another template is refused by the backend, so it is not offered
  await expect(
    page.getByRole('button', { name: /^Công văn nháp/ })
  ).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.goBack()
  await expect(type).toContainText('Tờ khai 03/TNDN')

  // Only a calendar year is booked: a year, no period kinds and no free dates
  await expect(page.getByRole('combobox', { name: /^Năm\b/ })).toContainText(
    '2026'
  )
  await expect(page.getByRole('radio', { name: 'Năm tài chính' })).toHaveCount(
    0
  )
  await expect(page.getByLabel(/^Kỳ tính thuế từ ngày/)).toHaveCount(0)
  // A year another template has open is refused for this one, before any file
  await pickType('Mẫu chưa có danh mục')
  await pickYear('2025')
  await pickType('Tờ khai 03/TNDN')
  await expect(page.getByText('chỉ nhận hồ sơ năm 2026')).toBeVisible()
  await page.screenshot({ path: 'test-results/booking-year-closed.png' })
  await next.click()
  await expect(type).toBeVisible()
  await expect(main).toHaveCount(0)

  // Another template has that year open
  await pickType('Mẫu chưa có danh mục')
  await expect(page.getByText('chỉ nhận hồ sơ năm')).toHaveCount(0)
  await next.click()
  await choose('Tờ khai cũ')
  await expect(section).toHaveCount(0)
  await back.click()
  await pickYear('2026')

  // A template without a published list asks for the document only
  await next.click()
  await expect(main.getByText('Chọn tệp', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.screenshot({ path: 'test-results/booking-no-checklist.png' })
  await expect(section).toHaveCount(0)
  await back.click()
  await pickType('Tờ khai 03/TNDN')
  await next.click()
  const consent = page.getByRole('checkbox', { name: /Tôi đã đọc/ })
  const note = page.locator('textarea').first()
  // Each press moves to the first thing still missing; the consent waits on the review step
  await page.setViewportSize({ width: 1280, height: 500 })
  await expect(consent).toHaveCount(0)
  await next.click()
  await expect(main.getByRole('heading')).toBeFocused()
  await expect(
    main.getByText('Chọn tài liệu có sẵn hoặc tải tệp lên.')
  ).toBeInViewport()
  await expect(page.getByText('Còn thiếu:')).toHaveCount(0)
  await choose('Tờ khai năm nay')
  // What is left is named before the press
  await expect(page.getByText('Còn thiếu:')).toContainText(
    'Sổ doanh thu, chi phí, nội dung cần chuyên gia xem kỹ'
  )
  const rows = section.getByRole('listitem')
  const ledger = rows.filter({ hasText: 'Sổ doanh thu' })
  const loss = rows.filter({ hasText: 'Bảng theo dõi lỗ' })
  const paid = rows.filter({ hasText: 'Chứng từ tạm nộp' })
  // Only the required paper is asked for; the optional ones may stay empty
  await next.click()
  await expect(section.getByRole('alert')).toHaveCount(1)
  await expect(ledger).toBeFocused()
  await expect(ledger.getByRole('alert')).toBeInViewport()
  expect(sent).toBeNull()
  // Each row says where to get the paper, and only a required one has the mark
  await expect(ledger.getByText('Kế toán', { exact: true })).toBeVisible()
  await expect(ledger.getByText('(bắt buộc)')).toHaveCount(1)
  await expect(loss.getByText('(bắt buộc)')).toHaveCount(0)

  const excel = (name: string) => ({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('x'),
  })
  const input = section.getByLabel('Tải tệp cho Sổ doanh thu, chi phí')
  await input.setInputFiles([excel('so-1.xlsx'), excel('so-2.xlsx')])
  await expect(section.getByText('so-2.xlsx')).toBeVisible()
  expect(uploads[0]).toMatch(/name="supporting"\s+true/)
  await section.getByRole('button', { name: 'Gỡ so-1.xlsx' }).click()
  await expect(section.getByText('so-1.xlsx')).toHaveCount(0)
  expect(deleted).toEqual(['fd1'])

  await expect(section.getByText('Đã có 1 trên 1 bắt buộc')).toBeVisible()
  await expect(section.getByRole('alert')).toHaveCount(0)
  await next.click()
  await expect(note).toBeFocused()
  await note.fill('Kiểm tra giúp tôi')
  await next.click()
  // Review step: what will be sent, one row per paper, then the consent
  const review = page.getByRole('region', { name: 'Xác nhận thông tin' })
  await expect(review.getByRole('heading')).toBeFocused()
  await expect(review.getByText('Tờ khai năm nay')).toBeVisible()
  await expect(review.getByText('Kiểm tra giúp tôi')).toBeVisible()
  await expect(review.getByText('1 tệp')).toBeVisible()
  await expect(review.getByText(/Kỳ 2026 · Lần đầu$/)).toBeVisible()
  await submit.click()
  await expect(consent).toBeFocused()
  await consent.check()
  expect(sent).toBeNull()
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.screenshot({ path: 'test-results/booking-review-desktop.png' })

  // Switching the type and back keeps the answers
  await edit.click()
  await back.click()
  await pickType('Công văn giải trình')
  await next.click()
  await expect(
    section.getByLabel('Tải tệp cho Văn bản của cơ quan thuế')
  ).toBeAttached()
  await back.click()
  await pickType('Tờ khai 03/TNDN')
  await next.click()
  await expect(section.getByText('so-2.xlsx')).toBeVisible()

  // Both endpoints now report the new revision.
  await answer('**/api/v1/templates?includeSuspended=true', [
    {
      id: 't1',
      taxYear: 2026,
      requiresChecklist: true,
      checklistId: 'c1-v2',
      code: '03/TNDN',
      name: 'Tờ khai 03/TNDN',
      expertFields: ['CIT'],
      openTaxYears: [2026],
      filingYears: [2026],
    },
  ])
  await answer('**/api/v1/review-cases/checklists', [
    checklist('c1-v2', '03/TNDN', 'Tờ khai 03/TNDN', [
      row('LEDGER', 'Sổ doanh thu, chi phí', 'REQUIRED'),
      row('LOSS', 'Bảng theo dõi lỗ', 'REQUIRED_IF_APPLICABLE'),
      row('NEW', 'Giấy tờ mới thêm', 'REQUIRED'),
    ]),
  ])
  await next.click()
  await submit.click()
  // The new required row sends the client back to the papers, with the reason
  await expect(
    page.getByText('Danh mục giấy tờ vừa được cập nhật')
  ).toBeVisible()
  expect(sent).toMatchObject({
    documentId: 'd26',
    documentType: '03/TNDN',
    checklistId: 'c1',
    supplementNo: 0,
    answers: [
      { code: 'LEDGER', status: 'ATTACHED', fileVersionIds: ['fv2'] },
      { code: 'LOSS', status: 'NOT_APPLICABLE', fileVersionIds: [] },
      { code: 'PAID', status: 'NOT_APPLICABLE', fileVersionIds: [] },
    ],
  })
  // Earlier answers stay; only the added row is asked for, and the new version is what gets sent
  await expect(section.getByText('so-2.xlsx')).toBeVisible()
  await expect(paid).toHaveCount(0)
  await expect(section.getByRole('alert')).toHaveCount(1)
  await section
    .getByLabel('Tải tệp cho Giấy tờ mới thêm')
    .setInputFiles(excel('moi.xlsx'))
  // Nothing is missing any more, so the review step comes back with the added row
  await expect(review.getByText('Giấy tờ mới thêm')).toBeVisible()
  await submit.click()
  await expect
    .poll(() => sent)
    .toMatchObject({
      checklistId: 'c1-v2',
      answers: [
        { code: 'LEDGER', status: 'ATTACHED', fileVersionIds: ['fv2'] },
        { code: 'LOSS', status: 'NOT_APPLICABLE', fileVersionIds: [] },
        { code: 'NEW', status: 'ATTACHED', fileVersionIds: ['fv3'] },
      ],
    })

  // An uploaded document is named once, in the picker, and can be deleted below it
  await edit.click()
  const mainUpload = main.getByLabel('Tải tệp cho Tài liệu cần thẩm định')
  // The chosen type is the template, so no second template picker
  await expect(
    main.getByRole('combobox', { name: /Mẫu bản nháp/ })
  ).toHaveCount(0)
  await expect(mainUpload).toBeEnabled()
  await mainUpload.setInputFiles(excel('03.TNDN.docx'))
  const picker = page.locator('[aria-controls$="document-options"]')
  await expect(picker).toHaveText('03.TNDN.docx')
  expect(uploads[3]).toMatch(/name="TemplateId"\s+t1/)
  await expect(main.getByRole('radio')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/booking-uploaded.png' })
  await choose('Tờ khai năm nay')
  await expect(main.getByText('Đang chọn để gửi')).toHaveCount(0)
  await choose('03.TNDN.docx')
  await main.getByRole('button', { name: 'Xóa 03.TNDN.docx' }).click()
  await page.getByRole('button', { name: 'Xóa tài liệu', exact: true }).click()
  await expect(picker).toHaveText('Chọn tài liệu có sẵn')
  expect(deleted.at(-1)).toBe('fd4')

  await page.setViewportSize({ width: 390, height: 844 })
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    )
    .toBe(true)
  await page.screenshot({
    path: 'test-results/booking-dossier-mobile.png',
    fullPage: true,
  })

  // A draft handed over from the marketplace opens on the papers step with itself already chosen
  await answer('**/api/v1/documents?*', {
    items: [year('Tờ khai soạn nháp', 'd28', 2026, 't1')],
  })
  await page.goto(
    '/cases/new?expert=e1&service=HUMAN_VERIFICATION&document=d28&draftVersion=v1&step=papers'
  )
  await expect(section).toBeVisible()
  await expect(type).toHaveCount(0)
  await expect(picker).toHaveText('Tờ khai soạn nháp · Phiên bản 1')

  // A listed document starts on the client's own newest version, not a past expert's result
  await answer('**/api/v1/documents/*/versions', [
    {
      id: 'v3',
      versionNo: 3,
      versionType: 'EXPERT_REVIEWED',
      createdAt: '2026-12-23T13:33:00Z',
    },
    {
      id: 'v2',
      versionNo: 2,
      versionType: 'EXTERNAL_FILE',
      createdAt: '2026-12-02T00:00:00Z',
    },
  ])
  await page.goto(
    '/cases/new?expert=e1&service=HUMAN_VERIFICATION&type=03%2FTNDN&step=papers'
  )
  await choose('Tờ khai soạn nháp')
  await expect(
    page.getByRole('combobox', { name: /Phiên bản gửi thẩm định/ })
  ).toContainText('Phiên bản 2')

  // A year whose approved list is gone is closed by the backend: even a direct link to step two stays on step one
  await answer('**/api/v1/review-cases/checklists', [])
  await answer('**/api/v1/templates?includeSuspended=true', [
    {
      id: 't1',
      taxYear: 2026,
      requiresChecklist: true,
      checklistId: 'c1-v2',
      code: '03/TNDN',
      name: 'Tờ khai 03/TNDN',
      expertFields: ['CIT'],
      openTaxYears: [],
    },
  ])
  await page.goto(
    '/cases/new?expert=e1&service=HUMAN_VERIFICATION&type=03%2FTNDN&step=papers'
  )
  await expect(next).toBeVisible()
  await expect(section).toHaveCount(0)
  await expect(main).toHaveCount(0)
  await page.route('**/api/v1/review-cases/checklists', (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } })
  )
  await page.reload()
  await expect(page.getByRole('alert').first()).toBeVisible()
  await expect(next).toBeDisabled()
  await expect(main).toHaveCount(0)
})

test('a guest never sees the price of a type whose field the expert has lost', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route(/\/api\/v1\//, (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } })
  )
  const answer = (url: string, data: unknown) =>
    page.route(url, (route) => route.fulfill({ json: { success: true, data } }))
  const expert = {
    expertId: 'e1',
    displayName: 'Nguyễn Văn An',
    title: null,
    company: null,
    location: null,
    yearsExperience: 5,
    fields: ['CORPORATE_INCOME_TAX'],
    bio: null,
    highlights: null,
    ratingAvg: 0,
    ratingCount: 0,
    services: [
      {
        serviceCode: 'HUMAN_VERIFICATION',
        serviceName: 'Thẩm định',
        price: 1000000,
        approvedAt: null,
        rank: 1,
        types: [
          { documentType: 'CIT', fee: 2000000, accepting: true },
          { documentType: 'AUDIT', fee: 1000000, accepting: true },
        ],
      },
    ],
    freeSlots: 2,
    isNew: true,
  }
  await answer('**/api/v1/marketplace/experts', [expert])
  await answer('**/api/v1/marketplace/experts/e1', expert)
  await answer('**/api/v1/templates?*', [
    {
      id: 't1',
      code: 'CIT',
      name: 'Tờ khai',
      expertFields: ['CORPORATE_INCOME_TAX'],
      openTaxYears: [2026],
    },
    {
      id: 't2',
      code: 'AUDIT',
      name: 'Kiểm toán',
      expertFields: ['AUDIT'],
      openTaxYears: [2026],
    },
  ])
  for (const path of ['/', '/marketplace', '/experts/e1', '/experts/unknown']) {
    await page.goto(path)
    await expect(page.getByText(/2\.000\.000/).first()).toBeAttached()
    await expect(page.getByText(/1\.000\.000/)).toHaveCount(0)
  }
})
