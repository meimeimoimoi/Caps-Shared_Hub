import { expect, test, type Page } from '@playwright/test'
import { docx } from './support/docx'

/* Flow 2 on the real stack: Knowledge Admin pages → gateway → ingestion → RabbitMQ → crawler worker.
 * Unlike the other specs nothing is mocked, so it only runs when E2E_KADMIN_PASSWORD is set, against a dev
 * server the gateway CORS allows (E2E_PORT=5173), with ingestion and `crawler/worker.py` sharing one
 * InternalApi key. Without ai-service, indexing is not covered. */

const password = process.env.E2E_KADMIN_PASSWORD
test.skip(!password, 'needs the real stack and E2E_KADMIN_PASSWORD')
// The crawler worker parses the upload asynchronously
test.setTimeout(90_000)

const DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

async function signIn(page: Page) {
  await page.goto('/login')
  await page
    .getByRole('button', { name: 'Tiếp tục bằng email', exact: true })
    .click()
  await page.locator('input[name="email"]').fill('kadmin@caps.test')
  await page.locator('input[name="password"]').fill(password!)
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  await expect(page).toHaveURL(/\/knowledge$/)
}

/** Uploads a two-article circular through the dialog; returns its document number */
async function upload(page: Page, tag: string) {
  const stamp = `${Date.now()}`
  const number = `E2E-${tag}-${stamp}/2026/TT-BTC`
  await page.goto('/knowledge/uploads')
  await page.getByRole('button', { name: 'Tải văn bản lên' }).first().click()
  const form = page.locator('form').filter({ hasText: 'Tên văn bản' })
  await form.locator('input[type="file"]').setInputFiles({
    name: `${tag}-${stamp}.docx`,
    mimeType: DOCX,
    buffer: docx([
      'THÔNG TƯ',
      'Chương I',
      'QUY ĐỊNH CHUNG',
      'Điều 1. Phạm vi điều chỉnh',
      `1. Thông tư này dùng cho kiểm thử ${stamp}.`,
      '2. Không áp dụng cho hồ sơ thật.',
      'Điều 2. Đối tượng áp dụng',
      '1. Doanh nghiệp thử nghiệm:',
      'a) Doanh nghiệp nhỏ;',
      'b) Doanh nghiệp vừa.',
    ]),
  })
  await form.getByLabel('Tên văn bản').fill(`Thông tư thử giao diện ${tag}`)
  await form.getByLabel('Số hiệu văn bản').fill(number)
  await form.getByLabel('Loại văn bản').selectOption('Thông tư')
  await form.getByLabel('Cơ quan ban hành').fill('Bộ Tài chính')
  await form.getByLabel('Ngày ban hành').fill('2026-01-15')
  await form.getByLabel('Ngày hiệu lực').fill('2026-03-01')
  await form.getByRole('button', { name: 'Tải lên' }).click()
  await expect(page.getByRole('table')).toContainText(`${tag}-${stamp}.docx`)
  return number
}

/** Waits until the worker has parsed the upload and the queue lists it, then opens its review */
async function openFromQueue(page: Page, number: string) {
  const link = page.getByRole('link', { name: number })
  await expect(async () => {
    await page.goto('/knowledge/queue')
    await expect(link).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 60_000 })
  await link.click()
  await expect(page).toHaveURL(/\/knowledge\/documents\/[\w-]+\/review$/)
}

test.beforeEach(async ({ page }) => signIn(page))

test('F2.1–F2.5 · tải lên, worker bóc tách, vào hàng chờ, rà soát được nội dung và bản gốc', async ({
  page,
  context,
}) => {
  const number = await upload(page, 'UI')
  await openFromQueue(page, number)

  // F2.3: the worker split the file into Chương / Điều / Khoản
  await expect(page.getByText('Nội dung đã bóc tách')).toBeVisible()
  await expect(page.getByText('Phạm vi điều chỉnh').first()).toBeVisible()
  await expect(page.getByText('Đối tượng áp dụng').first()).toBeVisible()
  await expect(page.getByText('2/2 Điều chưa rà soát')).toBeVisible()

  // F2.5: the original streams from the API with the access token (a DOCX then downloads in the new tab)
  const [file] = await Promise.all([
    page.waitForResponse(/\/knowledge\/documents\/[\w-]+\/file$/),
    context.waitForEvent('page'),
    page.getByRole('button', { name: 'Bản gốc' }).click(),
  ])
  expect(file.status()).toBe(200)
  expect(file.headers()['content-type']).toContain(DOCX)
})

test('F2.6 · từ chối cần lý do và đưa văn bản ra khỏi hàng chờ', async ({
  page,
}) => {
  const number = await upload(page, 'REJ')
  await openFromQueue(page, number)

  await page.getByRole('button', { name: 'Từ chối', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText(`Từ chối ${number}?`)
  await dialog.getByLabel('Lý do từ chối').fill('Kiểm thử e2e: sai số hiệu')
  await dialog.getByRole('button', { name: 'Từ chối văn bản' }).click()

  await expect(page).toHaveURL(/\/knowledge\/queue$/)
  await expect(page.getByText(`Đã từ chối ${number}`)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('link', { name: number })).toHaveCount(0)
})

// Marking the whole document (one call for every AUTO unit) and ticking the cross-check unlocks approval.
// Local ingestion has no ai-service, so the approval is saved and indexing reports INDEX_FAILED.
test('F2.6 · rà soát hết các Điều, đối chiếu đủ mục rồi duyệt', async ({
  page,
}) => {
  const number = await upload(page, 'APP')
  await openFromQueue(page, number)
  await page
    .getByRole('button', { name: 'Đánh dấu cả văn bản đã rà soát' })
    .click()
  await expect(page.getByText('Đã đánh dấu cả văn bản')).toBeVisible()
  await expect(page.getByText('Điều chưa rà soát')).toHaveCount(0)
  for (const box of await page.getByRole('checkbox').all()) await box.check()
  const approve = page.getByRole('button', { name: 'Duyệt và index' })
  await expect(approve).toBeEnabled()
  await approve.click()
  await expect(
    page.getByText(`Đã duyệt ${number}, đang index`).or(page.getByText(/Đã duyệt nhưng index lỗi/))
  ).toBeVisible({ timeout: 30_000 })
  await page.goto('/knowledge/queue')
  await expect(page.getByRole('link', { name: number })).toHaveCount(0)
})
