import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/* Way back to the home page on the sign-in and sign-up pages, styled like the language toggle pill
 * in the opposite corner so the page does not depend on the browser's back button. */
export function AuthHomeLink() {
  const { t } = useTranslation('auth')
  return (
    <Link
      to="/"
      className="fixed top-[max(1rem,env(safe-area-inset-top))] left-[max(1rem,env(safe-area-inset-left))] z-50 inline-flex min-h-[2.35rem] items-center gap-2 rounded-full border border-white/10 bg-black/25 py-1 pr-4 pl-3 text-[13px] font-medium text-white/70 backdrop-blur-md transition-colors hover:border-white/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
    >
      <ArrowLeft size={15} aria-hidden="true" className="flex-none" />
      {t('social.home')}
    </Link>
  )
}

export default AuthHomeLink
