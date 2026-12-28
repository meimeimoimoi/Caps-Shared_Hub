import { test, expect } from '@playwright/test'

const expert = (id: string, displayName: string, over: object) => ({
  expertId: id,
  displayName,
  title: 'Đại lý thuế',
  company: null,
  location: null,
  yearsExperience: 9,
  fields: ['CIT', 'AUDIT'],
  bio: null,
  highlights: null,
  ratingAvg: 4.8,
  ratingCount: 12,
  services: [
    {
      serviceCode: 'cit-review',
      serviceName: 'CIT draft verification',
      price: 500_000,
      types: [
        { documentType: 'A', fee: 500_000, accepting: true },
        { documentType: 'B', fee: 550_000, accepting: true },
      ],
      approvedAt: '2026-03-19T00:00:00Z',
    },
  ],
  freeSlots: 3,
  isNew: false,
  ...over,
})

test('a card marks a new expert, keeps the real rating state and hides the request button when full', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route(/\/api\/v1\//, (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } })
  )
  await page.route('**/api/v1/marketplace/experts', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          expert('1', 'Người Mới', {
            isNew: true,
            ratingAvg: 0,
            ratingCount: 0,
          }),
          expert('2', 'Người Cũ', {}),
          expert('3', 'Người Kín Lịch', { freeSlots: 0 }),
        ],
      },
    })
  )
  await page.goto('/marketplace')
  const card = (name: string) =>
    page.locator('.mk-row').filter({ hasText: name })
  const request = (name: string) =>
    card(name).getByRole('link', { name: `Gửi yêu cầu cho ${name}` })

  await expect(
    card('Người Mới').getByText('Mới tham gia', { exact: true })
  ).toBeVisible()
  await expect(card('Người Mới').getByText('Chưa có đánh giá')).toBeVisible()
  await expect(request('Người Mới')).toBeVisible()
  await expect(card('Người Cũ').getByText('Mới tham gia')).toHaveCount(0)
  await expect(card('Người Cũ').getByText('12 đánh giá')).toBeVisible()
  await expect(
    card('Người Kín Lịch').getByRole('link', { name: 'Xem hồ sơ' })
  ).toBeVisible()
  await expect(request('Người Kín Lịch')).toHaveCount(0)
  //SHOT
})
