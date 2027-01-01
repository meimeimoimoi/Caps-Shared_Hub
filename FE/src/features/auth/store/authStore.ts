import { create } from 'zustand'
import type { User } from '../types'
import { clearPrivateQueries } from '@/lib/query-client'
import { endEpoch, setAccessToken } from '@/lib/access-token'

interface AuthStore {
  user: User | null
  /** Access token in memory only; it is not persisted (see lib/access-token). */
  token: string | null
  isAuthenticated: boolean
  sessionScope: string
  setSession: (user: User, token: string) => void
  /** New access token after a refresh: keeps the data on screen when it is still the same account */
  renewSession: (user: User, token: string) => void
  clearSession: () => void
  /** Updates part of the signed-in user's info (e.g. the avatar) */
  updateUser: (patch: Partial<User>) => void
}

/* Tabs share the session through this channel (same origin only) instead of localStorage:
 * sign-in, refresh and sign-out in one tab reach the others without writing the token to storage. */
type SessionMessage =
  | { type: 'session'; newSession?: boolean; user: User; token: string }
  | { type: 'signed-out' }
const channel =
  typeof window === 'undefined' || typeof BroadcastChannel === 'undefined'
    ? null
    : new BroadcastChannel('caps-auth-session')
const broadcast = (message: SessionMessage) => channel?.postMessage(message)

// Remove account and payment data left by older versions of the application.
try {
  localStorage.removeItem('shared-hub-read-notifications')
  localStorage.removeItem('auth_token')
  localStorage.removeItem('auth_user')
  localStorage.removeItem('caps-auth')
  for (let index = localStorage.length - 1; index >= 0; index--) {
    const key = localStorage.key(index)
    if (key?.startsWith('caps-payment:')) localStorage.removeItem(key)
  }
  sessionStorage.removeItem('reviewer.queueContext')
} catch {
  // Storage may be unavailable (private mode); nothing to clean up then.
}

type Set = (fn: (s: AuthStore) => Partial<AuthStore>) => void

function applySession(set: Set, user: User, token: string, newSession = false) {
  setAccessToken(token)
  set((s) => {
    // Another account signed in: drop the previous account's data
    if (newSession || (s.user && s.user.id !== user.id)) {
      clearAccountData()
      return {
        user,
        token,
        isAuthenticated: true,
        sessionScope: crypto.randomUUID(),
      }
    }
    return { user, token, isAuthenticated: true }
  })
}

function applySignOut(set: Set) {
  clearAccountData()
  setAccessToken(null)
  set(() => ({
    user: null,
    token: null,
    isAuthenticated: false,
    sessionScope: crypto.randomUUID(),
  }))
}

export const useAuthStore = create<AuthStore>()((set) => ({
  user: null,
  token: null,
  isAuthenticated: false,
  sessionScope: crypto.randomUUID(),
  setSession: (user, token) => {
    clearAccountData()
    setAccessToken(token)
    set({
      user,
      token,
      isAuthenticated: true,
      sessionScope: crypto.randomUUID(),
    })
    broadcast({ type: 'session', user, token, newSession: true })
  },
  renewSession: (user, token) => {
    applySession(set, user, token)
    broadcast({ type: 'session', user, token })
  },
  updateUser: (patch) =>
    set((s) => (s.user ? { user: { ...s.user, ...patch } } : s)),
  clearSession: () => {
    applySignOut(set)
    broadcast({ type: 'signed-out' })
  },
}))

channel?.addEventListener('message', (event: MessageEvent<SessionMessage>) => {
  const set: Set = (fn) => useAuthStore.setState(fn)
  if (event.data.type === 'session')
    applySession(set, event.data.user, event.data.token, event.data.newSession)
  else if (useAuthStore.getState().isAuthenticated) applySignOut(set)
})

function clearAccountData() {
  endEpoch()
  clearPrivateQueries()
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index--) {
      const key = sessionStorage.key(index)
      if (key && /^(knowledge-crosscheck|knowledge-review-ready):/.test(key))
        sessionStorage.removeItem(key)
    }
    sessionStorage.removeItem('reviewer.queueContext')
    // The expert's unsent result form holds the client's figures
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index)
      if (key?.startsWith('review-draft:')) localStorage.removeItem(key)
    }
  } catch {
    // Storage may be unavailable.
  }
}
