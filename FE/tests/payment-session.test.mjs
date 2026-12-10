import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/features/credits/hooks/paymentSession.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
function storage() {
  const values = new Map()
  return { get length() { return values.size }, key: i => [...values.keys()][i] ?? null, getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k) }
}
function locks() {
  const tasks = new Map()
  return { request(key, task) { const work = (tasks.get(key) ?? Promise.resolve()).then(task); tasks.set(key, work.catch(()=>{})); return work } }
}
function load(store, lock, user = { id: 'user-a' }) {
  const module = { exports: {} }
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { localStorage: store, navigator: { locks: lock }, Date, Map, Promise, Number })(
    () => ({ useAuthStore: { getState: () => ({ user }) } }), module, module.exports)
  return module.exports
}
const payment = (id = 'payment-1') => ({ paymentId: id, amount: 500000, orderCode: 123, checkoutUrl: 'https://pay.payos.vn/test', qrCode: 'test', expiresAt: new Date(Date.now()+900000).toISOString() })

test('concurrent mounts and browser tabs reuse one payment creation', async () => {
  const store = storage(), lock = locks()
  const a = load(store, lock), b = load(store, lock)
  let calls = 0
  const create = async () => { calls++; return payment() }
  const results = await Promise.all([a.openPayment('wallet',create),a.openPayment('wallet',create),b.openPayment('wallet',create)])
  assert.equal(calls,1)
  assert.ok(results.every(p=>p.paymentId==='payment-1'))
})

test('closing/reloading and an expired local clock do not create another payment', async () => {
  const store = storage(), lock = locks()
  await load(store,lock).openPayment('case:case-1',async()=>({...payment(),expiresAt:new Date(Date.now()-1000).toISOString()}))
  const next = load(store,lock)
  assert.equal((await next.openPayment('case:case-1',()=>{throw Error('must not create')})).paymentId,'payment-1')
  assert.equal(next.paymentReturn('123').scope,'case:case-1')
})

test('recovery is scoped to the signed-in account and known order, never a redirect success flag', async () => {
  const store = storage(), lock = locks()
  const a = load(store,lock), b = load(store,lock,{id:'user-b'})
  await a.openPayment('wallet',async()=>payment())
  assert.equal(b.recoverPayment('wallet'),null)
  assert.equal(b.paymentReturn('123'),null)
  assert.equal(a.paymentReturn('999'),null)
  assert.equal(a.paymentReturn('123').payment.paymentId,'payment-1')
})

test('forgetting a stale id cannot erase a replacement transaction', async () => {
  const store = storage(), lock = locks(), a = load(store,lock)
  await a.openPayment('wallet',async()=>payment())
  a.forgetPayment('wallet','payment-1')
  await a.openPayment('wallet',async()=>payment('payment-2'))
  a.forgetPayment('wallet','payment-1')
  assert.equal(a.recoverPayment('wallet').paymentId,'payment-2')
})

test('a failed create releases the single-flight guard; unavailable storage keeps this tab protected', async () => {
  const a = load({getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}},locks())
  await assert.rejects(a.openPayment('wallet',async()=>{throw Error('network')}))
  await a.openPayment('wallet',async()=>payment())
  assert.equal((await a.openPayment('wallet',()=>{throw Error('duplicate')})).paymentId,'payment-1')
})
