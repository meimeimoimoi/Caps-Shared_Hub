import { HomeBackToTop } from './HomeBackToTop'
import { PublicFooter } from '@/components/ui/layout/public-footer'
import { HomeHero } from './HomeHero'
import { useWorkspaceHome } from '@/features/auth/hooks/useWorkspaceHome'
import { PublicNavigation } from '@/components/ui/layout/public-navigation'
import { FinalSection } from './FinalSection'
import { FaqSection } from './FaqSection'
import { EscrowSection } from './EscrowSection'
import { VerificationSection } from './VerificationSection'
import { ProductsSection } from './ProductsSection'
import { ProcessSection } from './ProcessSection'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/lib/api-client'
import { Toast } from '@/components/ui/feedback/toast'
import { errorToast } from '@/components/ui/feedback/toast-content'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useHomeMotion } from '../hooks/useHomeMotion'
import '@/styles/public-site.css'
export function HomeLanding() {
  const { t } = useTranslation('home')
  const workspace = useWorkspaceHome()
  const root = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const health = useQuery({ queryKey: ['gateway-health'], queryFn: () => api.get('/healthz') })
  const [dismissed, setDismissed] = useState(false)
  // No HTTP status means the gateway never answered (down or unreachable), not a business error
  const serverDown =
    health.error instanceof ApiError && health.error.status === undefined && !dismissed
  useEffect(() => {
    const previous = document.title
    document.title = t('meta.title')
    return () => {
      document.title = previous
    }
  }, [t])
  useHomeMotion(root, t)
  function askAi(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = event.currentTarget.querySelector('input')
    navigate('/ai-assistant', {
      state: { homepageQuestion: input?.value.trim() ?? '' },
    })
  }
  return (
    <div id="shub-home" ref={root}>
      <a className="skip" href="#main">
        {t('skip')}
      </a>
      <div className="env" aria-hidden="true"></div>
      <PublicNavigation appHref={workspace.appHref} customerLinks={workspace.customer} />
      <HomeHero onAskAi={askAi} />

      <main id="main" tabIndex={-1}>
        <ProcessSection />
        <ProductsSection />
        <VerificationSection />
        <EscrowSection />
        <FaqSection />
        <FinalSection />
      </main>
      <PublicFooter />
      <HomeBackToTop />
      {serverDown && (
        <Toast message={errorToast(t('serverDown'))} onDone={() => setDismissed(true)} />
      )}
    </div>
  )
}
