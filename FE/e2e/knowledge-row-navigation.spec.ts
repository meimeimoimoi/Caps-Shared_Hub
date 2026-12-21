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
