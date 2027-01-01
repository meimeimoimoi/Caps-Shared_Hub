import axios, { type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios'
import { SESSION_EXPIRED_EVENT, SESSION_REFRESHED_EVENT } from './session-events'
import { clearPrivateQueries, queryClient } from './query-client'
import { currentEpoch, getAccessToken, isSignedIn, setAccessToken } from './access-token'
import { staffFingerprint, staffPasskey } from './staff-passkeys'
import { requestStaffConfirmation, useStaffPrompt } from './staff-prompt'

export class ApiError extends Error {
  retryAt?: number
  readonly status?: number
  readonly code?: string
  readonly details?: unknown
  constructor(message: string, status?: number, code?: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export const requiresStaffVerification = (error: unknown) =>
  error instanceof ApiError && error.code === 'STAFF_VERIFICATION_REQUIRED'

/** The server has no such endpoint yet (404/501): a feature that is not open, not a network failure */
export const isMissingEndpoint = (error: unknown) =>
  error instanceof ApiError && (error.status === 404 || error.status === 501)

export function getApiBaseUrl() {
  const fromEnv = import.meta.env.VITE_API_URL as string | undefined
  if (fromEnv && fromEnv.trim().length > 0) return fromEnv.replace(/\/$/, '')
  return '/api'
}

/**
 * Turns a gateway path the API returns (/api/v1/...) into a URL an img tag can load: prefixed with the gateway
 * origin, or kept once under a base that already ends in /api.
 */
export function gatewayUrl(path: string | null | undefined) {
  if (!path) return undefined
  if (/^https?:/.test(path)) return path
  const base = getApiBaseUrl()
  return base.endsWith('/api') ? base + path.replace(/^\/api(?=\/)/, '') : base + path
}

export const apiClient = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 15000,
  // X-Caps-Client: auth service từ chối mọi request ghi vào /api/v1/auth thiếu header này (chống CSRF)
  headers: { 'Content-Type': 'application/json', 'X-Caps-Client': 'spa' },
})

// A 401 from /api/v1/auth is a business error (wrong password, bad email token, expired cookie…),
// not an expired access token. Bearer-authenticated auth endpoints are exceptions.
const canRefresh = (url: string) =>
  !url.includes('/api/v1/auth/') ||
  url.includes('/staff-verification/state') ||
  url.endsWith('/staff-verification/policy') ||
  url.endsWith('/api/v1/auth/resend-verification') ||
  url.endsWith('/api/v1/auth/logout')

type ScopedConfig = InternalAxiosRequestConfig & { _epoch?: number }
let readCooldown: { epoch: ReturnType<typeof currentEpoch>; until: number } | undefined
const recentCalls: { time: number; route: string }[] = []

// Count only local API calls, without headers, request bodies, IDs or query strings.
function traceRequest(config: ScopedConfig) {
  const time = Date.now()
  const path = (config.url ?? '').split(/[?#]/)[0]
  const route = path.split('/').map(part => !part ? '' :
    /^[a-z][a-z-]*$|^v\d+$/.test(part) ? part : ':param'
  ).join('/')
  while (recentCalls.length && recentCalls[0].time <= time - 60_000) recentCalls.shift()
  if (recentCalls.length >= 1000) recentCalls.shift()
  recentCalls.push({ time, route: config.method + ' ' + route })
  if (recentCalls.length === 100 || recentCalls.length === 200) reportTraffic()
}

function reportTraffic() {
  const counts: Record<string, number> = {}
  for (const { time, route } of recentCalls) {
    if (time > Date.now() - 60_000) counts[route] = (counts[route] ?? 0) + 1
  }
  console.info('[API] Requests in this tab over the last 60 seconds')
  console.table(counts)
}

function sharedApi(url: string) {
  return url.startsWith('/api/v1/') && !url.startsWith('/api/v1/auth/')
}

function ensureCurrent(config?: ScopedConfig) {
  if (config?._epoch !== undefined && config._epoch !== currentEpoch()) {
    throw new axios.CanceledError('Session changed')
  }
}

apiClient.interceptors.request.use(async (config: ScopedConfig) => {
  ensureCurrent(config)
  config._epoch = currentEpoch()
  if (config.method === 'get' && sharedApi(config.url ?? '') && readCooldown &&
      readCooldown.epoch === config._epoch && Date.now() < readCooldown.until) {
    const error = new ApiError('Too many requests.', 429, 'RATE_LIMITED')
    error.retryAt = readCooldown.until
    throw error
  }
  if (import.meta.env.DEV) traceRequest(config)
  if (!config.headers || config.headers.Authorization) return config
  let token = getAccessToken()
  // After a reload only the refresh cookie survives: get an access token before the first call.
  // A failed refresh is handled by the 401 path below (network errors keep the session).
  if (!token && isSignedIn() && canRefresh(config.url ?? '')) {
    token = await refreshAccessToken().catch((error) => {
      if (error instanceof ApiError && error.status === 429) throw error
      return null
    })
  }
  ensureCurrent(config)
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

type RefreshedSession = { accessToken: string; user: unknown }

let refreshing: Promise<string> | null = null
let refreshCooldown: { epoch: ReturnType<typeof currentEpoch>; until: number; error: ApiError } | undefined
let staffSignIn: Promise<unknown> | null = null

export function enrollStaffPasskey(bootstrap?: string, addDevice = false) {
  return staffPasskey(apiClient.post.bind(apiClient), { enroll: true, bootstrap, addDevice })
}

export function verifyStaffPasskey() {
  return staffPasskey(apiClient.post.bind(apiClient))
}

/** Single-flight: nhiều request cùng gặp 401 chỉ dùng chung một lần refresh,
 * vì BE xoay vòng refresh token và coi việc dùng lại token cũ là bị đánh cắp. */
export function refreshAccessToken(staleToken?: string | null): Promise<string> {
  const epoch = currentEpoch()
  refreshing ??= withRefreshLock(async () => {
    if (currentEpoch() !== epoch) throw new axios.CanceledError('Session changed')
    // Another tab may have refreshed while this one waited for the lock and shared its token:
    // use it instead of rotating the refresh cookie again.
    const current = getAccessToken()
    if (current && current !== staleToken) return current
    if (refreshCooldown?.epoch === epoch && Date.now() < refreshCooldown.until) {
      throw refreshCooldown.error
    }
    const { data } = await apiClient.post<{ data: RefreshedSession }>(
      '/api/v1/auth/refresh-token',
      {},
      { withCredentials: true },
    )
    if (currentEpoch() !== epoch) throw new axios.CanceledError('Session changed')
    const { accessToken, user } = data.data
    setAccessToken(accessToken)
    window.dispatchEvent(
      new CustomEvent(SESSION_REFRESHED_EVENT, { detail: { accessToken, user } }),
    )
    return accessToken
  }).finally(() => {
    refreshing = null
  })
  return refreshing
}

/** Khóa giữa các tab cùng trình duyệt: tại một thời điểm chỉ một tab được refresh. */
function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('caps-auth-refresh', task)
    : task()
}

function expireSession() {
  clearPrivateQueries()
  setAccessToken(null)
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
}

apiClient.interceptors.response.use(
  (response) => { ensureCurrent(response.config); return response },
  async (error) => {
    if (axios.isCancel(error) || error instanceof ApiError) return Promise.reject(error)
    const status = error.response?.status
    const config = error.config as (InternalAxiosRequestConfig & {
      _retried?: boolean
      _staffSignIn?: boolean
      _staffAction?: boolean
    }) | undefined
    ensureCurrent(config)
    const url = config?.url ?? ''
    const hadSession = isSignedIn()
    if (status === 401 && config && hadSession && !config._retried && canRefresh(url)) {
      config._retried = true
      const sent = String(config.headers.Authorization ?? '').replace(/^Bearer /, '')
      try {
        const token = await refreshAccessToken(sent)
        config.headers.Authorization = `Bearer ${token}`
        return apiClient(config)
      } catch (refreshError) {
        ensureCurrent(config)
        if (refreshError instanceof ApiError && refreshError.status === 429) throw refreshError
        expireSession()
      }
    } else if (status === 401 && hadSession && config?._retried) {
      expireSession()
    }
    // Rate limiter / JWT middleware có thể trả body rỗng, nên luôn giữ status để phân loại lỗi.
    let data = error.response?.data
    if (status === 403 && data instanceof Blob) {
      data = await data.text().then((value) => JSON.parse(value)).catch(() => null)
    }
    if (status === 403 && config && !url.includes('/staff-verification/state') && !url.includes('/staff-verification/begin')
      && !url.includes('/staff-verification/finish') && !url.includes('/staff-verification/activation')) {
      try {
        if (data?.code === 'STAFF_VERIFICATION_REQUIRED' && !config._staffSignIn) {
          // The sign-in page owns initial verification. Background requests must not open a second dialog.
          if (!queryClient.getQueriesData({ queryKey: ['private', 'staff-state'], type: 'active' })
                .some(([, state]) => state === 'VERIFIED')) {
            void queryClient.invalidateQueries({ queryKey: ['private', 'staff-state'] })
            throw new Error('Staff sign-in pending')
          }
          config._staffSignIn = true
          staffSignIn ??= Promise.resolve().then(async () => {
            if (!(await requestStaffConfirmation())) {
              throw new Error('Staff verification cancelled')
            }
            await verifyStaffPasskey()
            ensureCurrent(config)
            useStaffPrompt.setState({ deferred: null })
            const staffState = { queryKey: ['private', 'staff-state'] }
            await queryClient.cancelQueries(staffState)
            await queryClient.invalidateQueries(staffState)
          }).finally(() => { staffSignIn = null })
          await staffSignIn
          return apiClient(config)
        }
        if (data?.code === 'STAFF_ACTION_VERIFICATION_REQUIRED' && !config._staffAction) {
          config._staffAction = true
          const resolved = new URL(apiClient.getUri(config), window.location.origin)
          const target = resolved.pathname + resolved.search
          const method = (config.method ?? 'GET').toUpperCase()
          if (!(await requestStaffConfirmation(`${method} ${resolved.pathname}`))) {
            if (resolved.pathname.endsWith('/staff-verification/add-device'))
              return Promise.reject(new DOMException('Device enrollment cancelled', 'AbortError'))
            throw new Error('Staff verification cancelled')
          }
          if (config.data != null && typeof config.data !== 'string') throw new Error('Unsupported request body')
          const fingerprint = await staffFingerprint(method, target, config.data ?? '')
          const { proof } = await staffPasskey(apiClient.post.bind(apiClient), { fingerprint })
          if (!proof) throw new Error('No action proof')
          config.headers.set('X-Caps-Staff-Proof', proof)
          return apiClient(config)
        }
      } catch {
        // The protected operation did not start; leave the authorization error visible.
      }
    }
    const backendMessage =
      (typeof data === 'object' && data && (data.message || data.detail)) || error.message
    const failure = new ApiError(backendMessage, status, data?.code, data?.errors)
    if (status === 429) {
      if (import.meta.env.DEV) reportTraffic()
      const seconds = Number(error.response?.headers?.['retry-after'])
      const until = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000
      failure.retryAt = until
      if (url.endsWith('/api/v1/auth/refresh-token')) {
        refreshCooldown = { epoch: currentEpoch(), until, error: failure }
      } else if (sharedApi(url) && failure.code === 'RATE_LIMITED') {
        readCooldown = { epoch: currentEpoch(), until }
      }
    }
    return Promise.reject(failure)
  },
)

// Typed helpers — keep AxiosResponse typing (don't unwrap globally).
export const api = {
  get: <T>(url: string, config?: AxiosRequestConfig) =>
    apiClient.get<T>(url, config).then((r) => r.data),
  post: <T, B = unknown>(url: string, body?: B, config?: AxiosRequestConfig) =>
    apiClient.post<T>(url, body, config).then((r) => r.data),
  put: <T, B = unknown>(url: string, body?: B, config?: AxiosRequestConfig) =>
    apiClient.put<T>(url, body, config).then((r) => r.data),
  patch: <T, B = unknown>(url: string, body?: B, config?: AxiosRequestConfig) =>
    apiClient.patch<T>(url, body, config).then((r) => r.data),
  del: <T>(url: string, config?: AxiosRequestConfig) =>
    apiClient.delete<T>(url, config).then((r) => r.data),
}
