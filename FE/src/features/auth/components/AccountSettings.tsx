import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { LogOut, ShieldCheck, UserRound } from 'lucide-react'
import { useTheme } from '@/hooks/useTheme'
import type { ThemePreference } from '@/lib/theme'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { LanguageSwitcher } from '@/components/ui/layout/language-switcher'
import { useAccount, type AccountRole } from '../hooks/useAccount'
import { AvatarUploader } from './AvatarUploader'
import { ChangePasswordForm } from './ChangePasswordForm'
import { LoginHistory } from './LoginHistory'
import { AccountProfileForm } from './AccountProfileForm'

const sectionClass =
  'border-border bg-paper min-w-0 rounded-2xl border p-5 md:p-6'
const headingClass = 'text-fg-strong font-sans text-lg font-semibold'

const ROLE_LABEL = {
  admin: 'accountSettings.roleAdmin',
  knowledge: 'accountSettings.roleKnowledge',
  reviewer: 'accountSettings.roleReviewer',
  expert: 'accountSettings.roleExpert',
  client: 'accountSettings.roleClient',
} as const satisfies Record<AccountRole, string>

/* Stack the label and value on narrow screens. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 py-4 sm:grid-cols-[200px_minmax(0,1fr)] sm:items-center sm:gap-6">
      <p className="text-fg-strong text-sm font-semibold">{label}</p>
      <div className="min-w-0 text-sm">{children}</div>
    </div>
  )
}

/* Account settings are shared across roles inside their respective layouts. */
export function AccountSettings({ role }: { role: AccountRole }) {
  const { t } = useTranslation('auth')
  const account = useAccount(role)
  const { preference, setPreference } = useTheme()
  useEffect(() => {
    document.title = `${t('accountSettings.title')} | Shared Hub`
  }, [t])

  const themeOptions: { value: ThemePreference; label: string }[] = [
    { value: 'system', label: t('accountSettings.themeSystem') },
    { value: 'light', label: t('accountSettings.themeLight') },
    { value: 'dark', label: t('accountSettings.themeDark') },
  ]

  // Clients change language and sign out from the header menu, so their page keeps only profile and password
  const sideCards = role !== 'client'
  const client = role === 'client'
  const knowledge = role === 'knowledge'
  const isAdmin = role === 'admin'
  const cardClass = isAdmin
    ? 'bg-paper border-border-subtle min-w-0 rounded-sm border p-5 shadow-sm md:p-6'
    : knowledge
      ? 'paper min-w-0 p-5 md:p-6'
      : sectionClass
  const titleClass = isAdmin
    ? 'text-fg-strong font-serif text-xl font-semibold'
    : knowledge
      ? 'text-h3'
      : headingClass

  return (
    // Without side cards the title and cards share one narrow column, so they line up
    <div
      className={cn(
        isAdmin
          ? 'min-w-0'
          : sideCards
            ? 'mx-auto max-w-6xl'
            : 'w-full min-w-0',
        client &&
          '[&_input]:border-border-subtle [&_input:focus]:border-accent [&_input:focus-visible]:ring-accent/20 [&_button.btn]:min-h-11 [&_input]:h-12 [&_input:focus]:outline-none [&_input:focus-visible]:ring-2',
        knowledge &&
          '[&_input]:border-border-subtle [&_input:focus]:border-fg-muted [&_input:focus-visible]:border-fg-muted [&_button[role=combobox]]:border-border-subtle w-full max-w-none [&_button.btn]:min-h-11 [&_input]:h-12'
      )}
    >
      <header
        className={cn(
          'mb-6 flex items-center gap-2',
          isAdmin && 'gap-3 md:mb-8'
        )}
      >
        <h1
          className={
            isAdmin
              ? 'text-h1 text-fg-strong'
              : knowledge
                ? 'text-h1'
                : client
                  ? 'text-fg-strong font-sans text-3xl font-semibold tracking-tight'
                  : 'text-fg-strong font-sans text-2xl font-semibold tracking-tight'
          }
        >
          {t('accountSettings.title')}
        </h1>
        <HelpTip label={t('accountSettings.title')}>
          {t('accountSettings.description')}
        </HelpTip>
      </header>

      <div
        className={
          sideCards
            ? isAdmin
              ? 'grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start'
              : knowledge
                ? 'grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]'
                : 'grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] lg:items-start'
            : ''
        }
      >
        <div
          className={
            client
              ? 'grid min-w-0 gap-5 xl:grid-cols-2 xl:items-start'
              : 'min-w-0 space-y-5'
          }
        >
          <section className={cardClass} aria-labelledby="account-profile">
            <div className="flex items-center gap-3">
              {client && (
                <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-xl">
                  <UserRound size={20} aria-hidden="true" />
                </span>
              )}
              <h2 id="account-profile" className={titleClass}>
                {t('accountSettings.profile')}
              </h2>
            </div>
            {/* Who the account is, next to its picture: name, email and role on one block */}
            <div className="border-border-subtle mt-4 border-b pb-5">
              <AvatarUploader
                client={client}
                name={account.name}
                avatarUrl={account.avatarUrl}
                onChange={account.saveAvatar}
              >
                <p className="text-fg-strong truncate text-base font-semibold">
                  {account.name}
                </p>
                {/* A div, not a p: the HelpTip renders a details element, which a p cannot hold */}
                <div className="text-fg-muted mt-0.5 flex min-w-0 items-center gap-1.5 text-sm">
                  <span className="truncate">{account.email}</span>
                  <HelpTip label={t('accountSettings.readOnlyTitle')}>
                    {t('accountSettings.readOnlyBody')}
                  </HelpTip>
                </div>
                <span className="bg-accent-soft text-accent-text rounded-control mt-1.5 inline-flex px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap">
                  {t(ROLE_LABEL[role])}
                </span>
              </AvatarUploader>
            </div>
            {account.isDemo ? (
              <Row label={t('accountSettings.fullName')}>
                {account.name}
                <span className="text-warning text-caption ml-2">
                  · {t('accountSettings.demo')}
                </span>
              </Row>
            ) : (
              <AccountProfileForm client={client} />
            )}
          </section>

          <section className={cardClass} aria-labelledby="account-security">
            <div className="flex items-center gap-2">
              {client && (
                <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-xl">
                  <ShieldCheck size={20} aria-hidden="true" />
                </span>
              )}
              <h2 id="account-security" className={titleClass}>
                {t('changePassword.title')}
              </h2>
              <HelpTip label={t('changePassword.title')}>
                {t('changePassword.description')}
              </HelpTip>
            </div>
            <ChangePasswordForm client={client} />
          </section>

          <LoginHistory className={cardClass} titleClass={titleClass} accentEmpty={isAdmin || role === 'reviewer'} />
        </div>

        {sideCards && (
          <div className="min-w-0 space-y-5">
            <section
              className={cardClass}
              aria-labelledby="account-preferences"
            >
              <div className="flex items-center gap-2">
                <h2 id="account-preferences" className={titleClass}>
                  {t('accountSettings.preferences')}
                </h2>
                <HelpTip label={t('accountSettings.preferences')}>
                  {t('accountSettings.preferencesHint')}
                </HelpTip>
              </div>
              {/* Preferences wrap when the side column has limited width. */}
              <div className="divide-border-subtle mt-2 divide-y [&>div]:flex [&>div]:flex-wrap [&>div]:items-center [&>div]:justify-between [&>div]:gap-3">
                <Row label={t('accountSettings.language')}>
                  <LanguageSwitcher />
                </Row>
                <Row label={t('accountSettings.theme')}>
                  <CustomSelect
                    label={t('accountSettings.theme')}
                    value={preference}
                    options={themeOptions}
                    onChange={setPreference}
                    className="relative text-sm [&>span]:sr-only"
                    // Match the language control width.
                    triggerClassName="!w-36"
                    menuClassName="!w-44 !rounded-xl !p-1.5"
                    floating
                  />
                </Row>
              </div>
            </section>

            {account.logout && (
              <section className={cardClass} aria-labelledby="account-session">
                <div className="flex items-center gap-2">
                  <h2 id="account-session" className={titleClass}>
                    {t('accountSettings.session')}
                  </h2>
                  <HelpTip label={t('accountSettings.session')}>
                    {t('accountSettings.sessionHint')}
                  </HelpTip>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={account.logout}
                    className={cn(
                      'btn btn-press btn-secondary',
                      knowledge &&
                        'bg-danger-soft text-danger hover:bg-danger-soft/80 w-full border-transparent'
                    )}
                  >
                    <LogOut size={16} aria-hidden="true" />
                    {t('accountSettings.signOut')}
                  </button>
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
