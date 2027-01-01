import { useEffect } from 'react'
import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr'
import { apiClient } from '@/lib/api-client'

type Listener = (kind?: string) => void
const listeners = new Set<Listener>()
let disconnect: (() => void) | undefined

// The public reader and the legal inbox share one anonymous connection per tab.
function connect() {
  let disposed = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  const connection = new HubConnectionBuilder()
    .withUrl((apiClient.defaults.baseURL ?? '') + '/api/v1/users/legal/live')
    .withAutomaticReconnect()
    .configureLogging(LogLevel.Warning)
    .build()
  const notify = (kind?: string) => {
    if (!disposed) for (const listener of listeners) listener(kind)
  }
  const schedule = () => {
    if (!disposed && retry === undefined)
      retry = setTimeout(start, Math.min(30_000, 2000 * 2 ** Math.min(failures++, 4)))
  }
  function start() {
    retry = undefined
    if (disposed) return
    void connection.start().then(() => {
      failures = 0
      notify()
    }, schedule)
  }
  connection.on('publicationChanged', notify)
  connection.onreconnected(() => notify())
  connection.onclose(schedule)
  start()
  return () => {
    disposed = true
    clearTimeout(retry)
    void connection.stop()
  }
}

export function usePublicationUpdates(enabled: boolean, refresh: () => unknown, kind?: string) {
  useEffect(() => {
    if (!import.meta.env.DEV || !enabled) return
    let pending = false
    const flush = () => {
      if (pending && !document.hidden) {
        pending = false
        void refresh()
      }
    }
    const receive: Listener = changed => {
      if (kind && changed && changed !== kind) return
      pending = true
      flush()
    }
    listeners.add(receive)
    document.addEventListener('visibilitychange', flush)
    disconnect ??= connect()
    return () => {
      listeners.delete(receive)
      document.removeEventListener('visibilitychange', flush)
      if (!listeners.size) {
        disconnect?.()
        disconnect = undefined
      }
    }
  }, [enabled, kind, refresh])
}
