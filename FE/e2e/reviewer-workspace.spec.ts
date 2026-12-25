import { test, expect, type Page } from '@playwright/test'

test.use({ viewport: { width: 1600, height: 1000 } })

async function session(page: Page, { countsFail = false, ready = false, initiallyHeld = false } = {}) {
  const user = { id: 'reviewer-test', name: 'Reviewer Test', email: 'reviewer@example.test', status: 'ACTIVE', emailVerified: true, roles: ['REVIEWER'], permissions: ['ExpertReview'] }
  const backend = { ...user, userId: user.id, displayName: user.name }
  await page.addInitScript((account) => localStorage.setItem('caps-auth', JSON.stringify({ state: { user: account, isAuthenticated: true }, version: 1 })), user)
  // No request in these tests reaches the real backend.
  await page.route('**/api/v1/**', route => route.fulfill({ status: 503, json: { message: 'Not mocked' } }))
  await page.route('**/api/v1/auth/refresh-token', route => route.fulfill({ json: { success: true, data: { accessToken: 'reviewer-ui-test', expiresIn: 3600, user: backend } } }))
  await page.route('**/api/v1/users/me', route => route.fulfill({ json: { data: backend } }))
  await page.route('**/api/v1/admin/experts/review-queue/counts', route => route.fulfill(countsFail ? { status: 503, json: { message: 'Unavailable' } } : { json: { data: { applications: { SUBMITTED: 9 }, qualifications: { COMPETENCY_REVIEW: 7 }, availableApplications: { SUBMITTED: 3 }, availableQualifications: { COMPETENCY_REVIEW: 2 } } } }))
  await page.route('**/api/v1/admin/experts/review-queue?*', route => {
    const params = new URL(route.request().url()).searchParams
    const gate = params.getAll('applicationStatus').length ? 'GATE_1' : 'GATE_2'
    return route.fulfill({ json: { data: { items: [{ id: 'review-one', gate, status: gate === 'GATE_1' ? 'SUBMITTED' : 'COMPETENCY_REVIEW', submittedAt: '2026-12-01T08:00:00Z', heldByMe: true, claimedByUserId: user.id, serviceName: 'Xác minh bởi chuyên gia' }], total: 12, page: Number(params.get('page') ?? 1), pageSize: Number(params.get('pageSize') ?? 5), slaDays: 7 } } })
  })
  const profile = { displayName: 'Nguyễn Minh', yearsExperience: 8, fields: [], title: 'Chuyên gia thuế', company: null, birthDate: null, location: null, bio: null, highlights: null }
  const common = { id: 'review-one', applicantUserId: 'expert-one', status: 'SUBMITTED', submittedAt: '2026-12-01T08:00:00Z', createdAt: '2026-12-01T08:00:00Z', decidedAt: null, decisionNote: null, earliestReapplyAt: null, profile, evidence: [], eligibility: ready ? ['EV-01','EV-02','EV-03','EV-04','EV-05','EV-06'].map(code => ({ code, result: 'PASS', note: 'Verified test evidence' })) : [], history: [], canDecide: true, claim: { current: null, canClaim: true, history: [] } }
  const expiresAt = new Date(Date.now() + 3_600_000).toISOString()
  const claimed = { current: { holderUserId: user.id, holderEmail: user.email, claimedAt: new Date().toISOString(), expiresAt, heldByMe: true }, canClaim: false, history: [] }
  const details = {
    applications: { ...common, minYearsExperience: 3, suggestedExperienceResult: 'PASS' },
    qualifications: { ...common, status: 'COMPETENCY_REVIEW', serviceCode: 'verification', serviceName: 'Xác minh bởi chuyên gia', applicationId: 'application-one', competencies: ready ? ['C1','C2','C3','C4','C5'].map(code => ({ code, result: 'PASS', note: 'Verified test evidence', evidenceIds: ['evidence-one'] })) : [], submitted: [], canFinalApprove: false, canSuspend: false, canReinstate: false },
  }
  const detailRequests = { applications: 0, qualifications: 0 }
  for (const collection of ['applications', 'qualifications'] as const) {
    const base = `**/api/v1/admin/experts/${collection}/review-one`
    const detail = details[collection]
    let held = initiallyHeld
    await page.route(`${base}/preview`, route => route.fulfill({
      json: { data: { id: detail.id, status: detail.status, submittedAt: detail.submittedAt, heldByMe: held, heldByOther: false, canClaim: !held, expiresAt: held ? expiresAt : null } },
    }))
    await page.route(`${base}/claim`, route => {
      held = true
      return route.fulfill({ json: { data: { ...detail, claim: claimed } } })
    })
    await page.route(base, route => {
      detailRequests[collection]++
      return held
        ? route.fulfill({ json: { data: { ...detail, claim: claimed } } })
        : route.fulfill({ status: 409, json: { code: 'REVIEW_NOT_CLAIMED' } })
    })
  }
  return detailRequests
}

