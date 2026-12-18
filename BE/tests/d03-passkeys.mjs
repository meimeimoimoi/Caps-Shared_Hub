import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const require = createRequire(new URL('../../FE/package.json', import.meta.url))
const { chromium } = require('playwright')
const origin = new URL(process.env.D03_BROWSER_URL)
assert.equal(origin.hostname, 'localhost')
assert.equal(origin.protocol, 'http:')
const hold = process.env.D03_BROWSER_HOLD
const request = process.env.D03_BROWSER_REQUEST
assert.match(hold, /^\/api\/v1\/admin\/review-cases\/[\da-f-]+\/erasure-holds\/[\da-f-]+$/i)
assert.match(request, /^\/api\/v1\/documents\/[\da-f-]+\/erasure$/i)
const root = '/api/v1/auth/staff-verification'
const verificationRequired = 'STAFF_VERIFICATION_REQUIRED'
const actionRequired = 'STAFF_ACTION_VERIFICATION_REQUIRED'
const hash = (text) => createHash('sha256').update(text).digest('hex').toUpperCase()
const fingerprint = (path, method = 'POST', body = '') => hash(`${method}\n${path}\n${hash(body)}`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const actors = {}
  for (const role of ['Owner', 'Assignee', 'Reviewer', 'Unassigned']) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto(new URL('/healthz', origin).href)
    const token = process.env[`D03__${role}Token`]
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

  const { Owner, Assignee, Reviewer, Unassigned } = actors
  const approve = `${hold}/approve`
  const review = `${hold}/review`
  const release = `${hold}/release`
  const original = process.env.D03_BROWSER_ORIGINAL
  await post(Reviewer, approve, { status: 403, code: verificationRequired })
  await post(Reviewer, release, { status: 403, code: verificationRequired })

  const staffRoles = original ? ['Assignee', 'Reviewer'] : ['Assignee', 'Reviewer', 'Unassigned']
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
    const bootstrap = process.env[`D03_BOOTSTRAP_${role}`]
    assert.ok(bootstrap, `bootstrap for ${role}`)
    await ceremony(actor, { enroll: true, bootstrap })
    await ceremony(actor)
  }
  console.log(`PASS: Auth validates WebAuthn enrollment and assertions for ${staffRoles.length} staff sessions`)

  if (original) {
    assert.match(original, /^\/api\/v1\/admin\/review-cases\/[\da-f-]+\/source-file$/i)
    const decision = process.env.D03_BROWSER_GRANT_DECISION
    assert.match(decision, /^\/api\/v1\/admin\/review-cases\/[\da-f-]+\/dispute\/files\/[\da-f-]+\/decision$/i)
    const originalFingerprint = fingerprint(original, 'GET')
    const firstProof = await ceremony(Assignee, { fingerprint: originalFingerprint })
    const bytes = await post(Assignee, original, { method: 'GET', proof: firstProof })
    assert.equal(bytes, 'Synthetic D03 fixture')
    const revoke = { requestId: process.env.D03_BROWSER_GRANT_ID, revoke: true }
    const revokeProof = await ceremony(Reviewer, { fingerprint: fingerprint(decision, 'POST', JSON.stringify(revoke)) })
    await post(Reviewer, decision, { body: revoke, proof: revokeProof, status: 204 })
    const deniedProof = await ceremony(Assignee, { fingerprint: originalFingerprint })
    await post(Assignee, original, { method: 'GET', proof: deniedProof, status: 403, code: 'DISPUTE_FILE_ACCESS_DENIED' })
    const beforeOpen = await ceremony(Assignee, { fingerprint: originalFingerprint })
    const afterOpen = await ceremony(Assignee, { fingerprint: originalFingerprint })
    await writeFile(process.env.D03_BROWSER_RESTORE_PROOFS, JSON.stringify({ beforeOpen, afterOpen }), { flag: 'wx' })
    console.log('PASS: original bytes were served before revocation and denied afterwards despite a valid action proof')

    // Keep the restore run within Auth's per-IP limit. The standalone passkey case covers the other negatives.
    await post(Assignee, hold, { body: { emergency: true }, status: 204 })
    const approveProof = await ceremony(Reviewer, { fingerprint: fingerprint(approve) })
    await post(Reviewer, approve, { proof: approveProof, status: 204 })
    const state = await post(Owner, `${request}/retry`)
    assert.deepEqual(state.copies.map((copy) => copy.status).sort(), ['Confirmed', 'Held'])
    const releaseProof = await ceremony(Reviewer, { fingerprint: fingerprint(release) })
    await post(Reviewer, release, { proof: releaseProof, status: 204 })
    console.log('PASS: independent passkey approval and release completed before restore')
  } else {
    await post(Owner, hold, { body: { emergency: true }, status: 403 })
    await post(Unassigned, hold, { body: { emergency: true }, status: 403 })
    await post(Assignee, hold, { body: { emergency: true }, status: 204 })
    if (process.env.D03_BROWSER_OTHER_HOLD) {
      await post(Assignee, process.env.D03_BROWSER_OTHER_HOLD, { body: { emergency: true }, status: 204 })
      const workPath = '/api/v1/admin/review-cases/erasure-holds/work'
      const items = await post(Reviewer, workPath, { method: 'GET' })
      const [, caseId, holdId] = hold.match(/review-cases\/([^/]+)\/erasure-holds\/([^/]+)$/)
      assert.deepEqual(items.map(({ caseId, holdId }) => [caseId, holdId]), [[caseId, holdId]])
      assert.deepEqual(await post(Assignee, workPath, { method: 'GET' }), [])
      await post(Unassigned, workPath, { method: 'GET', status: 403 })
      console.log('PASS: D03 work list includes only assigned holds and excludes the proposer')
    }
    await post(Reviewer, approve, { status: 403, code: actionRequired })
    const proposerProof = await ceremony(Assignee, { fingerprint: fingerprint(approve) })
    await post(Assignee, approve, { proof: proposerProof, status: 403 })
    const releaseProof = await ceremony(Reviewer, { fingerprint: fingerprint(release) })
    await post(Reviewer, approve, { proof: releaseProof, status: 403, code: actionRequired })
    const approvalProof = await ceremony(Reviewer, { fingerprint: fingerprint(approve) })
    assert.ok(approvalProof)
    await post(Reviewer, approve, { body: {}, proof: approvalProof, status: 403, code: actionRequired })
    await post(Reviewer, approve, { proof: approvalProof, status: 204 })
    await post(Reviewer, approve, { proof: approvalProof, status: 403, code: actionRequired })
    console.log('PASS: approval requires an independent reviewer and a matching one-time proof')

    const wrongCase = process.env.D03_BROWSER_OTHER_HOLD
      ?? hold.replace(/(\/review-cases\/)[^/]+/, (_, prefix) => `${prefix}${randomUUID()}`)
    const wrongCaseReview = `${wrongCase}/review`
    const renewal = { reason: 'The original remains evidence in the assigned dispute.' }
    const reviewProof = await ceremony(Reviewer, { fingerprint: fingerprint(review, 'POST', JSON.stringify(renewal)) })
    const wrongCaseProof = await ceremony(Reviewer, { fingerprint: fingerprint(wrongCaseReview, 'POST', JSON.stringify(renewal)) })
    await post(Reviewer, wrongCaseReview, { body: renewal, proof: wrongCaseProof, status: 403 })
    await post(Reviewer, review, { body: renewal, proof: reviewProof, status: 204 })

    const state = await post(Owner, `${request}/retry`)
    assert.deepEqual(state.copies.map((copy) => copy.status).sort(), ['Confirmed', 'Held'])
    if (process.env.D03_UI_HOLD_ARGS) {
      const client = fileURLToPath(new URL('../../FE/e2e/support/d03-erasure-local.mjs', import.meta.url))
      const args = JSON.parse(process.env.D03_UI_HOLD_ARGS)
      execFileSync(process.execPath, [client, ...args, 'held'], { stdio: 'inherit' })
    }
    await post(Reviewer, release, { status: 403, code: actionRequired })
    const unassignedProof = await ceremony(Unassigned, { fingerprint: fingerprint(release) })
    await post(Unassigned, release, { proof: unassignedProof, status: 403 })
    await post(Reviewer, release, { proof: unassignedProof, status: 403, code: actionRequired })
    assert.ok(releaseProof)
    await post(Reviewer, release, { proof: releaseProof, status: 204 })
    await post(Reviewer, release, { proof: releaseProof, status: 403, code: actionRequired })
    console.log('PASS: release rejects the wrong session, enforces delegation and consumes the matching proof once')
  }
} finally {
  await browser.close()
}
