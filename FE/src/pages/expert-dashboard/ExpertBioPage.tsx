import type { ExpertBio, ExpertBioInput } from '@/features/expert-bio/types'
import { useState, type InputHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, Save } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useExpertContext } from '@/features/expert-context'
import { ExpertBioView } from '@/features/expert-bio/components/ExpertBioView'
import {
  useExpertBio,
  useSaveExpertBio,
} from '@/features/expert-bio/hooks/useExpertBio'
import {
  DashboardSectionState,
  DashboardSkeleton,
} from '@/features/expert-dashboard/components/DashboardSectionState'
import {
  FIELD_CODES,
  useFieldLabel,
} from '@/features/expert-vetting/hooks/useLabels'
import { PageHeader } from '@/components/ui/layout/page-header'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import '@/features/expert-pricing/pricing.css'

// Bio matches the expert service's limit
const LIMITS = { headline: 120, bio: 1000 }

export default function ExpertBioPage() {
  const { t } = useTranslation('expert')
  const expertId = useExpertContext().data?.expertId ?? undefined
  const query = useExpertBio(expertId)
  if (query.isPending) return <DashboardSkeleton />
  if (!query.data)
    return (
      <DashboardSectionState
        title={t('bio.unavailable')}
        message={t('bio.unavailableMessage')}
        retry={() => void query.refetch()}
      />
    )
  return <BioEditor saved={query.data} />
}

