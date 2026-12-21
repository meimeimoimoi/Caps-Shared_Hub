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
const servers = new WeakMap()
function load(store, lock, user = { id: 'user-a' }) {
  const module = { exports: {} }
  if (!servers.has(store)) servers.set(store, new Map())
  const server = servers.get(store)
  let state = { user, sessionScope: user.id }
  let listener
  const account = scope => state.user.id + '/' + scope
  const billing = {
    findActiveCheckout: async scope => server.get(account(scope))?.paymentId ?? null,
    getTopupStatus: async id => {
      const entry = [...server].find(([key,value]) => key.startsWith(state.user.id + '/') && value.paymentId === id)
      if (!entry) throw Error('not found')
      return { ...entry[1], status: 'PENDING' }
    },
  }
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { localStorage: store, navigator: { locks: lock }, Date, Map, Promise, Number, DOMException })(
    name => name.endsWith('creditsApi') ? billing : ({ useAuthStore: { getState: () => state, subscribe: fn => { listener = fn } } }), module, module.exports)
  return {
    openPayment: (scope, create) => module.exports.openPayment(scope, async () => {
      const key = account(scope)
      const result = await create()
      server.set(key, result)
      return result
    }),
    forgetPayment(scope,id) {
      if (server.get(account(scope))?.paymentId === id) server.delete(account(scope))
      module.exports.forgetPayment(scope,id)
    },
    switchUser() {
      const previous = state
      state = {user: {id:'user-b'},sessionScope:'new'}
      listener(state,previous)
    }
  }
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
  assert.equal(store.length,0)
})

test('recovery queries the current owner and clears QR and transfer details on reload', async () => {
  const store = storage(), lock = locks()
  const a = load(store,lock), b = load(store,lock,{id:'user-b'})
  await a.openPayment('wallet',async()=>payment())
  const other = await b.openPayment('wallet',async()=>payment('payment-2'))
  assert.equal(other.paymentId, 'payment-2')
  const own = await load(store,lock).openPayment('wallet',async()=>{throw Error('duplicate')})
  assert.equal(own.paymentId,'payment-1')
  assert.equal(own.qrCode,'')
  assert.equal(own.accountNumber,null)
  assert.equal(store.length,0)
})

test('switching accounts blocks stale payment creation', async () => {
  const a=load(storage(), locks())
  const old=a.openPayment('wallet',async()=>payment())
  a.switchUser()
  await assert.rejects(old, /Session changed/)
})

test('forgetting a stale id cannot erase a replacement transaction', async () => {
  const store = storage(), lock = locks(), a = load(store,lock)
  await a.openPayment('wallet',async()=>payment())
  a.forgetPayment('wallet','payment-1')
  await a.openPayment('wallet',async()=>payment('payment-2'))
  a.forgetPayment('wallet','payment-1')
  assert.equal((await a.openPayment('wallet',async()=>{throw Error('duplicate')})).paymentId,'payment-2')
})

test('a failed create releases the single-flight guard; unavailable storage keeps this tab protected', async () => {
  const a = load({getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}},locks())
  await assert.rejects(a.openPayment('wallet',async()=>{throw Error('network')}))
  await a.openPayment('wallet',async()=>payment())
  assert.equal((await a.openPayment('wallet',()=>{throw Error('duplicate')})).paymentId,'payment-1')
})
