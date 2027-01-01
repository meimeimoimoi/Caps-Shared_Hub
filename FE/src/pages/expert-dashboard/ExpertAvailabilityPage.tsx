import { Toast } from '@/components/ui/feedback/toast'
import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { RegistrationJourney } from '@/features/expert-registration/components/RegistrationJourney'
import { useSigning } from '@/features/expert-registration/components/SigningPanel'
import { ApprovedSetup } from '@/features/expert-registration/components/ApprovedSetup'
import { useExpertContext } from '@/features/expert-context'
import { PageHeader } from '@/components/ui/layout/page-header'
import { Save } from 'lucide-react'
import { ApiError } from '@/lib/api-client'
import { Button } from '@/components/ui/actions/button'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'
import { useAvailability } from '@/features/expert-availability/hooks/useAvailability'
import { MyViolationsSection } from '@/features/expert-availability/components/MyViolationsSection'

const ERRORS = ['CAPACITY_INVALID', 'SERVICE_NOT_APPROVED', 'EXPERT_NOT_FOUND'] as const
type AvailabilityError = (typeof ERRORS)[number]
const isKnownError = (code?: string): code is AvailabilityError =>
  (ERRORS as readonly (string | undefined)[]).includes(code)

/** How many cases the expert runs at once, and the per-service switch for new requests (BR-M01) */
export default function ExpertAvailabilityPage() {
  const { t } = useTranslation('expert')
  const context = useExpertContext()
  const { blocked } = useSigning(!!context.data?.services.some(s => s.qualificationStatus === 'APPROVED_FOR_SERVICE'))
  const writeLock = useRef(false)
  const [saved, setSaved] = useState(false)
  const display = useExpertPresentation()
  const { query, capacity, toggle } = useAvailability()
  // null = show the saved capacity; a string while the expert is typing
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [capacityError, setCapacityError] = useState<string | null>(null)
  const data = query.data
  const busy = capacity.isPending || toggle.isPending
  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'CAPACITY_INVALID') {
      setCapacityError(t('availabilityPage.errors.CAPACITY_INVALID', { max: data?.maxCapacity }))
      return
    }
    setError(
      e instanceof ApiError && isKnownError(e.code)
        ? t(`availabilityPage.errors.${e.code}`, { max: data?.maxCapacity })
        : t('availabilityPage.errors.failed')
    )

  }

  const count = Number(draft)
  const invalid =
    draft != null &&
    !(Number.isInteger(count) && count >= 1 && count <= (data?.maxCapacity ?? 0))

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (draft == null || writeLock.current || busy) return
    if (invalid) {
      setCapacityError(t('availabilityPage.errors.CAPACITY_INVALID', { max: data?.maxCapacity }))
      e.currentTarget.querySelector('input')?.focus()
      return
    }
    writeLock.current = true
    setSaved(false)
    setError(null)
    capacity.mutate(count, {
      onSuccess: () => { setDraft(null); setSaved(true) },
      onSettled: () => { writeLock.current = false },
      onError: fail,
    })
  }

  return (
    <div className="mx-auto max-w-[1360px] [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[26px]! [&_h2]:font-sans">
      <PageHeader title={t('availabilityPage.title')} help={t('availabilityPage.description')} />
      {context.data?.stage === 'SERVICE_SETUP' && <RegistrationJourney phase="setup" />}
      {context.data?.services.some((service) => service.qualificationStatus === 'APPROVED_FOR_SERVICE') && <section className="mt-6 rounded-2xl border border-border-subtle bg-paper p-5 sm:p-6"><h2 className="font-semibold">{t('setupActivation.title')}</h2><ApprovedSetup currentStep="availability" setup={{ serviceCode: context.data.services.find((service) => service.qualificationStatus === 'APPROVED_FOR_SERVICE')!.serviceId, context: context.data, loading: context.isPending, failed: context.isError }} />{context.isError && <button className="btn btn-secondary mt-3" onClick={() => void context.refetch()}>{t('refresh')}</button>}</section>}
      {saved && <p role="status" className="mt-4 rounded-lg bg-success-soft p-3 text-sm text-success">{t('setupActivation.saved')}</p>}

      {error && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
      {query.isLoading && (
        <p className="mt-6 text-sm text-[var(--ep-muted)]">
          {t('availabilityPage.loading')}
        </p>
      )}
      {query.isError && (
        <p role="alert" className="mt-6 text-sm text-[var(--ep-danger)]">
          {t('availabilityPage.errors.loadFailed')}
          <button type="button" className="btn btn-secondary ml-3" disabled={query.isFetching} onClick={() => void query.refetch()}>{t('refresh')}</button>
        </p>
      )}

      {data && (
        <>
          <section className="mt-6 rounded-2xl border border-[var(--ep-border)] bg-[var(--ep-surface)] p-5">
            <div className="inline-flex items-center gap-2">
              <h2 className="font-semibold text-[var(--ep-ink)]">{t('availabilityPage.capacityTitle')}</h2>
              <HelpTip label={t('availabilityPage.capacityTitle')}>
                {t('availabilityPage.capacityHelp', { max: data.maxCapacity })}
              </HelpTip>
            </div>
            <form
              // Our own message: the browser's is in the browser's language, not the page's
              noValidate
              onSubmit={submit}
              className="mt-4 flex flex-wrap items-end gap-3 text-sm"
            >
              <label className="flex flex-col gap-1">
                <span>{t('availabilityPage.capacityLabel')} <RequiredMark /></span>
                <input
                  type="number"
                  name="capacity"
                  disabled={busy}
                  inputMode="numeric"
                  required
                  aria-invalid={Boolean(capacityError) || undefined}
                  aria-describedby={capacityError ? 'capacity-error' : undefined}
                  min={1}
                  max={data.maxCapacity}
                  step={1}
                  value={draft ?? (data.capacity > 0 ? String(data.capacity) : '')}
                  onChange={(e) => {
                    setCapacityError(null)
                    setDraft(e.target.value.slice(0, String(data.maxCapacity).length))
                  }}
                  className="min-h-11 w-32 rounded-lg border border-[var(--ep-border)] bg-[var(--ep-bg)] px-3"
                />
                {capacityError && <span id="capacity-error" role="alert" className="text-danger text-sm">{capacityError}</span>}
              </label>
              <Button
                type="submit"
                className="min-h-11"
                disabled={busy || draft == null}
              >
                <Save size={16} aria-hidden="true" />
                {t('availabilityPage.save')}
              </Button>
              <span role="status" className="text-success leading-10">
                {capacity.isSuccess && draft == null && t('availabilityPage.saved')}
              </span>
            </form>
            <p
              className="mt-4 text-sm"
              data-state={
                data.capacity === 0
                  ? 'unset'
                  : data.activeCases >= data.capacity
                    ? 'full'
                    : 'open'
              }
            >
              {data.capacity === 0
                ? t('availabilityPage.capacityUnset')
                : data.activeCases >= data.capacity
                  ? t('availabilityPage.capacityFull', {
                      active: data.activeCases,
                      capacity: data.capacity,
                    })
                  : t('availabilityPage.capacityUsage', {
                      active: data.activeCases,
                      capacity: data.capacity,
                    })}
            </p>
          </section>

          <section className="mt-6 rounded-2xl border border-[var(--ep-border)] bg-[var(--ep-surface)] p-5">
            <div className="inline-flex items-center gap-2">
              <h2 className="font-semibold text-[var(--ep-ink)]">{t('availabilityPage.servicesTitle')}</h2>
              <HelpTip label={t('availabilityPage.servicesTitle')}>
                {t('availabilityPage.servicesHelp')}
              </HelpTip>
            </div>
            {data.services.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--ep-muted)]">
                {t('availabilityPage.noServices')}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--ep-line)]">
                {data.services.map((s) => {
                  // A suspended or unapproved service takes no requests, whatever the saved switch says
                  const on = s.acceptingRequests && s.canTurnOn
                  return (
                  <li
                    key={s.serviceCode}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <p className="font-medium text-[var(--ep-ink)]">
                        {s.serviceName}
                      </p>
                      <p className="text-sm text-[var(--ep-muted)]">
                        {display.qualification(s.qualificationStatus)}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={s.serviceName}
                      disabled={busy || blocked || !s.canTurnOn}
                      onClick={() => {
                        if (writeLock.current || busy) return
                        writeLock.current = true
                        setSaved(false)
                        setError(null)
                        toggle.mutate(
                          {
                            serviceCode: s.serviceCode,
                            accepting: !on,
                          },
                          { onError: fail, onSuccess: () => setSaved(true), onSettled: () => { writeLock.current = false } }
                        )
                      }}
                      className="ml-auto inline-flex min-h-11 cursor-pointer items-center gap-3 text-sm text-[var(--ep-ink)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="min-w-28 text-right whitespace-nowrap">
                        {on
                          ? t('availabilityPage.accepting')
                          : t('availabilityPage.notAccepting')}
                      </span>
                      {/* Track and knob: the knob slides right and the track fills with the accent when on */}
                      <span
                        aria-hidden="true"
                        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 motion-reduce:transition-none ${
                          on
                            ? 'bg-[var(--ep-accent)]'
                            : 'bg-[color-mix(in_srgb,var(--ep-muted)_40%,transparent)]'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
                            on ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                  </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      )}
      <MyViolationsSection />
    </div>
  )
}
