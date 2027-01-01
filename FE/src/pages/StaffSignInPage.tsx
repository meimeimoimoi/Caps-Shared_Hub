import { useState } from 'react'
import { AuthBrandHeader } from '@/components/auth/AuthBrandHeader'
import {
  CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
} from '@/components/auth/EmailLoginForm'
import { cn } from '@/lib/utils'
import { Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { VideoBackground } from '@/components/auth/VideoBackground'
import { LanguageToggle } from '@/components/ui/layout/language-toggle'
import { StaffPasskeyPanel } from '@/features/auth/components/StaffPasskeyPanel'
import { hasAnyPermission, Permission } from '@/features/auth'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useStaffState } from '@/features/auth/hooks/useStaffState'
import { staffHomePath } from '@/features/auth/utils/permissions'
import { safeReturnPath } from '@/features/auth/utils/returnPath'
import { usePageTitle } from '@/hooks/usePageTitle'

export default function StaffSignInPage() {
  const { t } = useTranslation(['admin', 'common'])
  const { user, isAuthenticated, logout, error } = useAuth()
  const { state } = useLocation()
  const home = user && staffHomePath(user)
  const verification = useStaffState(!!home && isAuthenticated, true)
  const [backupMode, setBackupMode] = useState(false)
  const title =
    verification.data === 'ENROLL'
      ? t('staffVerification.firstTime')
      : verification.data === 'RECOVER' || backupMode
        ? t('staffVerification.recovery')
        : t('staffVerification.title')
  usePageTitle(title)
  if (!user || !isAuthenticated)
    return <Navigate replace to="/login" state={state} />
  if (!home) return <Navigate replace to="/" />
  if (
    verification.data === 'DISABLED' || verification.data === 'UNCONFIGURED' ||
    verification.data === 'VERIFIED'
  ) {
    return (
      <Navigate
        replace
        to={safeReturnPath(state?.from, home)}
        state={state?.fromState}
      />
    )
  }

  return (
    <main className="login-material relative isolate flex min-h-svh items-center justify-center bg-[var(--ui-login-canvas)] px-4 pt-20 pb-8 sm:py-16">
      <VideoBackground />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-black/30"
      />
      <div className="absolute top-5 right-5 z-10">
        <LanguageToggle />
      </div>
      <section
        className={cn(CARD_CLASS, 'max-w-[500px] py-8 text-white sm:px-9')}
      >
        <AuthBrandHeader title={title} />
        <p className="-mt-3 mb-6 text-center text-sm wrap-anywhere text-white/75">
          {user.email}
        </p>
        {verification.isPending ? (
          <p role="status" className="text-center">
            {t('staffVerification.verifying')}
          </p>
        ) : (
          <StaffPasskeyPanel
            signIn
            onBackupMode={setBackupMode}
            systemAdmin={hasAnyPermission(user, [Permission.UserManage])}
          />
        )}
        {error && (
          <p className="text-center text-red-200" role="alert">
            {error}
          </p>
        )}
        <button
          className={
            backupMode
              ? 'mx-auto mt-4 block text-sm text-white/75 hover:text-white hover:underline'
              : cn(SECONDARY_BUTTON_CLASS, 'mt-5')
          }
          onClick={() => void logout()}
        >
          {t('common:actions.signOut')}
        </button>
      </section>
    </main>
  )
}
