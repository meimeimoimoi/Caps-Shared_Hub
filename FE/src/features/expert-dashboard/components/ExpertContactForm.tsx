import { Loader2, Save } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '@/lib/api-client'
import { formControlClassName as inputCls } from '@/components/ui/forms/form-control'
import { FormField } from '@/components/ui/forms/form-field'
import {
  formatVietnamPhone,
  normalizeVietnamPhone,
} from '@/lib/validation/vietnamPhone'
// Direct file import: the expert-context index re-exports hooks that import the auth feature
import { updateExpertContact } from '@/features/expert-context/api/expertContextApi'
import { PhoneAccountNotice } from '@/features/auth/components/PhoneAccountNotice'

/* Professional name and contact phone shown to reviewers and customers. Saving does not reopen any
 * review, and submitted applications keep the details they were reviewed with. */
export function ExpertContactForm({
  displayName,
  phone,
  onSaved,
}: {
  displayName: string
  phone: string | null | undefined
  onSaved: () => void
}) {
  const { t } = useTranslation('expert')
  const [name, setName] = useState(displayName)
  const [contactPhone, setContactPhone] = useState(
    phone ? formatVietnamPhone(phone) : ''
  )
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<'saved' | 'failed' | null>(null)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) return
    const normalized = normalizeVietnamPhone(contactPhone)
    const next = {
      name: name.trim() ? undefined : t('contact.nameRequired'),
      phone: !contactPhone.trim()
        ? t('contact.phoneRequired')
        : normalized
          ? undefined
          : t('contact.phoneInvalid'),
    }
    setErrors(next)
    if (next.name || next.phone || !normalized) return
    setSaving(true)
    setMessage(null)
    try {
      await updateExpertContact({ displayName: name.trim(), phone: normalized })
      setMessage('saved')
      onSaved()
    } catch (e) {
      setMessage('failed')
      if (e instanceof ApiError && e.code === 'CONTACT_REQUIRED')
        setErrors({ name: t('contact.nameRequired') })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4 grid gap-x-5 gap-y-4 sm:grid-cols-2">
      <FormField
        className="mb-0!"
        htmlFor="expert-contact-name"
        label={t('fullName')}
        help={t('contact.nameHint')}
        error={errors.name}
        errorId="expert-contact-name-error"
      >
        <input
          id="expert-contact-name"
          value={name}
          disabled={saving}
          placeholder={t('profileUi.namePlaceholder')}
          maxLength={128}
          autoComplete="name"
          onChange={(e) => setName(e.target.value)}
          aria-invalid={errors.name ? true : undefined}
          className={inputCls}
        />
      </FormField>
      <FormField
        className="mb-0!"
        htmlFor="expert-contact-phone"
        label={t('contact.phone')}
        help={t('contact.phoneHint')}
        error={errors.phone}
        errorId="expert-contact-phone-error"
      >
        <input
          id="expert-contact-phone"
          disabled={saving}
          placeholder="090 123 4567"
          type="tel"
          value={contactPhone}
          maxLength={32}
          autoComplete="tel"
          onChange={(e) => setContactPhone(e.target.value)}
          aria-invalid={errors.phone ? true : undefined}
          className={inputCls}
        />
      </FormField>
      <PhoneAccountNotice phone={contactPhone} className="flex items-start gap-2 rounded-lg bg-sunken px-3 py-3 text-xs sm:col-span-2" />
      <div className="mt-2 flex min-h-11 flex-wrap items-center justify-end gap-3 border-t border-border-subtle pt-4 sm:col-span-2">
        <button
          type="submit"
          disabled={saving}
          aria-busy={saving}
          className="btn btn-primary min-w-36"
        >
          {saving ? <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Save size={16} aria-hidden="true" />}
          {saving ? t('contact.saving') : t('contact.save')}
        </button>
        <span role="status" className={`order-first mr-auto text-sm ${message === 'failed' ? 'text-danger' : 'text-success'}`}>
          {message === 'saved'
            ? t('contact.saved')
            : message === 'failed'
              ? t('contact.failed')
              : ''}
        </span>
      </div>
    </form>
  )
}

export default ExpertContactForm
