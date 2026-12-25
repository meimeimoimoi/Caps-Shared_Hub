import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/features/reviewer/queueContext.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const module = { exports: {} }
let sessionChanged
const context = vm.createContext({
  module,
  exports: module.exports,
  URLSearchParams,
  require: () => ({ useAuthStore: { subscribe: (callback) => { sessionChanged = callback } } }),
})
vm.runInContext(code, context)
const { readQueueView, queueBackLink, saveQueueContext, readQueueContext } = module.exports

test('a shared queue URL restores ownership, ordering and pagination without search terms', () => {
  const view = readQueueView(new URLSearchParams('q=Nguyễn&claim=MINE&sort=submittedAt:desc&page=3&size=20'))
  assert.equal(view.query, undefined)
  assert.equal(view.claim, 'MINE')
  assert.equal(view.sort, 'submittedAt:desc')
  assert.equal(view.page, 3)
  assert.equal(view.pageSize, 20)
})

test('invalid URL values keep the default queue scope and valid paging', () => {
  const view = readQueueView(new URLSearchParams('claim=APPROVE&sort=fee:desc&page=-2&size=1.5'))
  assert.equal(view.claim, 'MINE_OR_UNCLAIMED')
  assert.equal(view.sort, 'queue:asc')
  assert.equal(view.page, 1)
  assert.equal(view.pageSize, 5)
})

test('returning from a review retains the originating page and filters', () => {
  const saved = { gate: 'ALL', search: 'Nguyễn', claim: 'MINE', sortBy: 'name', sortDescending: false, queueHref: '/reviewer?q=Nguyễn&claim=MINE&page=2' }
  saveQueueContext(saved)
  const restored = readQueueContext()
  assert.equal(queueBackLink(restored, 'GATE_2'), '/reviewer?claim=MINE&page=2')
  assert.equal(restored.claim, 'MINE')
  assert.equal(restored.sortBy, 'name')
})

test('changing session clears the saved queue context', () => {
  saveQueueContext({ gate: 'GATE_2', search: 'Nguyễn' })
  sessionChanged({ sessionScope: 'reviewer-b' }, { sessionScope: 'reviewer-a' })
  assert.equal(readQueueContext(), null)
})

test('old contexts and direct links fall back to their actual stage', () => {
  assert.equal(queueBackLink(null, 'GATE_1'), '/reviewer/gate-1')
  assert.equal(queueBackLink({ gate: 'ALL' }, 'GATE_2'), '/reviewer')
  assert.equal(queueBackLink({ gate: 'GATE_2', queueHref: 'https://example.test' }, 'GATE_1'), '/reviewer/gate-2')
  assert.equal(queueBackLink({ gate: 'GATE_1', queueHref: '/admin/users' }, 'GATE_1'), '/reviewer/gate-1')
})

test('history returns to its filtered list without changing next-review scope', () => {
  const context = { gate: 'GATE_1', queueHref: '/reviewer/gate-1' }
  assert.equal(queueBackLink(context, 'GATE_2', '/reviewer/history?q=Minh&page=2'), '/reviewer/history?page=2')
  assert.equal(queueBackLink(context, 'GATE_2', '//external.test'), '/reviewer/gate-1')
})