test('nested sidebar preserves counts and full labels, including collapse and reload', async ({ page }) => {
  await session(page)
  await page.goto('/reviewer')
  const sidebar = page.locator('aside')
  const parent = sidebar.getByRole('link', { name: /Hồ sơ cần duyệt/ })
  const eligibility = sidebar.getByRole('link', { name: /Điều kiện tham gia/ })
  const competency = sidebar.getByRole('link', { name: /Năng lực chuyên môn/ })
  await expect(parent).toContainText('5')
  await expect(page.getByRole('columnheader', { name: 'Giai đoạn đánh giá', exact: true })).toBeVisible()
  await expect(eligibility).toContainText('3')
  await expect(competency).toContainText('2')
  await expect(sidebar.getByRole('list', { name: 'Hồ sơ cần duyệt', exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Vòng xét duyệt', exact: true })).toHaveCount(0)
  for (const child of [eligibility, competency]) {
    expect(await child.locator('span').first().evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  await competency.click()
  await expect(page).toHaveURL(/\/reviewer\/gate-2$/)
  await expect(competency).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('columnheader', { name: 'Giai đoạn đánh giá', exact: true })).toHaveCount(0)
  await expect(page.getByRole('table').getByText('Xác minh bởi chuyên gia', { exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: /\d+ ngày$/ }).first()).toBeVisible()
  await expect(parent).not.toHaveAttribute('aria-current', 'page')
  await page.reload()
  await expect(competency).toHaveAttribute('aria-current', 'page')
  await sidebar.getByRole('button', { name: 'Thu gọn thanh bên', exact: true }).click()
  await expect(competency).toHaveCount(0)
  await expect(parent).toHaveAttribute('aria-current', 'page')
  await sidebar.getByRole('button', { name: 'Mở rộng thanh bên', exact: true }).click()
  await expect(competency).toHaveAttribute('aria-current', 'page')
  await page.screenshot({ path: 'test-results/reviewer-sidebar-nested-desktop.png', fullPage: true, animations: 'disabled' })
})

test('desktop queue remains a table and scrolls within its own frame', async ({ page }) => {
  await session(page)
  for (const width of [1280, 1600]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/reviewer')
    const table = page.getByRole('table')
    await expect(table.getByRole('row').nth(1)).toBeVisible()
    await expect(table).toHaveCSS('display', 'table')
    await expect(table.getByRole('row').nth(1)).toHaveCSS('display', 'table-row')
    const sizes = await table.evaluate((element) => {
      const frame = element.parentElement!
      return { page: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth, frame: frame.clientWidth, content: frame.scrollWidth, overflow: getComputedStyle(frame).overflowX }
    })
    expect(sizes.page).toBeLessThanOrEqual(sizes.viewport + 1)
    expect(sizes.overflow).toBe('auto')
    if (width === 1280) expect(sizes.content).toBeGreaterThan(sizes.frame)
  }
})

test('general filters survive navigation while the reviewer search stays out of the URL', async ({ page }) => {
  await session(page, { initiallyHeld: true })
  const href = '/reviewer/gate-1?claim=MINE&sort=submittedAt%3Adesc&page=2&size=5'
  await page.goto(href)
  const search = page.getByRole('searchbox', { name: 'Tìm hồ sơ', exact: true })
  const searched = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname.endsWith('/review-queue') && url.searchParams.get('q') === 'Minh'
  })
  await search.fill('Minh')
  await searched
  expect(await page.evaluate(() => sessionStorage.getItem('reviewer.queueContext'))).toBeNull()
  await expect(page).not.toHaveURL(/q=Minh/)
  await expect(page.getByRole('combobox', { name: /Người xử lý/ })).toContainText('Của tôi')
  await page.goto(href)
  await page.reload()
  await expect(search).toHaveValue('')
  await page.getByRole('link', { name: '#REVIEW-O', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Nguyễn Minh', exact: true })).toBeVisible()
  await expect(page.locator('aside').getByRole('link', { name: /Điều kiện tham gia/ })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('link', { name: 'Về hàng đợi', exact: true }).click()
  await expect(page).toHaveURL(href)
  await page.locator('aside').getByRole('link', { name: /Năng lực chuyên môn/ }).click()
  await page.goBack()
  await expect(page).toHaveURL(href)
})

for (const gate of ['gate-1', 'gate-2']) {
  test(`${gate} deep link shows server claim state and the assessment before references`, async ({ page }) => {
    const detailRequests = await session(page)
    await page.goto(`/reviewer/${gate}/review-one`)
    await expect(page.getByRole('heading', { name: 'Nguyễn Minh', exact: true })).toHaveCount(0)
    await expect(page.getByRole('tablist')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Nhận hồ sơ', exact: true })).toBeVisible()
    expect(detailRequests[gate === 'gate-1' ? 'applications' : 'qualifications']).toBe(0)
    await page.getByRole('button', { name: 'Nhận hồ sơ', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Nguyễn Minh', exact: true })).toBeVisible()
    await expect(page.getByRole('tablist')).toBeVisible()
    await expect(page.getByRole('radio', { name: 'Đạt', exact: true }).first()).toBeEnabled()
    const reference = await page.getByRole('tablist').boundingBox()
    const assessment = await page.locator(gate === 'gate-1' ? '#eligibility-title' : '#competency-title').boundingBox()
    if (reference && assessment) expect(assessment.x).toBeLessThan(reference.x)
    await page.screenshot({ path: `test-results/reviewer-${gate}-desktop.png`, fullPage: true, animations: 'disabled' })
  })
}

test('failed counts stay unknown, and history opens the audit tab', async ({ page }) => {
  await session(page, { countsFail: true, initiallyHeld: true })
  await page.goto('/reviewer')
  const all = page.locator('aside').getByRole('link', { name: /Hồ sơ cần duyệt/ })
  await expect(all).toHaveText('Hồ sơ cần duyệt')
  await page.goto('/reviewer/history')
  await page.getByRole('link', { name: '#REVIEW-O', exact: true }).click()
  await expect(page).toHaveURL(/tab=history/)
  await expect(page.getByRole('tab', { name: /Lịch sử/ })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('link', { name: 'Về hàng đợi', exact: true }).click()
  await expect(page).toHaveURL('/reviewer/history')
})

for (const gate of ['gate-1', 'gate-2']) {
  test(`${gate} decision dialog summarizes the correct next step without submitting`, async ({ page }) => {
    await session(page, { ready: true })
    let decisions = 0
    await page.route('**/api/v1/admin/experts/**/decision', route => { decisions++; return route.abort() })
    await page.goto(`/reviewer/${gate}/review-one`)
    await page.getByRole('button', { name: 'Nhận hồ sơ', exact: true }).click()
    if (gate === 'gate-2') await page.locator('button[aria-controls="competency-editor"]').last().click()
    await page.getByRole('button', { name: gate === 'gate-1' ? 'Xác nhận đủ điều kiện' : 'Xác nhận kết quả', exact: true }).click()
    const modal = page.getByRole('dialog')
    await expect(modal).toBeVisible()
    await expect(modal).toHaveCSS('opacity', '1')
    await expect(modal).toContainText(gate === 'gate-1' ? 'Xác minh bởi chuyên gia' : 'phê duyệt cuối cùng')
    for (const disclosure of await modal.locator('details').all()) {
      await expect(disclosure).not.toHaveAttribute('open', '')
    }
    await page.screenshot({ path: `test-results/reviewer-${gate}-decision-desktop.png`, fullPage: true, animations: 'disabled' })
    await modal.getByRole('button', { name: 'Hủy', exact: true }).click()
    await expect(modal).not.toBeVisible()
    expect(decisions).toBe(0)
  })
}
