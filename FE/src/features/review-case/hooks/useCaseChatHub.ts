import { useCallback, useEffect, useRef, useState } from 'react'
import {
  HubConnectionBuilder,
  HubConnectionState,
  type HubConnection,
} from '@microsoft/signalr'
import { useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/features/auth'
import { getAccessToken } from '@/lib/access-token'
import { getApiBaseUrl, refreshAccessToken } from '@/lib/api-client'
import type { CaseChatMessage } from '../types'
import { appendMessage, caseMessagesKey, caseUnreadKey } from './useCaseChat'

const hubPath = '/api/v1/review-cases/hubs/chat'
type CaseMessageCreated = { reviewCaseId: string; message: CaseChatMessage }
type Activity = {
  reviewCaseId: string
  userId: string
  online: boolean
  typingUntil: string | null
}

/** One authorized conversation; transport connectivity is distinct from the other participant's presence. */
export function useCaseChatHub(caseId: string) {
  const client = useQueryClient()
  const signedIn = useAuthStore((s) => Boolean(s.token))
  const userId = useAuthStore((s) => s.user?.id)
  const hub = useRef<HubConnection | null>(null)
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const lastTyping = useRef(0)
  const [connected, setConnected] = useState(false)
  const [peer, setPeer] = useState<Activity | null>(null)

  const stopTyping = useCallback(() => {
    clearTimeout(idle.current)
    if (
      lastTyping.current &&
      hub.current?.state === HubConnectionState.Connected
    )
      void hub.current.invoke('SetTyping', caseId, false).catch(() => {})
    lastTyping.current = 0
  }, [caseId])
  const notifyTyping = useCallback(
    (hasText: boolean) => {
      if (!hasText) return stopTyping()
      if (hub.current?.state !== HubConnectionState.Connected) return
      const now = Date.now()
      if (now - lastTyping.current > 2000) {
        lastTyping.current = now
        void hub.current.invoke('SetTyping', caseId, true).catch(() => {})
      }
      clearTimeout(idle.current)
      idle.current = setTimeout(stopTyping, 1800)
    },
    [caseId, stopTyping]
  )

  useEffect(() => {
    if (!peer?.typingUntil) return
    const timer = setTimeout(
      () =>
        setPeer((current) =>
          current ? { ...current, typingUntil: null } : current
        ),
      Math.max(0, Date.parse(peer.typingUntil) - Date.now())
    )
    return () => clearTimeout(timer)
  }, [peer?.typingUntil])

  useEffect(() => {
    if (!signedIn || !caseId) return
    let disposed = false
    let retry: ReturnType<typeof setTimeout> | undefined
    setConnected(false)
    setPeer(null)
    const connection = new HubConnectionBuilder()
      .withUrl(`${getApiBaseUrl()}${hubPath}`, {
        accessTokenFactory: () => getAccessToken() ?? refreshAccessToken(),
      })
      .withAutomaticReconnect()
      .build()
    hub.current = connection
    const join = async () => {
      const snapshot = await connection.invoke<Activity>('JoinCase', caseId)
      if (!disposed) {
        setPeer(snapshot)
        setConnected(true)
      }
    }
    connection.on('CaseChatActivity', (activity: Activity) => {
      if (
        !disposed &&
        activity.reviewCaseId === caseId &&
        activity.userId !== userId
      )
        setPeer(activity)
    })
    connection.on(
      'CaseMessageCreated',
      ({ reviewCaseId, message }: CaseMessageCreated) => {
        client.setQueryData<CaseChatMessage[]>(
          caseMessagesKey(reviewCaseId),
          (old) => appendMessage(old, message)
        )
        void client.invalidateQueries({ queryKey: caseUnreadKey })
      }
    )
    const lost = () => {
      if (!disposed) {
        setConnected(false)
        setPeer(null)
      }
    }
    const start = async () => {
      try {
        await connection.start()
        if (disposed) {
          await connection.stop()
          return
        }
        await join()
      } catch {
        lost()
        if (!disposed) {
          await connection.stop()
          clearTimeout(retry)
          retry = setTimeout(() => void start(), 10000)
        }
      }
    }
    connection.onreconnecting(lost)
    connection.onreconnected(() => {
      void client.invalidateQueries({ queryKey: ['private', 'case-messages'] })
      void client.invalidateQueries({ queryKey: caseUnreadKey })
      void join().catch(lost)
    })
    connection.onclose(() => {
      lost()
      if (!disposed) {
        clearTimeout(retry)
        retry = setTimeout(() => void start(), 10000)
      }
    })
    const hide = () => {
      if (document.hidden) stopTyping()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('blur', stopTyping)
    void start()
    return () => {
      disposed = true
      clearTimeout(retry)
      clearTimeout(idle.current)
      lastTyping.current = 0
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('blur', stopTyping)
      hub.current = null
      void connection.stop()
    }
  }, [client, signedIn, userId, caseId, stopTyping])

  return {
    connected,
    online: connected ? (peer?.online ?? null) : null,
    typing:
      connected &&
      Boolean(peer?.typingUntil && Date.parse(peer.typingUntil) > Date.now()),
    notifyTyping,
    stopTyping,
  }
}
