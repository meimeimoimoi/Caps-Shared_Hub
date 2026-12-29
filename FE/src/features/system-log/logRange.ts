export type LogRange = { from?: string; to?: string }

export function logRange(form: HTMLFormElement): LogRange {
  const data = new FormData(form)
  const from = String(data.get('from') || '')
  const to = String(data.get('to') || '')
  return {
    from: from ? new Date(from).toISOString() : undefined,
    to: to ? new Date(to).toISOString() : undefined,
  }
}
