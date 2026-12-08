import { expect, test } from '@playwright/test'
import { mockKnowledgeStats } from '../src/features/knowledgeAdmin-analytics/api/fixtures'

import { knowledgeSession as session } from './support/knowledge-session'

const snapshot = () => mockKnowledgeStats(new Date('2026-12-07T10:00:00+07:00'))

test('dashboard shows pending, slow, refreshing, stale-error, offline and reload states', async ({
  page,
}, testInfo) => {
  await session(page)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.clock.install()
  let mode: 'hold' | 'success' | 'error' = 'hold'
  let release!: () => void
  let pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/api\/v1\/knowledge\/stats(?:\?|$)/, async (route) => {
    if (mode === 'hold') await pending
    if (mode === 'error')
      await route.fulfill({
        status: 503,
        json: { success: false, message: 'Server unavailable' },
      })
    else await route.fulfill({ json: { success: true, data: snapshot() } })
  })
  await page.goto('/knowledge')
  await expect(
    page.getByText('Đang tải dữ liệu từ máy chủ…', { exact: true })
  ).toBeVisible()
  await expect(
    page.getByText('Đang tải biểu đồ và số liệu theo tháng…', { exact: true })
  ).toBeVisible()
  await expect(
    page.getByText('Chưa có lượt thu thập nào', { exact: true })
  ).toHaveCount(0)
  await page.clock.fastForward(8_100)
  await expect(
    page.getByText(/Máy chủ đang phản hồi lâu hơn bình thường/)
  ).toBeVisible()
  mode = 'success'
  release()
  const pendingMetric = page.getByRole('link', {
    name: 'Chờ rà soát: 7. Xem chi tiết',
    exact: true,
  })
  await expect(pendingMetric).toBeVisible()
  const refresh = page.getByRole('button', {
    name: 'Tải lại dữ liệu tổng quan',
    exact: true,
  })
  await expect(refresh).toBeEnabled()

  mode = 'hold'
  pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await refresh.click()
  await expect(
    page.getByText('Đang cập nhật dữ liệu…', { exact: true })
  ).toBeVisible()
  await expect(pendingMetric).toBeVisible()
  await expect(
    page.getByRole('button', {
      name: 'Đang tải lại dữ liệu tổng quan',
      exact: true,
    })
  ).toBeDisabled()
  mode = 'error'
  release()
  await page.clock.fastForward(2_000)
  await expect(
    page.getByRole('alert').filter({ hasText: 'Không thể lấy dữ liệu mới' })
  ).toBeVisible()
  await expect(pendingMetric).toBeVisible()
  mode = 'success'
  await refresh.click()
  await expect(page.getByText(/Cập nhật lúc/)).toBeVisible()
  await expect(
    page.getByRole('alert').filter({ hasText: 'Không thể lấy dữ liệu mới' })
  ).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath('dashboard-desktop.png'),
    fullPage: true,
  })

  await page.context().setOffline(true)
  await expect(
    page.getByText('Đang ngoại tuyến · sẽ cập nhật khi có kết nối', {
      exact: true,
    })
  ).toBeVisible()
  await expect(refresh).toBeDisabled()
  await expect(pendingMetric).toBeVisible()
  await page.context().setOffline(false)
  await expect(refresh).toBeEnabled()

  mode = 'hold'
  pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.reload()
  await expect(
    page.getByText('Đang tải dữ liệu từ máy chủ…', { exact: true })
  ).toBeVisible()
  mode = 'success'
  release()
  await expect(pendingMetric).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(
    page.getByRole('heading', { name: 'Tổng quan', exact: true })
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath('dashboard-mobile.png'),
    fullPage: true,
  })
  const overflow = await page.evaluate(() => ({
    viewport: innerWidth,
    width: document.documentElement.scrollWidth,
    elements: Array.from(document.querySelectorAll('main *'))
      .filter(
        (element) => element.getBoundingClientRect().right > innerWidth + 2
      )
      .slice(0, 12)
      .map((element) => ({
        tag: element.tagName,
        cls: element.className,
        width: element.getBoundingClientRect().width,
      })),
  }))
  expect(overflow.width, JSON.stringify(overflow)).toBeLessThanOrEqual(
    overflow.viewport + 1
  )
  expect(errors).toEqual([])
})

test('initial server error stops loading and offers recovery without empty-data claims', async ({
  page,
}) => {
  await session(page)
  let fail = true
  await page.route(/\/api\/v1\/knowledge\/stats(?:\?|$)/, (route) =>
    route.fulfill(
      fail
        ? { status: 503, json: { success: false, message: 'Unavailable' } }
        : { json: { success: true, data: snapshot() } }
    )
  )
  await page.goto('/knowledge')
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'Không tải được dữ liệu tổng quan' })
  ).toBeVisible()
  await expect(
    page.getByText('Đang tải biểu đồ và số liệu theo tháng…')
  ).toHaveCount(0)
  await expect(
    page.getByText('Chưa có lượt thu thập nào', { exact: true })
  ).toHaveCount(0)
  fail = false
  await page.getByRole('button', { name: 'Thử tải lại', exact: true }).click()
  await expect(
    page.getByRole('link', {
      name: 'Chờ rà soát: 7. Xem chi tiết',
      exact: true,
    })
  ).toBeVisible()
})

test('growth charts remain available with only the current month', async ({
  page,
}) => {
  await session(page)
  const data = snapshot()
  data.months = data.months.slice(-1)
  await page.route(/\/api\/v1\/knowledge\/stats(?:\?|$)/, (route) =>
    route.fulfill({ json: { success: true, data } })
  )
  await page.goto('/knowledge')
  await expect(page.getByText(/Chưa đủ hai tháng đã chốt/)).toBeVisible()
  await expect(
    page.getByRole('figure', {
      name: 'Văn bản thu thập theo nguồn',
      exact: true,
    })
  ).toBeVisible()
  await expect(
    page.getByRole('figure', {
      name: 'Văn bản được duyệt vào kho',
      exact: true,
    })
  ).toBeVisible()
})
