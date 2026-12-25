import { expect, test, type Page } from '@playwright/test'
import { gateway, login } from './support/gateway'

/* Client side of Flow 5 on the dev demo data. The customer workspace requires sign-in, so each test
 * signs in through a mocked gateway first. Each test is one branch of the Business Flow; amounts follow
 * the settlement matrix. */

const heading = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { name })

test.beforeEach(async ({ page }) => {
  await gateway(page)
  await login(page)
  await expect(page).toHaveURL(/\/ai-assistant$/)
})

test('Trang Trợ lý AI cũng có thông báo hồ sơ', async ({ page }) => {
  await page.route('**/api/v1/notifications/me', (route) =>
    route.fulfill({
      json: {
        data: {
          unreadCount: 1,
          items: [
            {
              id: 'n1',
              type: 'REVIEW_CASE_STATUS_CHANGED',
              data: { toStatus: 'AWAITING_ACCEPTANCE', link: '/cases/c1' },
              readAt: null,
              createdAt: '2026-12-20T08:00:00Z',
            },
          ],
        },
      },
    })
  )
  await page.reload()
  await expect(page).toHaveURL(/\/ai-assistant$/)
  await page.getByRole('button', { name: 'Thông báo, 1 chưa đọc' }).click()
  await expect(page.locator('a[href="/cases/c1"]')).toBeVisible()
})

test('Bước 1 · gửi yêu cầu từ Sàn tới hồ sơ chờ chuyên gia nhận', async ({
  page,
}) => {
  await page.goto('/experts/1')
  await page.getByRole('button', { name: 'Gửi yêu cầu thẩm định' }).click()
  await expect(page).toHaveURL(/\/cases\/new\?expert=1&service=[\w-]+$/)
  // Wait for the lazy-loaded request page instead of matching the previous profile.
  await expect(
    page.getByRole('heading', { name: 'Gửi yêu cầu thẩm định', level: 1 })
  ).toBeVisible()

  const submit = page.getByRole('button', {
    name: 'Xác nhận và thanh toán',
    exact: true,
  })
  await page
    .getByRole('button', { name: 'Chọn tài liệu có sẵn', exact: true })
    .click()
  await page.locator('[id$="-document-options"] button').first().click()
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click()
  // Nothing is created before the review step's confirmation
  await expect(
    page.getByRole('heading', { name: 'Xác nhận thông tin' })
  ).toBeVisible()
  await submit.click()
  await expect(
    page.getByText('Xác nhận điều khoản để gửi yêu cầu.')
  ).toBeVisible()
  await page.getByRole('checkbox').check()
  await submit.click()
  await expect(page).toHaveURL(/\/cases\/RC-2026-0419$/)
  await expect(heading(page, /Đang chờ .+ nhận yêu cầu/)).toBeVisible()
  await expect(page.getByText('Chưa thanh toán', { exact: true })).toBeVisible()
})

test('Bước 2 · thanh toán trong hạn 24 giờ thì tiền được giữ hộ', async ({
  page,
}) => {
  await page.goto('/cases/RC-2026-0418')
  // The demo payment window remains 24 hours; the shared clock displays HH:MM:SS.
  await expect(page.getByRole('timer')).toHaveText(/^\d{2}:\d{2}:\d{2}$/)

  await page.getByRole('button', { name: /^Thanh toán 6\.500\.000/ }).click()
  await expect(
    heading(page, 'Đã giữ khoản thanh toán, chờ chuyên gia bắt đầu')
  ).toBeVisible()
  await expect(page.getByText('Đang giữ hộ')).toBeVisible()
  await expect(page.getByText('Thanh toán thành công · giữ hộ')).toBeVisible()
})

test('Bước 2 · quá 24 giờ không thanh toán thì hủy và giải phóng lịch', async ({
  page,
}) => {
  await page.clock.install()
  await page.goto('/cases/RC-2026-0418')
  await expect(page.getByRole('timer')).toBeVisible()

  await page.clock.fastForward('24:00:00')
  await expect(heading(page, 'Yêu cầu đã hủy do chưa thanh toán')).toBeVisible()
  await expect(
    page.getByText('Hết hạn thanh toán', { exact: true })
  ).toBeVisible()
})

test('Bước 4 · phản hồi yêu cầu bổ sung đưa hồ sơ về đang thẩm định', async ({
  page,
}) => {
  await page.goto('/cases/RC-2026-0412')
  const send = page.getByRole('button', { name: 'Gửi phản hồi' })
  await send.click()
  await expect(
    page.getByText('Nhập nội dung phản hồi hoặc đính kèm ít nhất một tài liệu.')
  ).toBeVisible()

  await page
    .getByRole('textbox', { name: 'Nội dung phản hồi', exact: true })
    .fill('Đã tải lên bảng EBITDA 2025 và Phụ lục I đã ký.')
  await send.click()
  await expect(heading(page, 'Chuyên gia đang thẩm định hồ sơ')).toBeVisible()
})

test('Bước 4 · hủy khi đang thẩm định quyết toán 50 / 30 / 20', async ({
  page,
}) => {
  await page.goto('/cases/RC-2026-0371') // phí 2.200.000
  await page.getByRole('button', { name: 'Yêu cầu hủy hồ sơ' }).click()

  const dialog = page.getByRole('dialog', { name: 'Hủy hồ sơ đang thẩm định?' })
  await expect(dialog).toContainText('1.100.000')
  await dialog.getByRole('button', { name: 'Xác nhận hủy' }).click()

  await expect(heading(page, 'Hồ sơ đã chấm dứt')).toBeVisible()
  // The client sees only their refund and what they paid; the expert's and platform's shares stay internal
  const receipt = page.getByRole('region', { name: 'Quyết toán khoản phí' })
  for (const amount of ['1.100.000', '2.200.000'])
    await expect(receipt).toContainText(amount)
  for (const internal of ['660.000', '440.000'])
    await expect(receipt).not.toContainText(internal)
})

