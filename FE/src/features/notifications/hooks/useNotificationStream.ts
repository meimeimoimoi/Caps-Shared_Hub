import { useEffect } from 'react'
import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr'
import { useQueryClient, type Query } from '@tanstack/react-query'
import { apiClient, refreshAccessToken } from '@/lib/api-client'
import { getAccessToken } from '@/lib/access-token'
import { useAuthStore } from '@/features/auth'

const HUB_PATH = '/api/v1/notifications/hub'

// Only use exp to schedule renewal. The server still validates every token.
async function hubToken() {
  const token = getAccessToken()
  if (token) {
    try {
      const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
      const { exp } = JSON.parse(atob(payload))
      if (Number.isFinite(exp) && exp * 1000 > Date.now() + 5000) return token
    } catch {
      return token
    }
  }
  return refreshAccessToken(token)
}

// Server data a notification can change: the bell itself and the expert pages it links to
const notificationParts = [
  'notifications',
  'expert-application',
  'qualifications',
  'expert-context',
  'review-cases',
  'expert-dashboard',
]

// Query key parts each topic of RealtimeChangedEvent refetches (BE: <Service>RealtimeTopics)
const topicParts: Record<string, string[]> = {
  'accounts.directory': ['users'],
  'accounts.closure': ['closure-inbox'],
  'expert.identity': ['identity-review'],
  // No 'billing.bank-review': each read of the review list asks staff for a passkey, so a change elsewhere must
  // not reload it on its own; the reviewing page updates its rows and staff press refresh for new accounts
  'billing.escrows': ['escrows', 'payouts'],
  'billing.stats': ['billing', 'revenue', 'revenue-summary'],
  'billing.credits': ['credits'],
  'billing.payment': ['credits', 'review-cases'],
  'billing.bank-account': ['bank-accounts'],
  'billing.payout': ['payouts', 'expert-dashboard', 'review-cases'],
  'workflow.unread': ['case-unread'],
  'workflow.case': ['review-cases', 'expert-dashboard'],
  'workflow.chat-reports': ['chat-reports'],
  'expert.excuses': ['excuse-requests'],
  'workflow.disputes': ['disputes', 'dispute', 'staff-dispute-files', 'evidence'],
  'workflow.claims': ['claims'],
  'workflow.reports': ['reports'],
  'notifications.read': ['notifications'],
  'privacy.announcement': ['policy-notices'],
  'privacy.erasure': ['privacy-operations', 'document-erasure', 'erasure-review'],
  'privacy.policy': ['local-privacy'],
  'privacy.retention': ['retention-notices'],
  'legal.accepted': ['legal-notices', 'legal'],
  'legal.documents': ['legal-library', 'legal-history'],
  'legal.receipts': ['legal.receipts'],
  'legal.experts': ['legal.experts'],
  'legal.review-cases': ['legal.review-cases'],
  'workflow.templates': ['templates','template-approvals','published-checklists','notifications'],
  'expert.applications': [
    'review-preview',
    'queue',
    'expert-application',
    'identity-review',
    'qualifications',
    'expert-context',
    'applications',
    'application',
    'experts',
  ],
  'expert.qualifications': [
    'review-preview',
    'queue',
    'qualifications',
    'qualification',
    'expert-context',
    'experts',
    'expert-fields',
    'expert-bio',
  ],
  'expert.pricing': [
    'expert-pricing',
    'expert-services',
    'platform-fees',
    'pricing',
    'expert-context',
  ],
}

const matching = (parts: string[]) => (query: Query) =>
  query.queryKey.some((part) => parts.includes(part as string))

// Only resync data covered by this hub after a connection gap.
const streamParts = [...new Set([...notificationParts, ...Object.values(topicParts).flat()])]

// Keep retries independent so a crawl outage cannot interrupt the personal inbox.
function connect(path: string, subscribe: (hub: ReturnType<HubConnectionBuilder['build']>) => void,
  sync: (first: boolean) => void) {
  let disposed = false
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let failures = 0
  let connectedBefore = false
  const connection = new HubConnectionBuilder()
    .withUrl(`${apiClient.defaults.baseURL ?? ''}${path}`, { accessTokenFactory: hubToken })
    .withAutomaticReconnect()
    .configureLogging(LogLevel.Warning)
    .build()
  subscribe(connection)
  connection.onreconnected(() => { if (!disposed) sync(false) })
  const scheduleRetry = () => {
    if (disposed || retryTimer !== undefined) return
    const delay = Math.min(1000 * 2 ** Math.min(failures++, 5), 30_000)
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      void start()
    }, delay)
  }
  const start = async () => {
    try {
      await connection.start()
    } catch {
      scheduleRetry()
      return
    }
    if (disposed) return
    sync(!connectedBefore && !failures)
    connectedBefore = true
    failures = 0
  }
  connection.onclose(scheduleRetry)
  void start()
  return () => {
    disposed = true
    clearTimeout(retryTimer)
    void connection.stop()
  }
}

export function useNotificationStream(knowledge = false) {
  const client = useQueryClient()
  const userId = useAuthStore((s) => (s.token ? s.user?.id : undefined))

  useEffect(() => {
    if (!userId) return
    let disposed = false
    const pending = new Set<string>()
    let batch: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      batch = undefined
      if (disposed || document.hidden || !pending.size) return
      const predicate = matching([...pending])
      pending.clear()
      void client.invalidateQueries({ predicate })
    }
    const queue = (parts: string[]) => {
      if (disposed) return
      for (const part of parts) pending.add(part)
      if (!document.hidden && batch === undefined) batch = setTimeout(flush, 350)
    }
    const onVisibility = () => {
      if (!document.hidden && pending.size) queue([])
    }
    document.addEventListener('visibilitychange', onVisibility)
    const stopInbox = connect(HUB_PATH, hub => {
      hub.on('notificationCreated', () => queue(notificationParts))
      hub.on('changed', (change: { topic?: unknown }) => {
        const topic = change?.topic
        if (typeof topic === 'string' && Object.hasOwn(topicParts, topic)) queue(topicParts[topic])
      })
    }, first => {
      if (!first) return queue(streamParts)
      // Cover reads started before the handshake, including requests still in flight.
      const predicate = matching(streamParts)
      for (const query of client.getQueryCache().getAll()) {
        if (query.isActive() && predicate(query))
          queue(query.queryKey.filter((part): part is string => typeof part === 'string' && streamParts.includes(part)))
      }
    })
    const stopCrawl = knowledge ? connect('/api/v1/knowledge/hubs/crawl-jobs', hub => {
      hub.on('CrawlJobUpdated', (job: { status?: string }) => {
        // Refetch authorized data instead of trusting a delayed progress payload.
        queue(job?.status === 'RUNNING' ? ['sources'] : ['knowledge-admin'])
      })
    }, () => queue(['knowledge-admin'])) : undefined
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisibility)
      clearTimeout(batch)
      stopInbox()
      stopCrawl?.()
    }
  }, [client, userId, knowledge])
}

/** Mounted once under the QueryClientProvider so every signed-in area (expert, reviewer, admin) listens. */
export function NotificationStream({ knowledge = false }: { knowledge?: boolean }) {
  useNotificationStream(knowledge)
  return null
}
