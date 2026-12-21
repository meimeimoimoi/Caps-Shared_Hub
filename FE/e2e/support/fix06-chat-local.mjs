import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'
import { createServer as listener } from 'node:net'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const env = process.env
const gateway = process.argv[2]
const fixture = env.Fix06__FixtureId?.replaceAll('-', '')
if (!/^[0-9a-f]{32}$/i.test(fixture ?? '') || !/^\d{1,5}$/.test(gateway ?? '') ||
    !env.FIX06_PROBE || env.Fix06__ChatFixtureClock !== 'True')
  throw new Error('Use the isolated FIX-06 browser runner.')
const advance = (minutes) => writeFileSync(join(tmpdir(), 'fix06-' + fixture + '.minutes'), String(minutes))
const events = () => !existsSync(env.FIX06_PROBE) ? [] :
  readFileSync(env.FIX06_PROBE, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
const socket = listener()
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve))
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const origin = 'http://127.0.0.1:' + port
Object.assign(env, { VITE_D03_ERASURE: 'true', VITE_API_URL: origin,
  VITE_EXPERT_DATA_SOURCE: 'api', VITE_AI_ASSISTANT_DATA_SOURCE: 'api', VITE_GOOGLE_CLIENT_ID: '' })
const prefix = '/api/v1/chat/'
const vite = await createServer({ server: { host: '127.0.0.1', port, strictPort: true, hmr: false,
  proxy: { [prefix]: { target: 'http://127.0.0.1:' + gateway, changeOrigin: true } } } })
