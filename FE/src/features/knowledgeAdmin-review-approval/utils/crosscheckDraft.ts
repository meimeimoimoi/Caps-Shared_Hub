import { useAuthStore } from '@/features/auth/store/authStore'
import { CROSSCHECK, type CrosscheckKey } from '../constants'

// Session scope changes on sign-in, account switch and sign-out. A new tab cannot inherit approvals.
function scoped(documentId: string) {
  const {user, sessionScope} = useAuthStore.getState()
  return [user?.id,sessionScope,documentId].join(':')
}

const key = (documentId: string) => 'knowledge-crosscheck:' + scoped(documentId)

export function loadCrosscheck(documentId: string): CrosscheckKey[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(key(documentId)) ?? '[]')
    return Array.isArray(raw)
      ? raw.filter((k): k is CrosscheckKey => k in CROSSCHECK)
      : []
  } catch {
    return []
  }
}

export function saveCrosscheck(documentId: string, checked: CrosscheckKey[]) {
  try {
    if (checked.length)
      sessionStorage.setItem(key(documentId), JSON.stringify(checked))
    else sessionStorage.removeItem(key(documentId))
  } catch {
    // Storage unavailable: ticks live only in memory
  }
}

/* Set by the review page while every approval blocker is cleared, so the queue can offer approval in
 * one click. Kept per tab like the ticks, because the crosscheck is not stored on the server. */
const readyKey = (documentId: string) => 'knowledge-review-ready:' + scoped(documentId)

export function isReviewReady(documentId: string): boolean {
  try {
    return sessionStorage.getItem(readyKey(documentId)) === '1'
  } catch {
    return false
  }
}

export function saveReviewReady(documentId: string, ready: boolean) {
  try {
    if (ready) sessionStorage.setItem(readyKey(documentId), '1')
    else sessionStorage.removeItem(readyKey(documentId))
  } catch {
    // Storage unavailable: the queue keeps the normal review button
  }
}
