import { useAuthStore } from '@/features/auth/store/authStore'
import { getTopupStatus } from '../api/creditsApi'
import type { Topup } from '../types'

const paymentIds = new Map<string, string>()
const pending = new Map<string, Promise<Topup>>()

useAuthStore.subscribe((current, previous) => {
  if (current.sessionScope !== previous.sessionScope) {
    paymentIds.clear()
    pending.clear()
  }
})

export function forgetPayment(scope: string, paymentId: string) {
  if (paymentIds.get(scope) === paymentId) paymentIds.delete(scope)
}

/** Keep the transaction id during this session; retrieve the checkout from billing when reopening. */
export function openPayment(
  scope: string,
  create: () => Promise<Topup>
): Promise<Topup> {
  const session = useAuthStore.getState().sessionScope
  const active = pending.get(scope)
  if (active) return active
  const task = async () => {
    const id = paymentIds.get(scope)
    const payment = id ? {
      ...await getTopupStatus(id),
      qrCode: '',
      accountNumber: null,
      accountName: null,
      transferNote: null,
    } : await create()
    if (useAuthStore.getState().sessionScope !== session) {
      throw new DOMException('Session changed', 'AbortError')
    }
    paymentIds.set(scope, payment.paymentId)
    return payment
  }
  const work = task().finally(() => {
    if (pending.get(scope) === work) pending.delete(scope)
  })
  pending.set(scope, work)
  return work
}
