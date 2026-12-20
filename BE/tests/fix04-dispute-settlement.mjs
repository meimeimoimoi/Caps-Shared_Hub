import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../FE/package.json', import.meta.url))
const { chromium } = require('playwright')
const origin = new URL(process.env.FIX04_BROWSER_URL)
assert.equal(origin.hostname, 'localhost')
assert.equal(origin.protocol, 'http:')
const settlementCases = JSON.parse(process.env.FIX04_BROWSER_SETTLEMENT_CASES)
const root = '/api/v1/auth/staff-verification'
const actionRequired = 'STAFF_ACTION_VERIFICATION_REQUIRED'
const hash = (text) => createHash('sha256').update(text).digest('hex').toUpperCase()
const fingerprint = (path, method = 'POST', body = '') => hash(`${method}\n${path}\n${hash(body)}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const actors = {}
  for (const role of ['Assignee', 'Reviewer']) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto(new URL('/healthz', origin).href)
    const token = process.env[`FIX04__${role}Token`]
    assert.ok(token, `Auth access token for ${role}`)
    actors[role] = { context, page, role, token }
  }

  async function post(actor, path, { body, proof, status = 200, code, method = 'POST' } = {}) {
    const reply = await actor.page.evaluate(async ({ path, token, body, proof, method }) => {
      const headers = { Authorization: `Bearer ${token}`, 'X-Caps-Client': 'spa' }
      if (proof) headers['X-Caps-Staff-Proof'] = proof
      if (body !== undefined) headers['Content-Type'] = 'application/json'
      const response = await fetch(path, { method, headers, body: JSON.stringify(body) })
      const data = response.headers.get('content-type')?.includes('application/json')
        ? await response.json()
        : response.ok && method === 'GET' ? await response.text() : null
      return { status: response.status, data }
    }, { path, token: actor.token, body, proof, method })
    assert.equal(reply.status, status, `${actor.role} ${path}: ${reply.data?.code ?? 'HTTP response'}`)
    if (code) assert.equal(reply.data?.code, code)
    return reply.data
  }

  async function ceremony(actor, options = {}) {
    const { data: start } = await post(actor, `${root}/begin`, { body: options })
    const credential = await actor.page.evaluate(async ({ enroll, publicOptions }) => {
      const result = enroll
        ? await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(publicOptions) })
        : await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(publicOptions) })
      return result.toJSON()
    }, { enroll: options.enroll, publicOptions: start.options })
    const { data } = await post(actor, `${root}/finish`, { body: { challenge: start.id, credential } })
    return data.proof
  }

  const { Assignee, Reviewer } = actors
  const original = '/api/v1/admin/review-cases/' + settlementCases[0] + '/source-file'
  const staffRoles = ['Assignee', 'Reviewer']
  for (const role of staffRoles) {
    const actor = actors[role]
    const cdp = await actor.context.newCDPSession(actor.page)
    await cdp.send('WebAuthn.enable')
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
        hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
      },
    })
    const bootstrap = process.env[`FIX04_BOOTSTRAP_${role}`]
    assert.ok(bootstrap, `bootstrap for ${role}`)
    await ceremony(actor, { enroll: true, bootstrap })
    await ceremony(actor)
  }
  console.log(`PASS: Auth validates WebAuthn enrollment and assertions for ${staffRoles.length} staff sessions`)

  const gate = '/api/v1/admin/experts/approvals/5ebca5fd-0a2d-417d-91e6-a86109f84300/final-decision'
  for (const decision of ['APPROVE', 'RETURN_FOR_REVIEW']) {
    const body = { decision, note: 'Synthetic final review' }
    await post(Assignee, gate, { body, status: 403, code: actionRequired })
    const proof = await ceremony(Assignee, { fingerprint: fingerprint(gate, 'POST', JSON.stringify(body)) })
    await post(Assignee, gate, { body, proof, status: 404, code: 'QUALIFICATION_NOT_FOUND' })
  }
  console.log('PASS: both Gate 2 decisions require a dedicated proof before reaching the qualification handler')

  if (original) {
    assert.match(original, /^\/api\/v1\/admin\/review-cases\/[\da-f-]+\/source-file$/i)
    const base = original.replace(/\/source-file$/, '/dispute/files')
    const unlock = base + '/unlock'
    const close = base.replace(/\/files$/, '/decision')
    const unlockBody = {}
    const expectedDenied = 'DISPUTE_FILE_ACCESS_DENIED'
    await post(Assignee, original, { method: 'GET', status: 403, code: expectedDenied })
    await post(Assignee, unlock, { body: unlockBody, status: 403, code: actionRequired })
    const unlockProof = await ceremony(Assignee, { fingerprint: fingerprint(unlock, 'POST', '{}') })
    await post(Assignee, unlock, { body: unlockBody, proof: unlockProof, status: 204 })
    const { data: view } = await post(Assignee, base, { method: 'GET' })
    assert.ok(view.files.some(file => file.source))
    const remaining = Date.parse(view.originalsUnlockedUntil) - Date.now()
    assert.ok(remaining > 14 * 60_000 && remaining <= 15 * 60_000)
    for (let count = 0; count < 2; count++) {
      assert.equal(await post(Assignee, original, { method: 'GET' }), '%PDF-1.7\nSynthetic FIX-04 original')
    }
    await post(Reviewer, original, { method: 'GET', status: 403, code: expectedDenied })
    await post(Assignee, close, { body: { refundPct: 0, note: 'Synthetic dispute decision' }, status: 403, code: actionRequired })
    await post(Assignee, base + '/assignment', { body: { release: true }, status: 204 })
    await post(Assignee, base + '/assignment', { body: { release: false }, status: 204 })
    await post(Assignee, original, { method: 'GET', status: 403, code: expectedDenied })
    console.log('PASS: one WebAuthn proof unlocks dispute originals for 15 minutes; closure requires a separate proof and reassigning invalidates access.')

    for (const [index, caseId] of settlementCases.entries()) {
      const file = `/api/v1/admin/review-cases/${caseId}/source-file`
      const path = file.replace(/\/source-file$/, '/dispute/decision')
      const caseUnlock = file.replace(/\/source-file$/, '/dispute/files/unlock')
      const body = { refundPct: index === 0 ? 50 : 0, note: 'Synthetic dispute decision' }
      const proofForFile = await ceremony(Assignee, { fingerprint: fingerprint(caseUnlock, 'POST', '{}') })
      await post(Assignee, path, { body, proof: proofForFile, status: 403, code: actionRequired })
      await post(Assignee, caseUnlock, { body: {}, proof: proofForFile, status: 204 })
      await post(Assignee, file, { method: 'GET' })
      await post(Assignee, path, { body, status: 403, code: actionRequired })
      const proof = await ceremony(Assignee, { fingerprint: fingerprint(path, 'POST', JSON.stringify(body)) })
      await post(Assignee, path, { body: { ...body, note: 'Changed decision' }, proof, status: 403, code: actionRequired })
      const { data: result } = await post(Assignee, path, { body, proof })
      assert.equal(result.status, 'RESOLVED')
      assert.equal(result.refundPct, body.refundPct)
      await post(Assignee, file, { method: 'GET', status: 403, code: expectedDenied })
      await post(Assignee, path, { body, proof, status: 403, code: actionRequired })
      console.log(`PASS: refund ${body.refundPct}% settled with a dedicated, body-bound and single-use passkey proof`)
    }

  }
} finally {
  await browser.close()
}
