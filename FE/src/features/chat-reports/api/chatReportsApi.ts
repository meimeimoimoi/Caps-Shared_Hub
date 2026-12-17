import { api } from '@/lib/api-client'
import type { ChatReportDetail, ChatReportSummary } from '../types'

const BASE = '/api/v1/admin/chat-reports'

interface Envelope<T> {
  success: boolean
  data: T
}

/** Open reports newest first, or the resolved ones; reason narrows to one reason (OTHER included) */
export async function getChatReports(
  resolved: boolean,
  reason: string,
  signal?: AbortSignal
): Promise<ChatReportSummary[]> {
  const res = await api.get<Envelope<ChatReportSummary[]>>(BASE, {
    params: { resolved, reason: reason || undefined },
    signal,
  })
  return res.data
}

export async function getChatReport(
  id: string,
  signal?: AbortSignal
): Promise<ChatReportDetail> {
  const res = await api.get<Envelope<ChatReportDetail>>(
    `${BASE}/${encodeURIComponent(id)}`,
    { signal }
  )
  return res.data
}

export async function resolveChatReport(
  id: string,
  status: 'CONFIRMED' | 'NOT_AN_ERROR',
  reply: string
): Promise<ChatReportDetail> {
  const res = await api.post<Envelope<ChatReportDetail>>(
    `${BASE}/${encodeURIComponent(id)}/resolve`,
    { status, reply: reply.trim() || null }
  )
  return res.data
}
