import { expect, test } from '@playwright/test'
import { gateway } from './support/gateway'

test('the attached file stays in the composer until the clarification is answered', async ({
  page,
}) => {
  await gateway(page)
  const conversation = {
    id: 'fixture-chat',
    title: 'Hóa đơn dịch vụ',
    createdAt: '2026-12-17T09:00:00Z',
    updatedAt: '2026-12-17T09:00:00Z',
  }
  const message = (
    id: string,
    sender: 'USER' | 'AI',
    content: string,
    answerStatus: string | null = null
  ) => ({
    id,
    sender,
    content,
    answerStatus,
    conversationId: conversation.id,
    createdAt: conversation.createdAt,
    periodStart: null,
    periodEnd: null,
    scopeResult: null,
    citations: [],
  })
  const firstTurn = {
    userMessageDto: message('question', 'USER', 'Hóa đơn dịch vụ này.'),
    aiMessageDto: message(
      'clarification',
      'AI',
      'Bạn muốn kiểm tra khoản nào?',
      'NEED_CLARIFICATION'
    ),
  }
  const finalTurn = {
    userMessageDto: message(
      'detail',
      'USER',
      'Khoản chi dịch vụ trong hóa đơn.'
    ),
    aiMessageDto: message(
      'result',
      'AI',
      'Đã xem phần chi phí dịch vụ.',
      'ANSWERED'
    ),
  }
  const sample = Buffer.from('%PDF-1.4\n% synthetic fixture for browser upload')
  const expectedAttachment = {
    fileName: 'hoa-don-gia.pdf',
    contentType: 'application/pdf',
    contentBase64: sample.toString('base64'),
  }
  const uploaded: unknown[] = []
  let available = false
  let messages: ReturnType<typeof message>[] = []

  await page.route('**/api/v1/chat/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('/retention-notices'))
      return route.fulfill({ json: { data: [] } })
    if (path.endsWith('/context/' + conversation.id)) {
      const req = route.request()
      if (req.method() === 'POST') {
        const body = req.postDataJSON()
        expect(body.clarifyTargetId).toBe(
          uploaded.length === 0 ? null : firstTurn.aiMessageDto.id
        )
        uploaded.push(body.attachments)
        const data = uploaded.length === 1 ? firstTurn : finalTurn
        messages = [...messages, data.userMessageDto, data.aiMessageDto]
        available = uploaded.length === 2
        return route.fulfill({ json: { success: true, data } })
      }
      if (req.method() === 'DELETE') {
        available = false
        return route.fulfill({ status: 204 })
      }
      return route.fulfill({
        json: {
          data: available
            ? [
                {
                  id: 'file-1',
                  fileName: expectedAttachment.fileName,
                  sizeBytes: sample.length,
                  expiresAt: new Date(Date.now() + 3600000).toISOString(),
                },
              ]
            : [],
        },
      })
    }
    if (path.endsWith('/conversations')) {
      return route.fulfill({
        json: {
          success: true,
          data:
            route.request().method() === 'POST' ? conversation : [conversation],
        },
      })
    }
    if (path.endsWith('/messages/stream')) {
      uploaded.push(route.request().postDataJSON().attachments)
      messages = [firstTurn.userMessageDto, firstTurn.aiMessageDto]
      return route.fulfill({
        contentType: 'text/event-stream',
        body:
          'event: result\ndata: ' +
          JSON.stringify({ success: true, data: firstTurn }) +
          '\n\n',
      })
    }
    if (path.endsWith('/clarification/clarify')) {
      uploaded.push(route.request().postDataJSON().attachments)
      messages = [...messages, finalTurn.userMessageDto, finalTurn.aiMessageDto]
      return route.fulfill({ json: { success: true, data: finalTurn } })
    }
    if (path.endsWith('/messages')) {
      return route.fulfill({ json: { success: true, data: messages } })
    }
    return route.fallback()
  })

  await page.goto('/ai-assistant')
  const composer = page.getByPlaceholder(/Chi phí khấu hao ô tô/)
  await composer.fill(firstTurn.userMessageDto.content)
  await page.locator('input[type="file"]').setInputFiles({
    name: expectedAttachment.fileName,
    mimeType: expectedAttachment.contentType,
    buffer: sample,
  })
  await expect(page.getByText(expectedAttachment.fileName)).toBeVisible()
  await page.getByRole('button', { name: 'Gửi câu hỏi', exact: true }).click()
  await expect(page.getByText(firstTurn.aiMessageDto.content)).toBeVisible()
  await expect(page.getByText(expectedAttachment.fileName)).toBeVisible()

  await composer.fill(finalTurn.userMessageDto.content)
  await page.getByRole('button', { name: 'Gửi câu hỏi', exact: true }).click()
  await expect(page.getByText(finalTurn.aiMessageDto.content)).toBeVisible()
  const reuse = page.getByRole('group', {
    name: 'Dùng lại tệp trong phiên này',
  })
  await expect(
    reuse.getByRole('checkbox', { name: expectedAttachment.fileName })
  ).not.toBeChecked()
  await expect(page.getByText(expectedAttachment.fileName)).toHaveCount(1)
  if (process.env.VITE_D03_ERASURE === 'true') {
    await page.reload()
    await page.getByText(conversation.title, { exact: true }).first().click()
    await expect(page.getByText(finalTurn.aiMessageDto.content)).toBeVisible()
    await expect(
      reuse.getByRole('checkbox', { name: expectedAttachment.fileName })
    ).not.toBeChecked()
    expect(uploaded).toHaveLength(2)
  }
  await reuse.getByRole('button', { name: 'Gỡ' }).click()
  await expect(page.getByText(expectedAttachment.fileName)).toHaveCount(0)
  expect(uploaded).toEqual([[expectedAttachment], [expectedAttachment]])
})
