import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function compile(path) {
  return ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8')
    .replaceAll('import.meta.env', '({})'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText
}

function clientFixture(initialToken = 'expired') {
  let token = initialToken
  let epoch = 0
  let refreshes = 0
  const handlers = {}
  const retries = []
  const client = async (config) => { retries.push(config); return { data: 'logged-out' } }
  client.interceptors = {
    request: { use: (handler) => { handlers.request = handler } },
    response: { use: (ok, handler) => { handlers.success = ok; handlers.failure = handler } },
  }
  client.post = async (url) => {
    assert.equal(url, '/api/v1/auth/refresh-token')
    refreshes++
    return { data: { data: { accessToken: 'fresh', user: {} } } }
  }
  const module = { exports: {} }
  const mocks = {
    axios: { CanceledError: Error, create: () => client, isCancel: () => false },
    './access-token': { currentEpoch: () => epoch, getAccessToken: () => token, isSignedIn: () => true, setAccessToken: (value) => { token = value } },
    './session-events': { SESSION_EXPIRED_EVENT: 'expired', SESSION_REFRESHED_EVENT: 'refreshed' },
    './query-client': { clearPrivateQueries: () => {} },
  }
  vm.runInNewContext(`(function(require,module,exports){${compile('../src/lib/api-client.ts')}\n})`, {
    window: { dispatchEvent: () => {} },
    CustomEvent: class {}, Event: class {},
  })((name) => mocks[name], module, module.exports)
  return { handlers, retries, switchSession: () => epoch++, refreshes: () => refreshes, token: () => token }
}

test('logout retries with a fresh access token after expiry', async () => {
  const fixture = clientFixture()
  await fixture.handlers.failure({
    response: { status: 401 },
    config: { url: '/api/v1/auth/logout', headers: { Authorization: 'Bearer expired' }, withCredentials: true },
  })
  assert.equal(fixture.refreshes(), 1)
  assert.equal(fixture.retries[0].headers.Authorization, 'Bearer fresh')
  assert.equal(fixture.retries[0].withCredentials, true)
})

test('logout after reload restores the bearer token before sending', async () => {
  const fixture = clientFixture(null)
  const request = await fixture.handlers.request({ url: '/api/v1/auth/logout', headers: {} })
  assert.equal(fixture.refreshes(), 1)
  assert.equal(request.headers.Authorization, 'Bearer fresh')
})

test('invalid login credentials do not trigger token refresh', async () => {
  const fixture = clientFixture()
  await assert.rejects(fixture.handlers.failure({
    response: { status: 401 }, config: { url: '/api/v1/auth/login', headers: {} },
  }))
  assert.equal(fixture.refreshes(), 0)
})

test('an unavailable sensitive read preserves the bearer without refreshing', async () => {
  const fixture = clientFixture('dummy-valid-token')
  await assert.rejects(fixture.handlers.failure({
    response: { status: 503 },
    config: { url: '/api/v1/documents/dummy/versions/dummy/file', headers: {} },
  }))
  assert.equal(fixture.refreshes(), 0)
  assert.equal(fixture.retries.length, 0)
  assert.equal(fixture.token(), 'dummy-valid-token')
})

test('failed server logout does not clear the local session or navigate away', async () => {
  const events = []
  const module = { exports: {} }
  const mocks = {
    react: { useState: () => [null, (value) => events.push(value)] },
    'react-router-dom': { useLocation: () => ({}), useNavigate: () => async () => events.push('navigate') },
    'react-i18next': { useTranslation: () => ({ t: (key) => key }) },
    '../store/authStore': { useAuthStore: () => ({ user: {}, isAuthenticated: true, clearSession: () => events.push('clear') }) },
    '../api/authApi': { authApi: { logout: async () => { throw new Error('offline') } } },
  }
  vm.runInNewContext(`(function(require,module,exports){${compile('../src/features/auth/hooks/useAuth.ts')}\n})`)(
    (name) => mocks[name] ?? {}, module, module.exports,
  )
  await module.exports.useAuth().logout()
  assert.deepEqual(events, ['errors.unavailable'])
})

test('API limit stops reads for this session without blocking auth or resending writes', async () => {
  const fixture = clientFixture()
  const read = (url) => fixture.handlers.request({ method: 'get', url, headers: {} })
  const config = await fixture.handlers.request({ method: 'post', url: '/api/v1/users/legal/terms/prepare', headers: {} })
  await assert.rejects(fixture.handlers.failure({
    config, response: { status: 429, headers: { 'retry-after': '12' }, data: { code: 'RATE_LIMITED' } },
  }), (error) => error.status === 429 && error.retryAt > Date.now() + 10000 && error.retryAt <= Date.now() + 12000)
  await assert.rejects(read('/api/v1/users/me'), { status: 429 })
  await read('/api/v1/auth/staff-verification/state')
  assert.equal(fixture.retries.length, 0)
  fixture.switchSession()
  await read('/api/v1/users/me')
})

test('a previous session cannot deliver a cached response or retry with the next user', async () => {
  const fixture = clientFixture()
  const config = await fixture.handlers.request({ url: '/api/v1/chat/conversations', headers: {} })
  fixture.switchSession()
  assert.throws(() => fixture.handlers.success({ config, data: 'fixture' }), /Session changed/)
  await assert.rejects(fixture.handlers.failure({ config, response: { status: 401 } }), /Session changed/)
  assert.equal(fixture.refreshes(), 0)
  assert.equal(fixture.retries.length, 0)
})
