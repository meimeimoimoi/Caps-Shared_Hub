import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

test('SignalR batches bursts, defers hidden tabs and scopes reconnects', async () => {
  const source = fs.readFileSync(new URL('../src/features/notifications/hooks/useNotificationStream.ts', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const events = {}
  const batches = []
  let cleanup, timer
  const document = {
    hidden: false,
    addEventListener(name, callback) { events[name] = callback },
    removeEventListener(name) { delete events[name] },
  }
  class HubConnectionBuilder {
    withUrl() { return this }
    withAutomaticReconnect() { return this }
    configureLogging() { return this }
    build() { return this }
    on(name, listener) { events[name] = listener }
    onreconnected(listener) { events.reconnect = listener }
    onclose() {}
    async start() {}
    stop() {}
  }
  const mocks = {
    react: { useEffect: fn => { cleanup = fn() } },
    '@microsoft/signalr': { HubConnectionBuilder, LogLevel: {} },
    '@tanstack/react-query': { useQueryClient: () => ({ getQueryCache: () => ({ getAll: () => [] }), invalidateQueries: ({ predicate }) => batches.push(predicate) }) },
    '@/lib/api-client': { apiClient: { defaults: {} } },
    '@/features/auth': { useAuthStore: () => 'staff' },
  }
  const exports = {}
  vm.runInNewContext(js, {
    exports, document, require: name => mocks[name],
    setTimeout(fn) { assert.equal(timer, undefined); timer = fn; return 1 },
    clearTimeout() { timer = undefined },
  })
  const flush = () => { const fn = timer; timer = undefined; fn() }
  exports.useNotificationStream()
  await new Promise(resolve => setImmediate(resolve))
  events.changed({ topic: 'unknown' })
  assert.equal(timer, undefined)
  // The bank review list needs a passkey per read: a change never reloads it by itself
  events.changed({ topic: 'billing.bank-review' })
  assert.equal(timer, undefined)
  for (let i = 0; i < 100; i++) events.changed({ topic: 'legal.documents' })
  events.changed({ topic: 'legal.receipts' })
  flush()
  const matches = key => batches.at(-1)({ queryKey: ['private', key] })
  assert.equal(batches.length, 1)
  assert.ok(matches('legal-history') && matches('legal.receipts') && !matches('notifications'))
  document.hidden = true
  events.notificationCreated()
  assert.equal(timer, undefined)
  document.hidden = false
  events.visibilitychange()
  flush()
  assert.ok(matches('notifications'))
  for (const [topic, key] of Object.entries({
    'accounts.directory': 'users', 'accounts.closure': 'closure-inbox',
    'workflow.disputes': 'disputes',
    'workflow.claims': 'claims', 'workflow.reports': 'reports',
    'expert.identity': 'identity-review', 'notifications.read': 'notifications',
    'privacy.announcement': 'policy-notices', 'privacy.retention': 'retention-notices',
    'legal.accepted': 'legal-notices',
    'billing.stats': 'revenue-summary', 'billing.credits': 'credits',
    'billing.payment': 'review-cases', 'billing.bank-account': 'bank-accounts',
    'billing.payout': 'payouts', 'workflow.case': 'review-cases',
    'workflow.unread': 'case-unread', 'workflow.chat-reports': 'chat-reports',
    'expert.excuses': 'excuse-requests', 'expert.applications': 'review-preview',
    'expert.qualifications': 'review-preview',
  })) {
    events.changed({ topic })
    flush()
    assert.ok(matches(key) && !matches('staff-state'))
  }
  events.reconnect()
  flush()
  assert.ok(matches('legal-history') && !matches('staff-state'))
  cleanup()
  assert.equal(events.visibilitychange, undefined)
  assert.equal(events.CrawlJobUpdated, undefined)
  exports.useNotificationStream(true)
  await new Promise(resolve => setImmediate(resolve))
  flush()
  assert.ok(matches('knowledge-admin'))
  events.CrawlJobUpdated({ status: 'RUNNING' })
  flush()
  assert.ok(matches('sources') && !matches('notifications') && !matches('credits'))
  events.CrawlJobUpdated({ status: 'COMPLETED' })
  flush()
  assert.ok(matches('knowledge-admin') && !matches('review-cases'))
  cleanup()
  events.CrawlJobUpdated({ status: 'RUNNING' })
  assert.equal(timer, undefined)
})