function BioEditor({ saved }: { saved: ExpertBio }) {
  const { t } = useTranslation('expert')
  const mutation = useSaveExpertBio(saved.expertId)
  const fieldLabel = useFieldLabel()
  const [form, setForm] = useState({
    headline: saved.headline,
    location: saved.location,
    years: String(saved.yearsOfExperience),
    bio: saved.bio,
    highlights: saved.highlights.join('\n'),
  })
  const [submitted, setSubmitted] = useState(false)
  // Only known field codes are editable; old free-text entries are dropped on the next save
  const [expertise, setExpertise] = useState(() =>
    saved.expertise.filter((code) => FIELD_CODES.some((c) => c === code))
  )
  const update = (key: keyof typeof form, value: string) => {
    setForm((f) => ({ ...f, [key]: value }))
    mutation.reset()
  }
  const toggleField = (code: string) => {
    setExpertise((list) =>
      list.includes(code) ? list.filter((c) => c !== code) : [...list, code]
    )
    mutation.reset()
  }

  const input: ExpertBioInput = {
    headline: form.headline.trim(),
    location: form.location.trim(),
    yearsOfExperience: Number(form.years) || 0,
    bio: form.bio.trim(),
    expertise,
    highlights: form.highlights
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
  }
  const errors = {
    headline: !input.headline
      ? t('bio.errors.headlineRequired')
      : input.headline.length > LIMITS.headline
        ? t('bio.errors.headlineLong')
        : null,
    years: !/^\d{1,2}$/.test(form.years.trim()) ? t('bio.errors.years') : null,
    bio: !input.bio
      ? t('bio.errors.bioRequired')
      : input.bio.length > LIMITS.bio
        ? t('bio.errors.bioLong')
        : null,
  }
  const shown = (key: keyof typeof errors) => (submitted ? errors[key] : null)

  const field = (
    key: 'headline' | 'location' | 'years',
    extra: InputHTMLAttributes<HTMLInputElement> = {}
  ) => {
    const error = key in errors ? shown(key as keyof typeof errors) : null
    return (
      <div className="epr-field">
        {/* The read-only years needs a reason; the other hints are examples, so they sit in the placeholder */}
        <div className="flex items-center gap-1.5">
          <label htmlFor={`bio-${key}`}>{t(`bio.fields.${key}`)}</label>
          {key === 'years' && (
            <HelpTip label={t('bio.fields.years')}>{t('bio.help.years')}</HelpTip>
          )}
        </div>
        <input
          id={`bio-${key}`}
          value={form[key]}
          onChange={(e) => update(key, e.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `bio-${key}-error` : undefined}
          placeholder={key === 'years' ? undefined : t(`bio.help.${key}`)}
          {...extra}
        />
        {error && (
          <p id={`bio-${key}-error`} className="epr-field-error">
            {error}
          </p>
        )}
      </div>
    )
  }

  return (
    <>
      <PageHeader
        title={t('bio.title')}
        help={t('bio.subtitle')}
        actions={
          <Link
            className="ep-button"
            to={`/experts/${encodeURIComponent(saved.expertId)}`}
            target="_blank"
          >
            {t('bio.viewPublic')}
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        }
      />
      <div className="mt-6 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <form
          noValidate
          aria-busy={mutation.isPending}
          onSubmit={(e) => {
            e.preventDefault()
            setSubmitted(true)
            if (!Object.values(errors).some(Boolean)) mutation.mutate(input)
          }}
        >
          <fieldset
            className="m-0 grid min-w-0 gap-6 border-0 p-0"
            disabled={mutation.isPending}
          >
            {field('headline', { maxLength: LIMITS.headline })}
            {field('location', { autoComplete: 'address-level2' })}
            {field('years', { readOnly: true })}
            <div className="epr-field">
              <label htmlFor="bio-bio">{t('bio.fields.bio')}</label>
              <textarea
                id="bio-bio"
                rows={7}
                maxLength={LIMITS.bio}
                value={form.bio}
                onChange={(e) => update('bio', e.target.value)}
                aria-invalid={Boolean(shown('bio'))}
                aria-describedby={shown('bio') ? 'bio-bio-error' : undefined}
                placeholder={t('bio.help.bio')}
              />
              <div className="epr-field-meta justify-end">
                <span>
                  {form.bio.length}/{LIMITS.bio}
                </span>
              </div>
              {shown('bio') && (
                <p id="bio-bio-error" className="epr-field-error">
                  {shown('bio')}
                </p>
              )}
            </div>
            {/* Not .epr-field: its text-input and label rules stretched these checkboxes */}
            <fieldset className="m-0 min-w-0 border-0 p-0">
              <legend className="font-semibold">
                {t('bio.fields.expertise')}
              </legend>
              <div className="mt-2 grid gap-x-4 sm:grid-cols-2">
                {FIELD_CODES.map((code) => (
                  <label
                    key={code}
                    className="flex min-h-11 cursor-pointer items-center gap-2.5"
                  >
                    <input
                      className="size-4 shrink-0 accent-[var(--ep-accent)]"
                      type="checkbox"
                      checked={expertise.includes(code)}
                      onChange={() => toggleField(code)}
                    />
                    {fieldLabel(code)}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="epr-field">
              <label htmlFor="bio-highlights">
                {t('bio.fields.highlights')}
              </label>
              <textarea
                id="bio-highlights"
                rows={4}
                value={form.highlights}
                onChange={(e) => update('highlights', e.target.value)}
                placeholder={t('bio.help.highlights')}
              />
            </div>
          </fieldset>
          <div className="epr-form-actions">
            <button
              className="ep-button ep-button-primary"
              type="submit"
              disabled={mutation.isPending}
            >
              <Save size={16} aria-hidden="true" />
              {mutation.isPending ? t('bio.saving') : t('bio.save')}
            </button>
          </div>
          <div className="epr-feedback" aria-live="polite">
            {mutation.isSuccess && (
              <p className="epr-success">{t('bio.saved')}</p>
            )}
          </div>
          {mutation.isError && (
            <p role="alert" className="epr-field-error">
              {t('bio.saveFailed')}
            </p>
          )}
        </form>
        <section aria-label={t('bio.preview')} className="lg:sticky lg:top-6">
          <p className="mb-3 text-[12px] font-semibold tracking-wide text-[var(--ep-muted)] uppercase">
            {t('bio.preview')}
          </p>
          <ExpertBioView bio={{ ...saved, ...input }} />
        </section>
      </div>
    </>
  )
}