let browser
const owner = env.D03__OwnerToken
const outsider = env.D03__OutsiderToken
const first = 'Chi phí dịch vụ trên hóa đơn được trừ khi tính thuế TNDN năm 2025?'
const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const file = (body) => ({ name: 'same.docx', mimeType: mime, buffer: Buffer.from(body, 'base64') })
try {
  await vite.listen()
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ locale: 'vi-VN', reducedMotion: 'reduce', serviceWorkers: 'block' })
  page.setDefaultTimeout(20000)
  page.on('pageerror', error => console.log('UI error', error.message.slice(0, 140)))
  page.on('response', r => {
    if (r.url().startsWith(origin + prefix) && !r.ok())
      console.log('HTTP', r.status(), r.request().method(), new URL(r.url()).pathname)
  })
  const user = { userId: env.D03_FIXTURE_OWNER, email: 'fixture@example.invalid', displayName: 'Fixture',
    phone: null, status: 'ACTIVE', emailVerified: true, roles: ['USER'],
    permissions: ['ProfileRead', 'ProfileWrite', 'BusinessRead', 'BusinessWrite'] }
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const path = url.pathname
    if (path.startsWith(prefix) || !path.startsWith('/api/')) return route.continue()
    const data = path.endsWith('/auth/refresh-token') ? { user, accessToken: owner, expiresIn: 900 }
      : path.endsWith('/users/me') ? user : null
    return route.fulfill({ json: { success: true, data } })
  })
  await page.goto(origin + '/ai-assistant')
  const composer = page.getByPlaceholder(/Chi phí khấu hao ô tô/)
  const reuse = page.getByRole('group', { name: 'Dùng lại tệp trong phiên này' })
  async function submit(text, doc) {
    await composer.fill(text)
    if (doc) await page.locator('input[type="file"]').setInputFiles(file(doc))
    const result = page.waitForResponse(r => r.url().startsWith(origin + prefix + 'context/') &&
      r.request().method() === 'POST', { timeout: 45000 })
    await page.getByRole('button', { name: 'Gửi câu hỏi', exact: true }).click()
    const response = await result
    if (!response.ok()) throw new Error('Chat UI returned ' + response.status() + ' ' + (await response.json()).code)
    await expect(page.getByText(/Kiểm tra chi phí dịch vụ/).last()).toBeVisible()
    return response
  }
  const initial = await submit(first, env.FIX06_DOC_A)
  const id = new URL(initial.url()).pathname.split('/').pop()
  const initialFile = initial.request().postDataJSON().attachments[0]
  const checkbox = reuse.getByRole('checkbox', { name: 'same.docx' })
  await checkbox.check()
  const follow = await submit('Khoản đó thì sao?')
  const selected = follow.request().postDataJSON().fileIds
  expect(selected).toHaveLength(1)
  expect(follow.request().postDataJSON().attachments ?? []).toHaveLength(0)
  expect(initialFile.contentBase64 === env.FIX06_DOC_A).toBe(true)
  const passed = new Set()
  const pass = (n) => { passed.add(n); console.log('PASS Chatbox', n) }
  const inspect = start => {
    const trace = events().slice(start)
    const stage = name => trace.filter(e => e[0] === name).map(e => e[1]).join('\n')
    const answer = stage('answer')
    if (!answer) throw new Error('No answer prompt, stages ' + trace.map(e => e[0]))
    return { answer, rewrite: stage('rewrite'), search: stage('search') }
  }
  async function api(path, method = 'GET', body, status = 200, token = owner) {
    const result = await page.evaluate(async ({ path, method, body, token }) => {
      const r = await fetch(path, { method, headers: { Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const parsed = await r.json().catch(() => null)
      return { status: r.status, data: parsed?.data, code: parsed?.code }
    }, { path: prefix + path, method, body, token })
    if (result.status !== status) throw new Error(method + ' ' + path + ' returned ' +
      result.status + ' ' + result.code + ' expected ' + status)
    return result.data
  }
  const create = async title => (await api('conversations', 'POST', { title })).id
  const history = cid => 'conversations/' + cid + '/messages'
  const ctx = (cid, temp = false) => 'context/' + cid + '?temporary=' + temp
  const send = async (cid, content) => {
    const start = events().length
    await composer.fill(content)
    const stream = page.waitForResponse(origin + prefix + history(cid) + '/stream')
    await page.getByRole('button', { name: 'Gửi câu hỏi', exact: true }).click()
    const result = await stream
    expect(result.status()).toBe(200)
    expect(result.headers()['content-type']).toContain('text/event-stream')
    expect(await result.finished()).toBeNull()
    await expect(composer).toBeEnabled()
    await expect(page.getByText(/Kiểm tra chi phí dịch vụ/).last()).toBeVisible()
    return inspect(start)
  }
  const a = '120000000 đồng', b = '370000000 đồng'
  const turn = inspect(events().findIndex(e => e[0] === 'answer') + 1)
  expect(turn.rewrite).toContain('Chi phí dịch vụ')
  expect(turn.rewrite).toContain('Khoản đó thì sao?')
  expect(turn.search).toContain('dịch vụ')
  pass(1)
  expect(turn.answer).toContain(a)
  pass(5)
  const title = (await api('conversations')).find(c => c.id === id).title
  await page.reload()
  await page.getByText(title, { exact: true }).first().click()
  await expect(page.getByText('Khoản đó thì sao?', { exact: true })).toBeVisible()
  await expect(checkbox).not.toBeChecked()
  await checkbox.check()
  const start = events().length
  const year = await submit('Còn năm 2026?')
  expect(year.request().postDataJSON().fileIds).toEqual(selected)
  const next = inspect(start)
  expect(next.answer).toContain(a)
  pass(7)
  expect(next.search).toContain('2026')
  expect(next.search).toContain('dịch vụ')
  pass(2)
  await expect(checkbox).not.toBeChecked()
  const extraStart = events().length
  await submit('Còn hóa đơn này thì sao?', env.FIX06_DOC_B)
  const extra = inspect(extraStart)
  expect(extra.rewrite).toContain('Chi phí dịch vụ')
  expect(extra.answer).toContain(b)
  expect(extra.answer).not.toContain(a)
  pass(14)
  const files = await api(ctx(id))
  expect(files.map(f => f.fileName)).toEqual(['same.docx', 'same.docx'])
  const ids = files.map(f => f.id)
  expect(new Set(ids).size).toBe(2)
  await expect(checkbox).toHaveCount(2)
  for (const ref of ids) await reuse.getByText('#' + ref.slice(0, 6)).click()
  const compareStart = events().length
  const compare = await submit('So sánh chi phí dịch vụ trên hai hóa đơn năm 2026?')
  expect(compare.request().postDataJSON().fileIds).toEqual(ids)
  const both = inspect(compareStart)
  expect(both.answer).toMatch(/\[Tệp 1, dòng \d+\][\s\S]*120000000 đồng[\s\S]*\[Tệp 2, dòng \d+\][\s\S]*370000000 đồng/)
  pass(6)
  const other = await create('Hội thoại thứ hai')
  const blocked = { content: first, fileIds: selected }
  await api(ctx(other), 'POST', blocked, 404)
  await api(ctx(id), 'POST', blocked, 404, outsider)
  expect(await api(ctx(id), 'GET', undefined, 200, outsider)).toEqual([])
  await api(history(id), 'GET', undefined, 403, outsider)
  pass(10)
  advance(61)
  expect(await api(ctx(id))).toEqual([])
  await api(ctx(id), 'POST', blocked, 404)
  expect((await api(history(id))).some(m => m.content === first)).toBe(true)
  await page.reload()
  await page.getByText(title, { exact: true }).first().click()
  await expect(page.getByText('Khoản đó thì sao?', { exact: true })).toBeVisible()
  await expect(reuse).toHaveCount(0)
  const after = await send(id, 'Khoản đó thì sao?')
  expect(after.rewrite).toContain('hóa đơn')
  expect(after.answer).not.toContain(b)
  pass(8)
  const fact = 'Doanh thu năm 2025 là 125 triệu đồng. Chi phí dịch vụ được trừ khi tính thuế TNDN năm 2025.'
  await page.getByText('Hội thoại thứ hai', { exact: true }).first().click()
  await expect(page.getByText('Khoản đó thì sao?', { exact: true })).toHaveCount(0)
  await send(other, fact)
  await send(other, 'Giả sử doanh thu năm 2025 là 999 triệu đồng thì sao?')
  const back = await send(other, 'Quay lại doanh thu thực tế thì sao?')
  expect(back.rewrite).toContain('125 triệu đồng')
  expect(back.rewrite).toContain('Giả sử')
  expect(back.answer).toContain('125 triệu đồng')
  pass(3)
  for (let i = 4; i < 20; i++) await send(other, 'Chi phí thuê văn phòng được trừ khi tính thuế TNDN năm 2025 lần ' + i + '?')
  const last = await send(other, 'Còn doanh thu thực tế ban đầu thì sao?')
  expect(last.rewrite).toContain('125 triệu đồng')
  expect(last.rewrite).not.toContain('999 triệu')
  expect(last.answer).toContain('125 triệu đồng')
  expect(await api(history(other))).toHaveLength(40)
  pass(4)
  const reset = await send(other, 'Công ty khác có khoản chi tiền lương được trừ khi tính thuế TNDN năm 2026?')
  expect(reset.answer).toContain('Công ty khác')
  expect(reset.rewrite).toBe('')
  expect(reset.answer).not.toContain('125 triệu')
  pass(9)
  const money = await send(other, 'Chi phí dịch vụ là 120000000 đồng và 120.000.000 đồng khi tính thuế TNDN năm 2025. CCCD: 012345678901, fixture@example.test')
  expect(money.answer).toContain(a)
  expect(money.answer).toContain('120.000.000 đồng')
  pass(11)
  const opened = page.waitForResponse(origin + prefix + 'temporary')
  await page.getByRole('button', { name: 'Mở chat tạm' }).click()
  const temp = (await (await opened).json()).data
  await expect(page.getByText(/Chat tạm ·/)).toBeVisible()
  await submit(first, env.FIX06_DOC_A)
  await expect(checkbox).toBeVisible()
  const refs = await api(ctx(temp.id, true))
  expect(refs).toHaveLength(1)
  expect((await api('conversations')).some(c => c.id === temp.id)).toBe(false)
  advance(61 + temp.idleMinutes + 1)
  await api(ctx(temp.id, true), 'GET', undefined, 404)
  await api(ctx(temp.id, true), 'POST', { content: first, fileIds: [refs[0].id] }, 404)
  await api(history(temp.id), 'GET', undefined, 404)
  await expect(page.getByRole('button', { name: 'Mở chat tạm' })).toBeVisible({ timeout: 40000 })
  await expect(page.getByText(/Chat tạm ·/)).toHaveCount(0)
  await expect(page.getByText(/Kiểm tra chi phí dịch vụ/)).toHaveCount(0)
  await expect(checkbox).toHaveCount(0)
  await page.reload()
  pass(13)
  await page.getByText(title, { exact: true }).first().click()
  await expect(page.getByText('Khoản đó thì sao?', { exact: true }).first()).toBeVisible()
  await submit(first, env.FIX06_DOC_A)
  await expect(checkbox).toBeVisible()
  const [remaining] = await api(ctx(id))
  expect(remaining.id).toBeTruthy()
  const deletion = page.waitForResponse(r => r.request().method() === 'DELETE' &&
    r.url() === origin + prefix + 'conversations/' + id)
  await page.getByRole('button', { name: 'Xóa cuộc tra cứu “' + title + '”' }).first().click()
  await page.getByRole('button', { name: 'Xóa', exact: true }).click()
  expect((await deletion).status()).toBe(204)
  await expect(checkbox).toHaveCount(0)
  await expect(page.getByText('Khoản đó thì sao?', { exact: true })).toHaveCount(0)
  expect(await api(ctx(id))).toEqual([])
  await api(history(id), 'GET', undefined, 404)
  await api(ctx(id), 'POST', { content: first, fileIds: [remaining.id] }, 404)
  expect((await api(history(other))).length).toBeGreaterThan(40)
  pass(12)
  expect(passed.size).toBe(14)
  console.log('PASS 14/14 FIX-06 chat pipeline')
 } finally {
  await browser?.close()
  await vite.close()
}
