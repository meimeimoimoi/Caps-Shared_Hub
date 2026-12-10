import { useAuthStore } from '@/features/auth/store/authStore'
import type { Topup } from '../types'

// This is a UX recovery record, never proof that a payment succeeded.
const PREFIX = 'caps-payment:'
const RETENTION = 24 * 60 * 60 * 1000
const memory = new Map<string, { payment: Topup; savedAt: number }>()
const pending = new Map<string, Promise<Topup>>()
const keyFor = (scope: string) =>
  `${PREFIX}${useAuthStore.getState().user?.id ?? 'anonymous'}:${scope}`

function read(key: string): Topup | null {
  try {
    const raw = localStorage.getItem(key)
    const value = raw ? JSON.parse(raw) : memory.get(key)
    if (
      !value ||
      !Number.isFinite(value.savedAt) ||
      Date.now() - value.savedAt > RETENTION
    )
      return null
    const p = value.payment as Topup
    return typeof p?.paymentId === 'string' &&
      typeof p.qrCode === 'string' &&
      Number.isFinite(p.amount) &&
      Number.isFinite(Date.parse(p.expiresAt)) &&
      typeof p.checkoutUrl === 'string' &&
      /^https:\/\//.test(p.checkoutUrl)
      ? p
      : null
  } catch {
    return memory.get(key)?.payment ?? null
  }
}

export const recoverPayment = (scope: string) => read(keyFor(scope))
export function forgetPayment(scope: string, paymentId: string) {
  const key = keyFor(scope)
  if (read(key)?.paymentId !== paymentId) return
  memory.delete(key)
  try {
    localStorage.removeItem(key)
  } catch {
    /* Storage may be unavailable. */
  }
}

/** Reopen the same link; serialize creation across mounts and same-origin tabs where Web Locks exist. */
export function openPayment(
  scope: string,
  create: () => Promise<Topup>
): Promise<Topup> {
  const key = keyFor(scope)
  const active = pending.get(key)
  if (active) return active
  const task = async () => {
    const existing = read(key)
    if (existing) return existing
    const payment = await create()
    const record = { payment, savedAt: Date.now() }
    memory.set(key, record)
    try {
      localStorage.setItem(key, JSON.stringify(record))
      memory.delete(key)
    } catch {
      /* Memory still protects this tab. */
    }
    return payment
  }
  const work = (
    navigator.locks ? navigator.locks.request(key, task) : task()
  ).finally(() => pending.delete(key))
  pending.set(key, work)
  return work
}

/** Redirect parameters only locate a known record; the status still comes from billing. */
export function paymentReturn(
  orderCode: string
): { scope: string; payment: Topup } | null {
  const prefix = keyFor('')
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(prefix)) continue
      const payment = read(key)
      if (payment && String(payment.orderCode) === orderCode)
        return { scope: key.slice(prefix.length), payment }
    }
  } catch {
    /* Do not infer a successful payment when recovery is unavailable. */
  }
  return null
}
