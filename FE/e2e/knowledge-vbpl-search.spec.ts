import { expect, test } from '@playwright/test'
import { knowledgeSession } from './support/knowledge-session'

test('VBPL can retry an unclassified page after the service recovers', async ({
  page,
}) => {
  await knowledgeSession(page)
  let classified = false
  await page.route('**/api/v1/knowledge/crawl-jobs/vbpl-search?*', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          items: [
            {
              id: '1',
              title: 'Thuế TNDN',
              scope: classified ? 'DIRECT' : undefined,
            },
          ],
          total: 1,
          pageSize: 10,
        },
      },
    })
  )
  await page.goto('/knowledge/sources')
  await page.getByRole('button', { name: /Tìm kiếm và nạp/ }).click()
  const dialog = page.getByRole('dialog')
  const input = dialog.getByRole('searchbox')
  await input.fill('TNDN')
  await input.press('Enter')
  await expect(dialog.getByRole('alert')).toContainText('chưa trả về phân loại')
  classified = true
  await input.press('Enter')
  const checkbox = dialog.getByRole('checkbox', { name: 'Chọn Thuế TNDN' })
  await checkbox.check()
  await expect(checkbox).toBeChecked()
})

test('VBPL selections survive paging, another keyword and reopening the dialog', async ({
  page,
}) => {
  await knowledgeSession(page)
  await page.route('**/api/v1/knowledge/crawl-jobs/vbpl-search?*', (route) => {
    const params = new URL(route.request().url()).searchParams
    const keyword = params.get('keyword')
    const id = keyword === 'Thuế' ? params.get('page') : '3'
    const items =
      keyword === 'xyz'
        ? []
        : [{ id, title: keyword + ' ' + id, scope: 'DIRECT' }]
    return route.fulfill({
      json: {
        success: true,
        data: {
          items,
          pageSize: 1,
          total: keyword === 'Thuế' ? 2 : items.length,
        },
      },
    })
  })
  await page.goto('/knowledge/sources')
  const open = page.getByRole('button', { name: /Tìm kiếm và nạp/ })
  await open.click()
  const dialog = page.getByRole('dialog')
  const input = dialog.getByRole('searchbox')
  const submit = async (keyword: string) => {
    await input.fill(keyword)
    await input.press('Enter')
  }
  await submit('  Thuế  ')
  const title = dialog.getByRole('link', { name: /Thuế 1/ })
  await expect(title).toHaveAttribute(
    'href',
    'https://vbpl.vn/van-ban/chi-tiet/1'
  )
  await expect(title).toHaveAttribute('target', '_blank')
  await dialog.getByRole('checkbox', { name: 'Chọn Thuế 1' }).check()
  await dialog.getByRole('navigation').getByRole('button').last().click()
  await dialog.getByRole('checkbox', { name: 'Chọn Thuế 2' }).check()
  await submit('Hóa đơn')
  await dialog.getByRole('checkbox', { name: 'Chọn Hóa đơn 3' }).check()
  await submit('xyz')
  await expect(dialog.getByText(/Không tìm thấy văn bản/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Xem đã chọn (3)' }).click()
  await dialog.getByRole('checkbox', { name: 'Chọn Thuế 2' }).click()
  await expect(dialog.getByText('Đã chọn 2 văn bản')).toBeVisible()
  await page.keyboard.press('Escape')
  await open.click()
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(2)
})

test('VBPL loads only the next page, cancels on a new keyword and reuses cached results', async ({
  page,
}) => {
  await knowledgeSession(page)
  const now = Date.now()
  await page.clock.setFixedTime(now)
  const requests: string[] = []
  let finishSecond!: () => void
  const second = new Promise<void>((resolve) => {
    finishSecond = resolve
  })
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/v1/knowledge/crawl-jobs/vbpl-search?*',
    async (route) => {
      const params = new URL(route.request().url()).searchParams
      const keyword = params.get('keyword')
      const number = Number(params.get('page'))
      requests.push(keyword + ':' + number)
      if (number === 2) await second
      if (number === 3 || keyword === 'Chậm') await held
      const items = Array.from({ length: 10 }, (_, i) => {
        const id = keyword + '-' + ((number - 1) * 10 + i + 1)
        return { id, title: id, scope: 'DIRECT' }
      })
      await route.fulfill({
        json: {
          success: true,
          data: { items, pageSize: 10, total: keyword === 'Thuế' ? 30 : 10 },
        },
      })
    }
  )
  await page.goto('/knowledge/sources')
  await page.getByRole('button', { name: /Tìm kiếm và nạp/ }).click()
  const dialog = page.getByRole('dialog')
  const input = dialog.getByRole('searchbox')
  const submit = async (term: string) => {
    await input.fill(term)
    await input.press('Enter')
  }
  await submit('Thuế')
  await expect(dialog.getByRole('checkbox')).toHaveCount(10)
  await expect.poll(() => requests).toEqual(['Thuế:1', 'Thuế:2'])
  await dialog.getByRole('checkbox').first().check()
  await dialog.getByRole('navigation').getByRole('button').last().click()
  await expect(dialog.getByText('Đang tìm trên VBPL…')).toBeVisible()
  finishSecond()
  await expect(dialog.getByText('Thuế-11', { exact: true })).toBeVisible()
  await expect.poll(() => requests).toEqual(['Thuế:1', 'Thuế:2', 'Thuế:3'])
  const aborted = page.waitForEvent('requestfailed', (request) =>
    request.url().includes('page=3')
  )
  await submit('Chậm')
  await aborted
  await expect.poll(() => requests.at(-1)).toBe('Chậm:1')
  await submit('VAT')
  await expect(dialog.getByText('VAT-1', { exact: true })).toBeVisible()
  release()
  await page.clock.setFixedTime(now + 14 * 60_000)
  await submit('Thuế')
  await expect(dialog.getByRole('checkbox').first()).toBeChecked()
  await submit('Thuế')
  expect(requests).toEqual(['Thuế:1', 'Thuế:2', 'Thuế:3', 'Chậm:1', 'VAT:1'])
  await page.clock.setFixedTime(now + 16 * 60_000)
  await submit('VAT')
  await expect
    .poll(() => requests.filter((key) => key === 'VAT:1'))
    .toHaveLength(2)
})

test('VBPL advances the prefetch window by the distance travelled and stops at the last page', async ({
  page,
}) => {
  await knowledgeSession(page)
  const requests: number[] = []
  await page.route('**/api/v1/knowledge/crawl-jobs/vbpl-search?*', (route) => {
    const number = Number(
      new URL(route.request().url()).searchParams.get('page')
    )
    requests.push(number)
    const items = [
      { id: String(number), title: 'Văn bản ' + number, scope: 'DIRECT' },
    ]
    return route.fulfill({
      json: { success: true, data: { items, pageSize: 10, total: 75 } },
    })
  })
  await page.goto('/knowledge/sources')
  await page.getByRole('button', { name: /Tìm kiếm và nạp/ }).click()
  const dialog = page.getByRole('dialog')
  const input = dialog.getByRole('searchbox')
  await input.fill('Thuế')
  await input.press('Enter')
  const go = async (number: number) => {
    await dialog
      .getByRole('navigation')
      .getByText(String(number), { exact: true })
      .click()
    await expect(
      dialog.getByText('Văn bản ' + number, { exact: true })
    ).toBeVisible()
  }
  const pages = () => [...requests].sort((a, b) => a - b)
  await expect.poll(pages).toEqual([1, 2])
  await go(3)
  await expect.poll(pages).toEqual([1, 2, 3, 4, 5])
  await go(4)
  await expect.poll(pages).toEqual([1, 2, 3, 4, 5, 6])
  await go(6)
  await expect.poll(pages).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  await go(8)
  await go(7)
  expect(pages()).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
})

test('VBPL sends only checked IDs, preserves them on conflict and opens the accepted run', async ({
  page,
}) => {
  await knowledgeSession(page)
  const url = '**/api/v1/knowledge/crawl-jobs'
  const job = {
    id: '10d4c993-12f8-4ac7-baa2-146b96ede111',
    status: 'RUNNING',
    triggerType: 'MANUAL',
    startedAt: new Date().toISOString(),
    docsFound: 0,
    detail: {
      request: { sources: ['vbpl'], vbplDocumentIds: ['150958', 'a1-b2'] },
    },
  }
  const bodies: unknown[] = []
  await page.route(url + '/vbpl-search?*', (route) => {
    const keyword = new URL(route.request().url()).searchParams.get('keyword')
    const items = [
      {
        id: keyword === 'Thuế' ? '150958' : 'a1-b2',
        title: keyword,
        scope: keyword === 'Thuế' ? 'DIRECT' : 'RELATED',
      },
      { id: '3', title: 'Luật Hôn nhân', scope: 'OUT_OF_SCOPE' },
      { id: '4', title: 'Thiếu dữ liệu' },
    ]
    return route.fulfill({
      json: {
        success: true,
        data: { items, total: items.length, pageSize: 10 },
      },
    })
  })
  await page.route(url + '/vbpl-selection', (route) => {
    bodies.push(route.request().postDataJSON())
    if (bodies.length === 1)
      return route.fulfill({
        status: 409,
        json: { code: 'CRAWL_ALREADY_RUNNING' },
      })
    return route.fulfill({ status: 202, json: { success: true, data: job } })
  })
  await page.route(url + '/' + job.id, (route) =>
    route.fulfill({ json: { success: true, data: job } })
  )
  await page.goto('/knowledge/sources')
  await page.getByRole('button', { name: /Tìm kiếm và nạp/ }).click()
  const dialog = page.getByRole('dialog')
  const submit = dialog.getByRole('button', { name: 'Cào và đưa vào hàng chờ' })
  await expect(submit).toBeDisabled()
  for (const keyword of ['Thuế', 'Hóa đơn']) {
    await dialog.getByRole('searchbox').fill(keyword)
    await dialog.getByRole('searchbox').press('Enter')
    await dialog.getByRole('checkbox', { name: 'Chọn ' + keyword }).check()
  }
  await expect(dialog.getByText('Chưa phân loại')).toBeVisible()
  await expect(
    dialog.getByRole('checkbox', { name: 'Chọn Thiếu dữ liệu' })
  ).toBeDisabled()
  await expect(dialog.getByText('Ngoài phạm vi', { exact: true })).toBeVisible()
  await expect(
    dialog.getByRole('checkbox', { name: 'Chọn Luật Hôn nhân' })
  ).toBeDisabled()
  await expect(
    dialog.getByRole('link', { name: /Luật Hôn nhân/ })
  ).toHaveAttribute('href', 'https://vbpl.vn/van-ban/chi-tiet/3')
  await dialog.getByRole('button', { name: 'Có thể chọn', exact: true }).click()
  await expect(dialog.getByRole('checkbox')).toHaveCount(1)
  await expect(dialog.getByRole('checkbox')).toBeChecked()
  await dialog.getByRole('button', { name: 'Tất cả', exact: true }).click()
  await expect(dialog.getByRole('checkbox')).toHaveCount(3)
  await expect(dialog.getByText('Có liên quan', { exact: true })).toBeVisible()
  await expect(dialog.getByText(/Có văn bản liên quan gián tiếp/)).toBeVisible()
  await submit.click()
  await expect(dialog.getByRole('alert')).toContainText(
    'Đang có một lần thu thập chạy'
  )
  await expect(
    dialog.getByRole('button', { name: 'Xem đã chọn (2)' })
  ).toBeVisible()
  await submit.click()
  await expect(page).toHaveURL('/knowledge/sources/runs/' + job.id)
  await expect(page.getByText('2 văn bản đã chọn')).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Xem hàng đợi duyệt' })
  ).toHaveAttribute('href', '/knowledge/queue')
  expect(bodies).toEqual([
    { vbplDocumentIds: ['150958', 'a1-b2'] },
    { vbplDocumentIds: ['150958', 'a1-b2'] },
  ])
})

