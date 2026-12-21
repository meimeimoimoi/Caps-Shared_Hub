import { useAuthStore } from '@/features/auth/store/authStore'
import { findActiveCheckout, getTopupStatus } from '../api/creditsApi'
import type { Topup } from '../types'

const pending = new Map<string, Promise<Topup>>()
const active = new Map<string, string>()

useAuthStore.subscribe((current, previous) => {
  if (current.sessionScope !== previous.sessionScope) {
    pending.clear()
    active.clear()
  }
})

export function forgetPayment(scope: string, paymentId: string) {
  for (const [key, id] of active) {
    if (key.startsWith(scope + '/') && id === paymentId) active.delete(key)
  }
}

/** Cross-tab locking protects lookup and creation together; only Billing can authorize reopening. */
export function openPayment(scope: string, create: () => Promise<Topup>, amount?: number): Promise<Topup> {
  const { sessionScope, user } = useAuthStore.getState()
  const key = scope + '/' + (amount ?? '')
  const running = pending.get(key)
  if (running) return running
  function check() {
    if (!user || useAuthStore.getState().sessionScope !== sessionScope) {
      throw new DOMException('Session changed', 'AbortError')
    }
  }
  const task = async () => {
    check()
    const id = active.get(key) ?? await findActiveCheckout(scope, amount)
    check()
    if (id) {
      const status = await getTopupStatus(id)
      check()
      if (status.paymentId !== id || (amount !== undefined && amount !== status.amount)) {
        throw new Error('Payment reference mismatch')
      }
      active.set(key, id)
      return { ...status, qrCode: '', accountNumber: null, accountName: null, transferNote: null }
    }
    const payment = await create()
    check()
    active.set(key, payment.paymentId)
    return payment
  }
  const locked = navigator.locks
    ? navigator.locks.request('caps-checkout/' + user?.id + '/' + key, task)
    : task()
  const work = locked.finally(() => {
    if (pending.get(key) === work) pending.delete(key)
  })
  pending.set(key, work)
  return work
}