test('Bước 6 · nghiệm thu quyết toán 60 / 40 rồi đánh giá chuyên gia', async ({
  page,
}) => {
  await page.goto('/cases/RC-2026-0397') // VERIFIED, phí 2.500.000
  await page.getByRole('button', { name: 'Nghiệm thu kết quả' }).click()
  await page
    .getByRole('dialog', { name: 'Nghiệm thu kết quả?' })
    .getByRole('button', { name: 'Xác nhận nghiệm thu', exact: true })
    .click()

  await expect(heading(page, 'Hồ sơ đã hoàn tất')).toBeVisible()
  // Nothing comes back on acceptance; the expert's 1.500.000 and the platform's 1.000.000 are not shown
  const receipt = page.getByRole('region', { name: 'Quyết toán khoản phí' })
  await expect(receipt).toContainText('Khoản hoàn được ghi nhận')
  await expect(receipt).toContainText('2.500.000')
  await expect(receipt).not.toContainText('1.500.000')
  await expect(receipt).not.toContainText('1.000.000')

  const rate = page.getByRole('button', { name: 'Gửi đánh giá' })
  await rate.click()
  await expect(page.getByText('Chọn số sao để gửi đánh giá.')).toBeVisible()
  await page
    .locator('label', { has: page.getByRole('radio', { name: '4 sao' }) })
    .click()
  await rate.click()
  await expect(page.getByText('Đánh giá của bạn')).toBeVisible()
  await expect(rate).toHaveCount(0)
})

test('Bước 6-7 · báo cáo vấn đề giữ nguyên khoản thanh toán', async ({
  page,
}) => {
  await page.goto('/cases/RC-2026-0397')
  await page.getByRole('button', { name: 'Báo cáo vấn đề' }).click()

  const dialog = page.getByRole('dialog', {
    name: 'Báo cáo vấn đề với kết quả',
  })
  const submit = dialog.getByRole('button', { name: 'Gửi khiếu nại' })
  await submit.click()
  await expect(dialog.getByText('Chọn loại vấn đề.')).toBeVisible()

  await dialog.getByRole('combobox', { name: 'Loại vấn đề' }).click()
  await page.getByRole('option', { name: 'Thiếu nội dung bàn giao' }).click()
  await dialog
    .getByRole('textbox', { name: 'Mô tả chi tiết', exact: false })
    .fill('Kết luận chưa xử lý khoản trích trước chi phí bảo hành.')
  await submit.click()

  await expect(heading(page, 'Khiếu nại đang được xem xét')).toBeVisible()
  await expect(page.getByText('Giữ nguyên · tranh chấp')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Nghiệm thu kết quả' })
  ).toHaveCount(0)
})

test('Workspace · tổng quan → hồ sơ → lọc → thanh toán → logo về trang chủ', async ({
  page,
}) => {
  await page.goto('/dashboard')
  await expect(heading(page, 'Tổng quan')).toBeVisible()
  await expect(heading(page, /Việc cần bạn xử lý 3/)).toBeVisible()

  await page
    .getByRole('region', { name: /Việc cần bạn xử lý/ })
    .locator('a[href="/cases/RC-2026-0418"]')
    .click()
  await expect(page).toHaveURL(/\/cases\/RC-2026-0418$/)

  await page
    .getByRole('link', { name: /^Hồ sơ thẩm định/ })
    .first()
    .click()
  await expect(page).toHaveURL(/\/cases$/)
  await page.getByRole('combobox', { name: /^Lọc theo trạng thái/ }).click()
  await page.getByRole('option', { name: 'Hoàn tất', exact: true }).click()
  await expect(page).toHaveURL(/filter=COMPLETED/)
  await expect(page.getByRole('row')).toHaveCount(2) // Header and the completed case.

  await page.getByRole('link', { name: 'Thanh toán', exact: true }).click()
  await expect(heading(page, 'Thanh toán và hoàn tiền')).toBeVisible()
  await expect(heading(page, 'Phí hồ sơ đã thanh toán')).toBeVisible()
  await expect(page.getByText('Đã quyết toán').first()).toBeVisible()
  // The wallet is gone: no balance, packages or top-up
  await expect(page.getByText(/Nạp điểm|Điểm khả dụng|Gói nạp/)).toHaveCount(0)

  await page.getByRole('link', { name: 'Về trang chủ Shared Hub' }).click()
  await expect(page).toHaveURL(/\/$/)
})

// AI is free (team decision of 2026-11-11): the page only charges for hiring an expert
test('Bảng giá · menu landing mở trang giá: AI miễn phí, trả phí khi thuê chuyên gia', async ({
  page,
}) => {
  await page.goto('/')
  await page
    .getByRole('link', { name: 'Bảng giá', exact: true })
    .first()
    .click()
  await expect(page).toHaveURL(/\/pricing$/)
  await expect(heading(page, /Dùng AI miễn phí/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Hỏi AI' })).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Xem phí thuê chuyên gia' })
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Nạp điểm' })).toHaveCount(0)
})
