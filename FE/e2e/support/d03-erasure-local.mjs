import { execFileSync } from 'node:child_process'
import { get } from 'node:http'
import { fileURLToPath } from 'node:url'
import { setTimeout } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'

const [uiPort, gatewayPort, storagePort, container, documentId, phase = 'outage'] = process.argv.slice(2)
const email = process.env.D03_UI_EMAIL
const password = process.env.D03_UI_PASSWORD
if (
  ![uiPort, gatewayPort, storagePort].every((port) => /^\d{1,5}$/.test(port ?? '') && Number(port) > 0 && Number(port) <= 65535) ||
  !/^d03-[a-f0-9]{12}-seaweed$/.test(container ?? '') ||
  email !== `owner-${container.slice(0, -'-seaweed'.length)}@caps.test` ||
  !password?.startsWith('D03-Synthetic!') ||
  !/^[a-f0-9-]{36}$/i.test(documentId ?? '') ||
  !['outage', 'held', 'released'].includes(phase)
) throw new Error('Use the isolated D03 fixture runner.')

process.env.VITE_D03_ERASURE = 'true'
process.env.VITE_EXPERT_DATA_SOURCE = 'api'
const origin = `http://127.0.0.1:${uiPort}`
process.env.VITE_API_URL = origin
const vite = await createServer({
  root: fileURLToPath(new URL('../../', import.meta.url)),
  server: {
    host: '127.0.0.1',
    port: Number(uiPort),
    strictPort: true,
    proxy: {
      '/api/v1/': {
        target: `http://127.0.0.1:${gatewayPort}`,
      },
    },
  },
})
let browser
let stopped = false
const docker = (...args) => execFileSync('docker', [...args, container], { stdio: 'ignore' })

async function waitForStorage() {
  const deadline = Date.now() + 45_000
  while (Date.now() < deadline) {
    const ready = await new Promise((resolve) => {
      const request = get(`http://127.0.0.1:${storagePort}/`, { timeout: 2_000 }, (response) => {
        response.resume()
        resolve(response.statusCode < 500)
      })
      request.on('timeout', () => request.destroy())
      request.on('error', () => resolve(false))
    })
    if (ready) return
    await setTimeout(400)
  }
  execFileSync('docker', ['logs', '--tail', '12', container], { stdio: 'inherit' })
  throw new Error('Fixture SeaweedFS did not restart.')
}

