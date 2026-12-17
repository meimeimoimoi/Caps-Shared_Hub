import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/features/credits/hooks/paymentSession.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText

function load(getTopupStatus = async () => { throw new Error('unexpected billing lookup') }) {
  const module = { exports: {} }
  let state = { sessionScope: 'user-a-session' }
  let listener
  const useAuthStore = {
    getState: () => state,
    subscribe: (callback) => { listener = callback },
  }
  const dependencies = {
    '@/features/auth/store/authStore': { useAuthStore },
    '../api/creditsApi': { getTopupStatus },
  }
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { DOMException })(
    (name) => dependencies[name], module, module.exports,
  )
  return {
    ...module.exports,
    switchSession(sessionScope) {
      const previous = state
      state = { sessionScope }
      listener(state, previous)
    },
  }
}

const payment = (paymentId = 'payment-1') => ({ paymentId, amount: 500000, orderCode: '123' })

test('concurrent opens in the same session share one payment creation', async () => {
  const session = load()
  let calls = 0
  const create = async () => { calls++; return payment() }
  const results = await Promise.all([session.openPayment('wallet', create), session.openPayment('wallet', create)])
  assert.equal(calls, 1)
  assert.ok(results.every((result) => result.paymentId === 'payment-1'))
})

test('reopening a payment asks Billing for its current checkout', async () => {
  const lookups = []
  const session = load(async (id) => {
    lookups.push(id)
    return { ...payment(id), checkoutUrl: 'https://pay.payos.vn/test' }
  })
  await session.openPayment('case:case-1', async () => payment())
  const reopened = await session.openPayment('case:case-1', () => { throw new Error('must not create') })
  assert.deepEqual(lookups, ['payment-1'])
  assert.equal(reopened.checkoutUrl, 'https://pay.payos.vn/test')
})

test('switching sessions clears the previous payment and rejects pending results from that session', async () => {
  const session = load()
  await session.openPayment('case:case-1', async () => payment())
  let finish
  const pending = session.openPayment('wallet', () => new Promise((resolve) => { finish = resolve }))
  session.switchSession('user-b-session')
  const reopened = await session.openPayment('case:case-1', async () => payment('payment-2'))
  const opened = await session.openPayment('wallet', async () => payment('payment-3'))
  finish(payment())
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(reopened.paymentId, 'payment-2')
  assert.equal(opened.paymentId, 'payment-3')
})

test('forgetting a stale id cannot erase a replacement transaction', async () => {
  const session = load(async (id) => payment(id))
  await session.openPayment('wallet', async () => payment())
  session.forgetPayment('wallet', 'payment-1')
  await session.openPayment('wallet', async () => payment('payment-2'))
  session.forgetPayment('wallet', 'payment-1')
  assert.equal((await session.openPayment('wallet', () => { throw new Error('must not create') })).paymentId, 'payment-2')
})

test('a failed create releases the single-flight guard', async () => {
  const session = load()
  await assert.rejects(session.openPayment('wallet', async () => { throw new Error('network') }), /network/)
  assert.equal((await session.openPayment('wallet', async () => payment())).paymentId, 'payment-1')
})
