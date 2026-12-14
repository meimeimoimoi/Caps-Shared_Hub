import type { ExpertBio, ExpertBioInput } from '@/features/expert-bio/types'
import { useDeferredValue, useMemo, useState, type InputHTMLAttributes } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, Save, Loader2, Eye } from 'lucide-react'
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
  return <BioEditor key={query.data.expertId} saved={query.data} />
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
    if (mutation.isSuccess || mutation.isError) mutation.reset()
  }
  const toggleField = (code: string) => {
    setExpertise((list) =>
      list.includes(code) ? list.filter((c) => c !== code) : [...list, code]
    )
    if (mutation.isSuccess || mutation.isError) mutation.reset()
  }

  const input = useMemo<ExpertBioInput>(() => ({
    headline: form.headline.trim(),
    location: form.location.trim(),
    yearsOfExperience: Number(form.years) || 0,
    bio: form.bio.trim(),
    expertise,
    highlights: form.highlights
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
  }), [form, expertise])
  // Keep text inputs urgent; the larger read-only preview can catch up without blocking keystrokes.
  const previewInput = useDeferredValue(input)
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
    <div className="eb-page mx-auto w-full max-w-[1360px]">
      <PageHeader
        title={t('bio.title')}
        help={t('bio.subtitle')}
        actions={
          <Link
            className="btn btn-secondary no-underline!"
            to={`/experts/${encodeURIComponent(saved.expertId)}`}
            target="_blank"
          >
            {t('bio.viewPublic')}
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        }
      />
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <form
          noValidate
          className="min-w-0 rounded-xl border border-border-subtle bg-paper p-5 sm:p-6"
          aria-busy={mutation.isPending}
          onSubmit={(e) => {
            e.preventDefault()
            if (mutation.isPending) return
            setSubmitted(true)
            const bad = Object.entries(errors).find(([, error]) => error)?.[0]
            if (bad) document.getElementById(`bio-${bad}`)?.focus()
            else mutation.mutate(input)
          }}
        >
          <div className="mb-5 flex items-center gap-2"><h2 className="text-[17px] font-semibold">{t('bioUi.editorTitle')}</h2><HelpTip label={t('bioUi.editorTitle')}>{t('bio.subtitle')}</HelpTip></div>
          <fieldset
            className="m-0 grid min-w-0 gap-5 border-0 p-0"
            disabled={mutation.isPending}
          >
            {field('headline', { maxLength: LIMITS.headline })}
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,.65fr)]">
              {field('location', { autoComplete: 'address-level2' })}
              {field('years', { readOnly: true })}
            </div>
            <div className="epr-field">
              <label htmlFor="bio-bio">{t('bio.fields.bio')}</label>
              <textarea
                id="bio-bio"
                rows={4}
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
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {FIELD_CODES.map((code) => (
                  <label
                    key={code}
                    className={`flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-3 text-sm leading-relaxed transition-colors ${expertise.includes(code) ? 'border-accent/25 bg-accent-soft text-accent-text' : 'border-border-subtle text-fg-strong hover:bg-sunken'}`}
                  >
                    <input
                      className="mt-0.5 size-4 shrink-0 accent-accent"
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
                rows={3}
                value={form.highlights}
                onChange={(e) => update('highlights', e.target.value)}
                placeholder={t('bio.help.highlights')}
              />
            </div>
          </fieldset>
          <div className="mt-6 flex items-center justify-end border-t border-border-subtle pt-4">
            <button
              className="btn btn-primary min-w-36"
              type="submit"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Save size={16} aria-hidden="true" />}
              {mutation.isPending ? t('bio.saving') : t('bio.save')}
            </button>
          </div>
          <div className="min-h-9 pt-2 text-sm" aria-live="polite">
            {mutation.isSuccess && <p className="m-0! text-sm text-success!">{t('bio.saved')}</p>}
            {mutation.isError && <p role="alert" className="m-0! text-sm text-danger!">{t('bio.saveFailed')}</p>}
          </div>
        </form>
        <section aria-label={t('bio.preview')} className="eb-preview min-w-0 xl:sticky xl:top-6">
          <div className="mb-4 flex items-center gap-2"><Eye size={17} aria-hidden="true" className="text-accent-text" /><h2 className="text-[17px] font-semibold">{t('bio.preview')}</h2><HelpTip label={t('bio.preview')}>{t('bioUi.previewHelp')}</HelpTip></div>
          <ExpertBioView bio={{ ...saved, ...previewInput }} preview />
        </section>
      </div>
    </div>
  )
}
