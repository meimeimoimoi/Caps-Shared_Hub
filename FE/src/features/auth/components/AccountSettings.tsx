import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { LogOut } from 'lucide-react'
import { useTheme } from '@/hooks/useTheme'
import type { ThemePreference } from '@/lib/theme'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { LanguageSwitcher } from '@/components/ui/layout/language-switcher'
import { useAccount, type AccountRole } from '../hooks/useAccount'
import { AvatarUploader } from './AvatarUploader'
import { ChangePasswordForm } from './ChangePasswordForm'
import { AccountProfileForm } from './AccountProfileForm'

const sectionClass =
  'border-border bg-paper min-w-0 rounded-xl border p-5 md:p-6'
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

  return (
    // Without side cards the title and cards share one narrow column, so they line up
    <div className={sideCards ? 'mx-auto max-w-6xl' : 'mx-auto max-w-3xl'}>
      <header className="mb-6 flex items-center gap-2">
        <h1 className="text-fg-strong font-sans text-2xl font-semibold tracking-tight">
          {t('accountSettings.title')}
        </h1>
        <HelpTip label={t('accountSettings.title')}>
          {t('accountSettings.description')}
        </HelpTip>
      </header>

      <div
        className={
          sideCards
            ? 'grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] lg:items-start'
            : ''
        }
      >
        <div className="min-w-0 space-y-5">
          <section className={sectionClass} aria-labelledby="account-profile">
            <h2 id="account-profile" className={headingClass}>
              {t('accountSettings.profile')}
            </h2>
            {/* Who the account is, next to its picture: name, email and role on one block */}
            <div className="border-border-subtle mt-4 border-b pb-5">
              <AvatarUploader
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
                <span className="bg-accent-soft text-accent-text mt-1.5 inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold">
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
              <AccountProfileForm />
            )}
          </section>

          <section className={sectionClass} aria-labelledby="account-security">
            <div className="flex items-center gap-2">
              <h2 id="account-security" className={headingClass}>
                {t('changePassword.title')}
              </h2>
              <HelpTip label={t('changePassword.title')}>
                {t('changePassword.description')}
              </HelpTip>
            </div>
            <ChangePasswordForm />
          </section>
        </div>

        {sideCards && (
          <div className="min-w-0 space-y-5">
            <section
              className={sectionClass}
              aria-labelledby="account-preferences"
            >
              <div className="flex items-center gap-2">
                <h2 id="account-preferences" className={headingClass}>
                  {t('accountSettings.preferences')}
                </h2>
                <HelpTip label={t('accountSettings.preferences')}>
                  {t('accountSettings.preferencesHint')}
                </HelpTip>
              </div>
              {/* Cột hẹp: nhãn trái, ô chọn phải, tự xuống dòng khi không đủ chỗ */}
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
                    // Cùng độ rộng ô Ngôn ngữ (LanguageSwitcher dùng !w-36) cho thẳng hàng
                    triggerClassName="!w-36"
                    menuClassName="!w-44 !rounded-xl !p-1.5"
                  />
                </Row>
              </div>
            </section>

            {account.logout && (
              <section
                className={sectionClass}
                aria-labelledby="account-session"
              >
                <h2 id="account-session" className={headingClass}>
                  {t('accountSettings.session')}
                </h2>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
                  <p className="text-fg-muted text-sm">
                    {t('accountSettings.sessionHint')}
                  </p>
                  <button
                    type="button"
                    onClick={account.logout}
                    className="btn btn-press btn-secondary"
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