try {
  await vite.listen()
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ locale: 'vi-VN' })
  page.setDefaultTimeout(20_000)
  // Sign-in checks the independent Expert service before routing a customer.
  await page.route('**/api/v1/experts/me/context', (route) => route.fulfill({
    json: {
      success: true,
      data: {
        expertId: null,
        applicationStatus: null,
        portalAccess: { allowed: false, capabilities: [] },
      },
    },
  }))
  await page.goto(`${origin}/cases/new`)
  await page.getByRole('button', { name: 'Tiếp tục bằng email', exact: true }).click()
  await page.locator('input[name="email"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  const login = page.waitForResponse((response) => response.url().endsWith('/auth/login') && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click()
  expect((await login).status()).toBe(200)
  await expect(page).toHaveURL(`${origin}/cases/new`)

  const open = page.getByRole('button', { name: 'Yêu cầu xóa tài liệu', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Yêu cầu xóa tài liệu' })
  const chooseDocument = async () => {
    await open.click()
    await dialog.getByLabel('Tài liệu', { exact: true }).selectOption(documentId)
  }
  const submit = dialog.getByRole('button', { name: 'Gửi yêu cầu xóa' })
  const retry = dialog.getByRole('button', { name: 'Thử xóa lại' })
  const processRequest = dialog.getByRole('button', { name: 'Xử lý yêu cầu' })
  const completed = dialog.getByText('Đã xác nhận xóa các bản tệp thuộc yêu cầu.', { exact: true })
  const awaitingExternal = dialog.getByText('Đã xử lý các bản trong Workflow. Yêu cầu còn chờ đối soát bản sao ở nơi khác.', { exact: true })
  const erasure = (suffix = '') => page.waitForResponse((response) =>
    response.url().endsWith(`/documents/${documentId}/erasure${suffix}`) && response.request().method() === 'POST',
  )

  await chooseDocument()
  if (phase === 'held' || phase === 'released') {
    const expectedStatus = phase === 'held' ? 'Đang giữ (1)' : 'Chờ xử lý (1)'
    await expect(dialog.getByText(expectedStatus, { exact: true })).toBeVisible()
    await expect(dialog.getByText('Đã xác nhận xóa (1)', { exact: true })).toBeVisible()
    await expect(completed).toHaveCount(0)
    await expect(retry).toHaveCount(0)
    console.log(`PASS: client reads one ${phase === 'held' ? 'held' : 'pending'} copy and one confirmed copy before processing`)

    const response = erasure('/retry')
    await processRequest.click()
    const result = await response
    expect(result.status()).toBe(200)
    const state = await result.json()
    if (phase === 'held') {
      expect(state.isComplete).toBe(false)
      expect(state.copies.map((copy) => copy.status).sort()).toEqual(['Confirmed', 'Held'])
      await expect(dialog.getByText('Đang giữ (1)', { exact: true })).toBeVisible()
      await expect(dialog.getByText('Có bản tệp đang được giữ theo hồ sơ.', { exact: false })).toBeVisible()
      await expect(completed).toHaveCount(0)
      console.log('PASS: processing through the client while the hold is active does not mark erasure complete')
    } else {
      expect(state.workflowComplete).toBe(true)
      expect(state.isComplete).toBe(false)
      await expect(awaitingExternal).toBeVisible()
      await expect(dialog.getByText('Đã xác nhận xóa (2)', { exact: true })).toBeVisible()
      await expect(dialog.getByText('Đang giữ (1)', { exact: true })).toHaveCount(0)
      await expect(processRequest).toHaveCount(0)
      console.log('PASS: the client processes the request again after release and confirms both copies')
      await page.reload()
      await chooseDocument()
      await expect(awaitingExternal).toBeVisible()
      console.log('PASS: Workflow completion and pending external review are still visible after reload')
    }
  } else {
    const recorded = erasure()
    await submit.click()
    expect((await recorded).status()).toBe(202)
    await expect(dialog.getByText('Chờ xử lý (2)', { exact: true })).toBeVisible()
    await expect(dialog.getByText('Đã xác nhận xóa các bản tệp thuộc yêu cầu.')).toHaveCount(0)
    console.log('PASS: Chrome submits an owner erasure request through Gateway and shows it as pending')

    docker('stop', '-t', '2')
    stopped = true
    const failedPass = erasure('/retry')
    await processRequest.click()
    expect((await failedPass).status()).toBe(200)
    await expect(retry).toBeVisible({ timeout: 20_000 })
    await expect(dialog.getByText('Cần thử lại (2)', { exact: true })).toBeVisible()
    await expect(dialog.getByText('Đã xác nhận xóa các bản tệp thuộc yêu cầu.')).toHaveCount(0)
    console.log('PASS: a real SeaweedFS outage shows needs-retry without claiming completion')

    await page.reload()
    await chooseDocument()
    await expect(retry).toBeVisible()
    await expect(dialog.getByText('Cần thử lại (2)', { exact: true })).toBeVisible()
    console.log('PASS: after reload Chrome shows the persisted retry state from PostgreSQL')

    docker('start')
    stopped = false
    await waitForStorage()
    const successfulPass = erasure('/retry')
    await retry.click()
    expect((await successfulPass).status()).toBe(200)
    await expect(awaitingExternal).toBeVisible()
    await expect(dialog.getByText('Đã xác nhận xóa (2)', { exact: true })).toBeVisible()
    await expect(retry).toHaveCount(0)
    console.log('PASS: the manual UI retry confirms both copies and removes the retry action')
  }
} finally {
  try {
    if (stopped) docker('start')
  } finally {
    await browser?.close()
    await vite.close()
  }
}
