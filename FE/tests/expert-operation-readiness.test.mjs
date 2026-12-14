import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const filename = new URL('../src/features/expert-dashboard/utils/operationReadiness.ts', import.meta.url)
const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const module = { exports: {} }
vm.runInThisContext(`(function(module,exports){${code}\n})`)(module, module.exports)
const { operationReadiness } = module.exports
const service = { serviceId: 'verification', qualificationStatus: 'APPROVED_FOR_SERVICE', pricing: { fee: 2000000 }, availability: true, bookingAllowed: false, reasons: [] }
const context = { applicationStatus: 'ELIGIBLE', portalAccess: { capabilities: ['application.view', 'services.manage'] }, services: [service] }

test('missing capacity points to request settings instead of claiming readiness', () => {
  const result = operationReadiness({ ...context, services: [{ ...service, reasons: ['CAPACITY_NOT_SET'] }] })
  assert.equal(result.ready, false)
  assert.equal(result.next.to, '/expert/availability')
  assert.equal(result.steps[3].state, 'action')
})
test('platform reviews are waiting states rather than repeat submission prompts', () => {
  const result = operationReadiness({ ...context, services: [{ ...service, qualificationStatus: 'PENDING_FINAL_APPROVAL', reasons: ['FINAL_APPROVAL_PENDING', 'PRICING_IN_REVIEW'] }] })
  assert.equal(result.steps[1].state, 'waiting')
  assert.equal(result.steps[2].state, 'waiting')
  assert.equal(result.next, undefined)
})
test('missing price opens the exact existing pricing route', () => {
  const result = operationReadiness({ ...context, services: [{ ...service, serviceId: 'verify / tax', pricing: null, reasons: ['PRICING_PENDING'] }] })
  assert.equal(result.next.to, '/expert/services/verify%20%2F%20tax/pricing')
})
test('server restrictions stay authoritative after setup and unauthorized links are not suggested', () => {
  const blocked = operationReadiness({ ...context, services: [{ ...service, reasons: ['ACCOUNT_INACTIVE'] }] })
  assert.equal(blocked.ready, false)
  assert.equal(blocked.next, undefined)
  const restricted = operationReadiness({ ...context, portalAccess: { capabilities: ['application.view'] }, services: [{ ...service, pricing: null }] })
  assert.equal(restricted.next, undefined)
  assert.equal(operationReadiness({ ...context, services: [{ ...service, bookingAllowed: true }] }).ready, true)
})
test('an unsubmitted registration leads to the application without inventing approval', () => {
  const result = operationReadiness({ ...context, applicationStatus: null, services: [] })
  assert.equal(result.next.to, '/expert/application')
  assert.equal(result.steps[0].state, 'action')
})

test('requests for application supplements need action even with a generic pending reason', () => {
  const result = operationReadiness({ ...context, applicationStatus: 'NEED_MORE_INFORMATION', services: [{ ...service, reasons: ['ELIGIBILITY_PENDING'] }] })
  assert.equal(result.steps[0].state, 'action')
  assert.equal(result.next.to, '/expert/application')
  assert.equal(operationReadiness({ ...context, applicationStatus: 'AI_SCREENING', services: [] }).steps[0].state, 'waiting')
})
