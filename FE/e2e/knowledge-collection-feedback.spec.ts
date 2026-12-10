import { expect, test } from '@playwright/test'
import { knowledgeSession } from './support/knowledge-session'
import { mockKnowledgeStats } from '../src/features/knowledgeAdmin-analytics/api/fixtures'

test('collection localizes server errors and preserves its last successful data on refresh failure', async ({ page }) => {
  await knowledgeSession(page)
  await page.route(/\/api\/v1\/knowledge\/stats(?:\?|$)/, (route) => route.fulfill({ json: { success: true, data: mockKnowledgeStats() } }))
  let fail = true
  await page.route(/\/api\/v1\/knowledge\/documents\/collection(?:\?|$)/, (route) => route.fulfill(fail
    ? { status: 503, json: { success: false, message: 'AI vector service is unavailable.' } }
    : { json: { success: true, data: [{ knowledgeDocumentId: 'test-document', documentNumber: '01/2026/TT-BTC', title: 'Thông tư kiểm tra', chunkCount: 3, status: 'INDEXED' }] } }))
  await page.goto('/knowledge/collection')
  await expect(page.getByRole('alert')).toContainText('Dịch vụ tra cứu AI hiện chưa sẵn sàng')
  await expect(page.getByText('AI vector service is unavailable.', { exact: false })).toHaveCount(0)
  fail = false
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await expect(page.getByRole('cell', { name: 'Thông tư kiểm tra', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: '01/2026/TT-BTC', exact: true })).toBeVisible()
  fail = true
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('lần tải thành công trước đó')
  await expect(page.getByText('Thông tư kiểm tra', { exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Thao tác', exact: true })).toBeVisible()
})
