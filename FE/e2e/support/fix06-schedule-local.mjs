import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { fileURLToPath } from 'node:url'

// Serve the built SPA on loopback only, without real accounts or remote APIs.
const server = await preview({
  configFile: false,
  root: fileURLToPath(new URL('../../', import.meta.url)),
  preview: { host: '127.0.0.1', port: 0, open: false },
})
const origin = 'http://127.0.0.1:' + server.httpServer.address().port
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  for (const [language, checks] of Object.entries({
    vi: {
      terms: ['7 ngày', 'chủ động đồng ý', 'không thay thế xác nhận'],
      privacy: ['ngày muộn hơn', '90 ngày', 'xóa sớm', '60 phút', '7 ngày', '20 ngày'],
      'expert-agreement': ['20 ngày', 'giữ tỷ lệ phí đã chốt', 'không thay thế xác nhận'],
    },
    en: {
      terms: ['7 days', 'actively accept', 'does not replace'],
      privacy: ['later of two dates', '90 days', 'earlier deletion', '60 minutes', '7 days', '20 days'],
      'expert-agreement': ['20 days', 'keep the rate fixed', 'does not replace'],
    },
  })) {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    await page.route('**/*', route =>
      route.request().url().startsWith(origin + '/') ? route.continue() : route.abort()
    )
    await page.addInitScript(lang => localStorage.setItem('shared-hub-language', lang), language)
    for (const [path, phrases] of Object.entries(checks)) {
      await page.goto(origin + '/' + path)
      await expect(page.locator('html')).toHaveAttribute('lang', language)
      for (const phrase of phrases) await expect(page.locator('main')).toContainText(phrase)
      console.log('PASS', language, path)
    }
    await page.close()
  }
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
