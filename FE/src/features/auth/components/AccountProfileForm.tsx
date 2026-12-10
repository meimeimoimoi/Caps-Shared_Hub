import { useState, type FormEvent } from 'react'
import { cn } from '@/lib/utils'
import { useTranslation } from 'react-i18next'
import { LoaderCircle, Save } from 'lucide-react'
import { FormField } from '@/components/ui/forms/form-field'
import {
  formatVietnamPhone,
  normalizeVietnamPhone,
} from '@/lib/validation/vietnamPhone'
import { authApi } from '../api/authApi'
import { useAuthStore } from '../store/authStore'

const inputCls =
  'border-border-control bg-paper text-fg-strong h-10 w-full rounded-lg border px-3 text-sm font-normal focus-visible:border-accent focus-visible:outline-none! aria-invalid:border-danger'

/* Name and phone of the signed-in account (every role uses the same API). The email stays read-only. */
export function AccountProfileForm({ client = false }: { client?: boolean }) {
  const { t } = useTranslation('auth')
  const user = useAuthStore((s) => s.user)
  const updateUser = useAuthStore((s) => s.updateUser)
  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(
    user?.phone ? formatVietnamPhone(user.phone) : ''
  )
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<'saved' | 'failed' | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) return
    // The phone is optional for an account; when given it must be a valid Vietnamese number
    const normalized = phone.trim() ? normalizeVietnamPhone(phone) : null
    const next = {
      name: name.trim() ? undefined : t('accountProfile.nameRequired'),
      phone:
        phone.trim() && !normalized
          ? t('accountProfile.phoneInvalid')
          : undefined,
    }
    setErrors(next)
    if (next.name || next.phone) return
    setSaving(true)
    setMessage(null)
    try {
      const saved = await authApi.updateProfile({
        displayName: name.trim(),
        phone: normalized,
      })
      updateUser({ name: saved.name, phone: saved.phone })
      setMessage('saved')
    } catch {
      setMessage('failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-busy={saving}
      className="mt-5 grid items-start gap-4 sm:grid-cols-2"
    >
      <FormField
        className={cn('mb-0! [&>div:first-child]:min-h-7', client && "[&_label>span]:after:ml-1 [&_label>span]:after:text-danger [&_label>span]:after:content-['*']")}
        htmlFor="account-name"
        label={t('accountSettings.fullName')}
        error={errors.name}
        errorId="account-name-error"
      >
        <input
          disabled={saving}
          id="account-name"
          required
          aria-describedby={errors.name ? 'account-name-error' : undefined}
          value={name}
          maxLength={128}
          autoComplete="name"
          onChange={(e) => setName(e.target.value)}
          aria-invalid={errors.name ? true : undefined}
          className={inputCls}
        />
      </FormField>
      <FormField
        className="mb-0! [&>div:first-child]:min-h-7"
        htmlFor="account-phone"
        label={t('accountProfile.phone')}
        help={t('accountProfile.phoneHint')}
        error={errors.phone}
        errorId="account-phone-error"
      >
        <input
          disabled={saving}
          id="account-phone"
          type="tel"
          aria-describedby={errors.phone ? 'account-phone-error' : undefined}
          value={phone}
          maxLength={32}
          autoComplete="tel"
          onChange={(e) => setPhone(e.target.value)}
          aria-invalid={errors.phone ? true : undefined}
          className={inputCls}
        />
      </FormField>
      {/* Actions sit at the right edge of every account card */}
      <div className={cn("flex flex-wrap items-center justify-end gap-3 sm:col-span-2", client && "border-border-subtle mt-2 border-t pt-4")}>
        <span
          role="status"
          className={cn(
            'text-sm',
            message === 'failed' ? 'text-danger' : 'text-success'
          )}
        >
          {message === 'saved'
            ? t('accountProfile.saved')
            : message === 'failed'
              ? t('accountProfile.failed')
              : ''}
        </span>
        <button
          type="submit"
          disabled={saving}
          aria-busy={saving}
          className={cn("btn btn-press btn-primary !h-10 min-w-36 !px-4 !text-sm", client && "min-w-44 max-sm:w-full")}
        >
          {saving ? (
            <LoaderCircle
              size={16}
              className="animate-spin"
              aria-hidden="true"
            />
          ) : (
            <Save size={16} aria-hidden="true" />
          )}
          {saving && !client ? t('accountProfile.saving') : t('accountProfile.save')}
        </button>
      </div>
    </form>
  )
}

export default AccountProfileForm