test('VBPL keeps the mobile footer visible and explains an empty filtered page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 750 })
  await knowledgeSession(page)
  const title = 'Luật Hôn nhân và gia đình'
  await page.route('**/api/v1/knowledge/crawl-jobs/vbpl-search?*', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          items: Array.from({ length: 10 }, (_, i) => ({
            id: String(i + 1),
            title,
            scope: 'OUT_OF_SCOPE',
          })),
          total: 10,
          pageSize: 10,
        },
      },
    })
  )
  await page.goto('/knowledge/sources')
  await page.getByRole('button', { name: /Tìm kiếm và nạp/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('searchbox').fill('hôn nhân')
  await dialog.getByRole('searchbox').press('Enter')
  await expect(
    dialog.getByRole('link', { name: new RegExp(title) })
  ).toHaveCount(10)
  await expect(
    dialog.getByRole('button', { name: 'Xem đã chọn (0)' })
  ).toBeInViewport()
  await expect(
    dialog.getByRole('button', { name: 'Cào và đưa vào hàng chờ' })
  ).toBeInViewport()
  await dialog.getByRole('button', { name: 'Có thể chọn', exact: true }).click()
  await expect(
    dialog.getByText('Trang này không có văn bản có thể chọn.')
  ).toBeVisible()
  await dialog.getByRole('button', { name: 'Tất cả', exact: true }).click()
  await expect(dialog.getByRole('checkbox').first()).toBeDisabled()
})
