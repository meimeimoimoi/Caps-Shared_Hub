import * as React from 'react'
import { ThemeProvider } from './ThemeProvider'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '@/lib/query-client'
import { useAuthStore } from '@/features/auth'
import { useStaffState } from '@/features/auth/hooks/useStaffState'
import { hasAnyPermission, Permission, staffHomePath } from '@/features/auth/utils/permissions'
import { NotificationStream } from '@/features/notifications'
import { SESSION_EXPIRED_EVENT, SESSION_REFRESHED_EVENT } from '@/lib/session-events'
import { toUser, type BackendMe } from '@/features/auth/api/authApi'
import { refreshAccessToken } from '@/lib/api-client'
import { I18nextProvider } from 'react-i18next'
import { i18n, subscribeLanguageStorage } from '@/lib/i18n'

interface AppProviderProps {
  children: React.ReactNode
}

function SessionNotifications() {
  const user = useAuthStore((s) => s.user)
  const staff = !!user && !!staffHomePath(user)
  const state = useStaffState(staff)
  const knowledge = hasAnyPermission(user, [Permission.KnowledgeManage])
  return !staff || state.data === 'VERIFIED' || state.data === 'DISABLED' || state.data === 'UNCONFIGURED' ? <NotificationStream knowledge={knowledge} /> : null
}

export function AppProvider({ children }: AppProviderProps) {
  const [restoringSession, setRestoringSession] = React.useState(true)
  React.useEffect(subscribeLanguageStorage, [])
  React.useEffect(() => {
    // A frozen tab can miss a session change. Hide cached views until a fresh bootstrap.
    const hideCachedView = (event: PageTransitionEvent) => {
      if (event.persisted) document.documentElement.style.display = 'none'
    }
    const restoreCachedView = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      hideCachedView(event)
      window.location.reload()
    }
    window.addEventListener('pagehide', hideCachedView)
    window.addEventListener('pageshow', restoreCachedView)
    return () => {
      window.removeEventListener('pagehide', hideCachedView)
      window.removeEventListener('pageshow', restoreCachedView)
    }
  }, [])
  React.useEffect(() => {
    const expire = () => useAuthStore.getState().clearSession()
    // Apply the account returned by the refresh cookie.
    const renew = (event: Event) => {
      const { accessToken, user } = (event as CustomEvent<{ accessToken: string; user: BackendMe }>).detail
      useAuthStore.getState().renewSession(toUser(user), accessToken)
    }
    // Other tabs follow sign-in, refresh and sign-out through the store's BroadcastChannel
    window.addEventListener(SESSION_EXPIRED_EVENT, expire)
    window.addEventListener(SESSION_REFRESHED_EVENT, renew)
    return () => {
      window.removeEventListener(SESSION_EXPIRED_EVENT, expire)
      window.removeEventListener(SESSION_REFRESHED_EVENT, renew)
    }
  }, [])
  React.useEffect(() => {
    let cancelled = false
    refreshAccessToken()
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setRestoringSession(false)
      })
    return () => { cancelled = true }
  }, [])
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          {!restoringSession && <SessionNotifications />}
          <div className="bg-desk-2 text-fg min-h-screen antialiased">
            {!restoringSession && children}
          </div>
        </QueryClientProvider>
      </ThemeProvider>
    </I18nextProvider>
  )
}
