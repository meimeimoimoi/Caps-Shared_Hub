import { expect, test } from '@playwright/test'
import { knowledgeSession } from './support/knowledge-session'
import { mockKnowledgeStats } from '../src/features/knowledgeAdmin-analytics/api/fixtures'

const id = '10000000-0000-0000-0000-000000000001'
const document = {
  id,
  documentNumber: '01/2026/TT-BTC',
  title: 'Văn bản kiểm tra thao tác dòng',
  docType: 'Thông tư',
  source: 'MANUAL_UPLOAD',
  status: 'PENDING',
  hasContent: true,
  versionNo: 1,
  createdAt: '2026-12-01T10:00:00Z',
  effectiveFrom: '2026-12-01',
  lastError: null,
}

test.beforeEach(async ({ page }) => {
  await knowledgeSession(page)
  await page.route(/\/api\/v1\/knowledge\/stats(?:\?|$)/, (route) =>
    route.fulfill({ json: { success: true, data: mockKnowledgeStats() } })
  )
  await page.route(/\/api\/v1\/knowledge\/documents(?:\?|$)/, (route) =>
    route.fulfill({
      json: {
        success: true,
        data: { items: [document], total: 1, page: 1, pageSize: 20 },
      },
    })
  )
})

test('document details show review action only when content is ready', async ({ page }) => {
  let hasContent = true
  await page.route(`**/api/v1/knowledge/documents/${id}/preview`, (route) =>
    route.fulfill({ json: { success: true, data: {
      ...document,
      legalSourceId: 'source-1',
      contentJson: hasContent ? { chapters: [{ number: null, title: 'Nội dung', articles: [] }] } : null,
    } } })
  )
  await page.goto(`/knowledge/documents/${id}`)
  await expect(page.getByRole('link', { name: 'Rà soát văn bản' })).toHaveAttribute('href', `/knowledge/documents/${id}/review`)
  await expect(page.getByText('Phiên bản hiện tại', { exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Trạng thái xử lý' })).toBeVisible()
  hasContent = false
  await page.reload()
  await expect(page.getByRole('link', { name: 'Rà soát văn bản' })).toHaveCount(0)
})

test('a legal source without relationships has a concise empty tree', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/v1/knowledge/sources/source-1/tree', (route) =>
    route.fulfill({ json: { success: true, data: {
      id: 'source-1', documentNumber: '01/2026/TT-BTC', title: 'Tên văn bản kiểm tra',
      docType: 'Thông tư', relationType: null, children: [],
    } } })
  )
  await page.goto('/knowledge/legal-sources/source-1')
  await expect(page.getByRole('heading', { name: '01/2026/TT-BTC' })).toBeVisible()
  await expect(page.getByText('Tên văn bản kiểm tra', { exact: true })).toHaveCount(1)
  await expect(page.getByText(/Chưa ghi nhận quan hệ sửa đổi/)).toBeVisible()
  await expect(page.getByRole('link', { name: /Xem phiên bản trong kho/ })).toHaveAttribute('href', /\/knowledge\/documents\?q=/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('clicking a non-link cell opens review without automatically approving a ready document', async ({
  page,
}) => {
  let approvals = 0
  await page.addInitScript(
    (key) => sessionStorage.setItem(`knowledge-review-ready:${key}`, '1'),
    id
  )
  await page.route(`**/api/v1/knowledge/documents/${id}/approve`, (route) => {
    approvals++
    return route.fulfill({ json: { success: true, data: {} } })
  })
  await page.goto('/knowledge/documents')
  const row = page
    .getByRole('row')
    .filter({ hasText: 'Văn bản kiểm tra thao tác dòng' })
  await expect(row).toBeVisible()
  const approve = row.getByRole('button', { name: 'Duyệt và lập chỉ mục', exact: true })
  // A legacy, unscoped marker cannot authorize a different session.
  await expect(approve).toHaveCount(0)
  await page.evaluate(async (documentId) => {
    const path = '/src/features/knowledgeAdmin-review-approval/utils/crosscheckDraft.ts'
    const { saveReviewReady } = await import(path)
    saveReviewReady(documentId, true)
  }, id)
  await page.locator('a[href="/knowledge/queue"]:visible').first().click()
  await expect(approve).toBeVisible()
  await row.getByRole('cell', { name: 'Mới', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/knowledge/documents/${id}/review$`))
  expect(approvals).toBe(0)
})

test('delete control opens its confirmation instead of navigating; row padding still opens detail', async ({
  page,
}) => {
  await page.goto('/knowledge/documents')
  const row = page
    .getByRole('row')
    .filter({ hasText: 'Văn bản kiểm tra thao tác dòng' })
  await row
    .getByRole('button', { name: 'Xoá 01/2026/TT-BTC', exact: true })
    .click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page).toHaveURL(/\/knowledge\/documents$/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const cell = row.getByRole('cell', { name: 'Mới', exact: true })
  await cell.click({ position: { x: 5, y: 5 } })
  await expect(page).toHaveURL(new RegExp(`/knowledge/documents/${id}$`))
})

test('an indirect VBPL match warns the reviewer in the queue and before approval', async ({ page }) => {
  const related = { ...document, source: 'CRAWL_VBPL', isIndirectTndnMatch: true }
  await page.route(/\/api\/v1\/knowledge\/documents(?:\?|$)/, (route) =>
    route.fulfill({
      json: { success: true, data: { items: [related], total: 1, page: 1, pageSize: 20 } },
    })
  )
  await page.route('**/api/v1/knowledge/documents/' + id + '/preview', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          ...related,
          legalSourceId: 'source-1',
          metadata: { scope: { classification: 'RELATED' } },
          contentJson: { chapters: [{ number: null, title: 'Nội dung', articles: [
            { number: '1', title: 'Kế toán', units: [{ id: 'u1', text: 'Kế toán doanh nghiệp' }] },
          ] }] },
        },
      },
    })
  )
  await page.goto('/knowledge/queue')
  const row = page.getByRole('row').filter({ hasText: document.title })
  await expect(row.getByText('Liên quan gián tiếp')).toBeVisible()
  await row.getByText('Liên quan gián tiếp').click()
  await expect(page.getByText(/Văn bản liên quan gián tiếp đến thuế TNDN/)).toBeVisible()
})
