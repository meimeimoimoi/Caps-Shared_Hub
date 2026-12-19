import { api } from '@/lib/api-client'
import type { TypeOffer } from '@/features/marketplace/types'
import type { MyService } from './model'

interface Envelope<T> {
  success: boolean
  data: T
  message?: string
}

const BASE = '/api/v1/experts/me/services'

/** Every service open for pricing with its platform fee, limits and the expert's price, if any */
export async function getMyServices(signal?: AbortSignal) {
  const res = await api.get<Envelope<MyService[]>>(BASE, { signal })
  return res.data
}

/** Takes a document type at its price (required to take it), or stops taking it; applies to new requests */
export async function saveDocumentType(
  serviceCode: string,
  documentType: string,
  body: { fee: number | null; accepting: boolean }
) {
  const res = await api.put<Envelope<TypeOffer>>(
    `${BASE}/${encodeURIComponent(serviceCode)}/types/${encodeURIComponent(documentType)}`,
    body
  )
  return res.data
}

/** One saved document type choice; a null fee means no price (not taken) */
export interface TypeChange {
  documentType: string
  oldFee: number | null
  newFee: number | null
  oldAccepting: boolean
  newAccepting: boolean
  changedAt: string
}

/** Every document type choice the expert saved for the service, most recent first */
export async function getDocumentTypeHistory(
  serviceCode: string,
  signal?: AbortSignal
) {
  const res = await api.get<Envelope<TypeChange[]>>(
    `${BASE}/${encodeURIComponent(serviceCode)}/types/history`,
    { signal }
  )
  return res.data
}
