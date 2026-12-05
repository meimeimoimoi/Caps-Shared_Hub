import { api } from '@/lib/api-client'
import type { MyPayoutPage } from '../types'

const BASE = '/api/v1/billing/payouts'
export const MY_PAYOUT_PAGE_SIZE = 10

interface Envelope<T> {
  success: boolean
  data: T
  message?: string
}

/** The signed-in user's payouts, newest first, with paid and unsent totals */
export async function getMyPayouts(
  page: number,
  signal?: AbortSignal
): Promise<MyPayoutPage> {
  const res = await api.get<Envelope<MyPayoutPage>>(BASE, {
    params: { page, pageSize: MY_PAYOUT_PAGE_SIZE },
    signal,
  })
  return res.data
}
