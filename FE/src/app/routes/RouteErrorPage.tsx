import { useEffect, useState } from 'react'
import { isRouteErrorResponse, useRouteError } from 'react-router-dom'
import { LayoutDashboard, FileWarning, RefreshCw, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitcher } from '@/components/ui/layout/language-switcher'
import { BrandLogo } from '@/components/ui/display/brand-logo'
import { Button } from '@/components/ui/actions/button'
import './route-error.css'

/** Eagerly loaded so a failed page chunk can still show recovery controls. */
export function RouteErrorPage() {
  const error = useRouteError()
  const { t } = useTranslation('common')
  const [offline, setOffline] = useState(!navigator.onLine)
  const [reloading, setReloading] = useState(false)
  const missing = isRouteErrorResponse(error) && error.status === 404
  const title = offline
    ? t('routeError.offlineTitle')
    : missing
      ? t('notFound.title')
      : t('routeError.title')

  useEffect(() => {
    document.title = title + ' | Shared Hub'
  }, [title])

  useEffect(() => {
    const update = () => setOffline(!navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  const reload = () => {
    setReloading(true)
    // A document reload also clears React.lazy's cached rejected import.
    window.location.reload()
  }

  const SymbolIcon = offline ? WifiOff : FileWarning

  return (
    <div className="route-error-page font-sans">
      <header className="route-error-header">
        <a href="/dashboard" aria-label={t('notFound.dashboardLabel')}>
          <BrandLogo className="h-8 w-[130px] sm:h-10 sm:w-[180px]" />
        </a>
        <LanguageSwitcher />
      </header>
      <main className="route-error-main" aria-labelledby="route-error-title">
        <section className="paper w-full max-w-[34rem] px-5 py-8 text-center shadow-none sm:p-10">
          <div className="bg-accent-soft text-accent-text mx-auto grid size-14 place-items-center rounded-2xl">
            <SymbolIcon size={28} aria-hidden />
          </div>
          <h1 id="route-error-title" className="mt-5 font-sans text-2xl leading-tight font-semibold text-balance sm:text-[1.75rem]">
            {title}
          </h1>
          <p className="text-fg-muted mx-auto mt-3 max-w-[42ch] text-base leading-6 text-pretty">
            {offline
              ? t('routeError.offlineHelp')
              : missing
                ? t('notFound.description')
                : t('routeError.help')}
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
            <Button
              type="button"
              className="h-11 rounded-control px-5 text-base font-semibold"
              onClick={reload}
              disabled={reloading}
              aria-busy={reloading}
            >
              <RefreshCw size={17} className={reloading ? 'motion-safe:animate-spin' : undefined} aria-hidden />
              {reloading ? t('routeError.reloading') : t('routeError.reload')}
            </Button>
            <a className="btn btn-secondary action-hover min-h-11 gap-2 no-underline" href="/dashboard">
              <LayoutDashboard size={17} aria-hidden />
              {t('actions.dashboard')}
            </a>
          </div>
        </section>
      </main>
    </div>
  )
}
