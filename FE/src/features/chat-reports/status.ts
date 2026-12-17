import type { ChatReportStatus } from './types'

export const statusTone = (status: ChatReportStatus) =>
  status === 'OPEN' ? 'warning' : status === 'CONFIRMED' ? 'danger' : 'success'
