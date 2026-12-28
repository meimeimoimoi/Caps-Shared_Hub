import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useFormatters } from '@/hooks/useFormatters'
import { ApiError } from '@/lib/api-client'
import { cn } from '@/lib/utils'
import { useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import {
  getDocumentTypes,
  type DocumentType,
} from '@/features/review-checklists/api/reviewChecklistApi'
import {
  getDocumentTypeHistory,
  saveDocumentType,
  type TypeChange,
} from './pricingApi'
import { netOf, validatePricing, type MyService } from './model'

/**
 * The document types of a service (BR-M61, BR-M64): prices are set per type only, so the expert takes a type by
 * giving it a price; a type whose fields the expert lacks cannot be taken.
 */
export function DocumentTypesSection({
  service,
  expertFields,
}: {
  service: MyService
  expertFields: string[]
}) {
  const { t } = useTranslation('expert')
  const types = useQuery({
    queryKey: ['private', 'expert-document-types'],
    queryFn: ({ signal }) => getDocumentTypes(signal),
  })
  const open = (types.data ?? []).filter((x) => x.expertFields?.length)
  // One panel at a time; the first type taken starts open so the split and history are in view
  const [picked, setPicked] = useState<string | null>()
  const openCode =
    picked === undefined
      ? open.find((x) =>
          service.types?.some((o) => o.documentType === x.code && o.accepting)
        )?.code
      : picked
  // Under the services key, so a save refreshes it with the list
  const history = useQuery({
    queryKey: [
      'private',
      'expert-services',
      service.serviceCode,
      'type-history',
    ],
    queryFn: ({ signal }) =>
      getDocumentTypeHistory(service.serviceCode, signal),
  })
  return (
    <section className="epr-editor" aria-labelledby="epr-types-title">
      <div className="epr-section-title mb-3 justify-start!">
        <h2 id="epr-types-title">{t('pricing.types.title')}</h2>
        <HelpTip label={t('pricing.types.title')}>
          {t('pricing.types.help')}
        </HelpTip>
      </div>
      {types.isPending ? (
        <p role="status">{t('pricing.loading')}</p>
      ) : open.length === 0 ? (
        <p>{t('pricing.types.none')}</p>
      ) : (
        <ul className="divide-border border-border divide-y border-t">
          {open.map((type) => (
            <TypeRow
              key={type.code}
              type={type}
              service={service}
              expertFields={expertFields}
              picked={type.code === openCode}
              onPick={(on) => setPicked(on ? type.code : null)}
              history={(history.data ?? []).filter(
                (c) => c.documentType === type.code
              )}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function TypeRow({
  type,
  service,
  expertFields,
  picked,
  onPick,
  history,
}: {
  type: DocumentType
  service: MyService
  expertFields: string[]
  picked: boolean
  onPick: (open: boolean) => void
  history: TypeChange[]
}) {
  const { t } = useTranslation('expert')
  const format = useFormatters()
  const fieldLabel = useFieldLabel()
  const client = useQueryClient()
  const saved = service.types?.find((x) => x.documentType === type.code)
  // Not taken until priced
  const [accepting, setAccepting] = useState(saved?.accepting ?? false)
  const [fee, setFee] = useState(saved?.fee == null ? '' : String(saved.fee))
  const [invalid, setInvalid] = useState(false)
  const save = useMutation({
    mutationFn: () =>
      saveDocumentType(service.serviceCode, type.code, {
        fee: fee.trim() ? Number(fee) : null,
        accepting,
      }),
    onSuccess: () =>
      client.invalidateQueries({
        predicate: (q) => q.queryKey.includes('expert-services'),
      }),
  })
  // One of the type's fields is enough (BR-M61); otherwise list them all
  const missing = type.expertFields.some((f) => expertFields.includes(f))
    ? []
    : type.expertFields
  const { limits } = service
  const id = `epr-type-${type.code}`
  const code = save.error instanceof ApiError ? save.error.code : undefined
  const error =
    code === 'FEE_INVALID' ||
    code === 'PRICING_NOT_ALLOWED' ||
    code === 'PLATFORM_FEE_NOT_SET' ||
    code === 'DOCUMENT_TYPE_NOT_OPEN' ||
    code === 'EXPERT_FIELD_MISSING' ||
    code === 'DOCUMENT_TYPES_UNAVAILABLE'
      ? t(`pricing.errors.${code}`)
      : save.isError
        ? t('pricing.saveFailed')
        : null
  const valid = !validatePricing({ fee }, limits).fee
  const savedFee = saved?.fee == null ? '' : String(saved.fee)
  const dirty = accepting !== (saved?.accepting ?? false) || fee !== savedFee
  // Unsaved changes keep the panel open: it holds Save and Cancel
  const open = picked || dirty
  const net = valid ? netOf(Number(fee), service.platformFeePercent) : null
  const money = (value: number | null) =>
    value == null ? '—' : format.money(value)
  const changeText = (c: TypeChange) => {
    const toggled = c.oldAccepting !== c.newAccepting
    const repriced = c.oldFee !== c.newFee
    const parts: string[] = []
    if (toggled)
      parts.push(
        t(c.newAccepting ? 'pricing.types.started' : 'pricing.types.stopped')
      )
    if (repriced || c.newAccepting || !toggled)
      parts.push(
        t('pricing.types.priceChange', {
          fee:
            repriced && c.oldFee != null
              ? `${money(c.oldFee)} → ${money(c.newFee)}`
              : money(c.newFee),
        })
      )
    return parts.join(' · ')
  }
  if (missing.length > 0)
    return (
      <li className="flex flex-wrap items-center justify-between gap-3 py-3">
        <span className="font-medium">{type.name}</span>
        <span className="text-sm">
          {t('pricing.types.missing', {
            fields: missing.map(fieldLabel).join(', '),
          })}{' '}
          <Link to="/expert/bio" className="underline">
            {t('pricing.types.editFields')}
          </Link>
        </span>
      </li>
    )
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          role="switch"
          aria-checked={accepting}
          aria-label={t('pricing.types.acceptNamed', { name: type.name })}
          disabled={save.isPending}
          onClick={() => {
            setAccepting(!accepting)
            setInvalid(false)
            save.reset()
            // Nothing is saved until Save is pressed, so bring it into view
            onPick(true)
          }}
          className="inline-flex min-h-11 cursor-pointer items-center disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span
            aria-hidden="true"
            className={cn(
              'relative h-6 w-11 rounded-full transition-colors motion-reduce:transition-none',
              accepting ? 'bg-switch-on' : 'bg-switch-off'
            )}
          >
            <span
              className={cn(
                'bg-switch-thumb absolute top-0.5 left-0.5 size-5 rounded-full transition-transform motion-reduce:transition-none',
                accepting && 'translate-x-5'
              )}
            />
          </span>
        </button>
        <span
          className={cn(
            'min-w-[180px] flex-1 font-semibold break-words',
            accepting ? 'text-fg-strong' : 'text-fg-muted'
          )}
        >
          {type.name}
        </span>
        {/* Paused template: the price stays saved and applies again once it reopens */}
        {type.openTaxYears?.length === 0 && (
          <span className="bg-warning-soft text-warning rounded-full px-2.5 py-0.5 text-sm">
            {t('pricing.types.closed')}
          </span>
        )}
        <span
          className={cn(
            'num text-lg font-semibold',
            saved?.accepting ? 'text-fg-strong' : 'text-fg-muted'
          )}
        >
          {saved?.fee == null
            ? t('pricing.types.unpriced')
            : format.money(saved.fee)}
        </span>
        {!dirty && (
          <button
            type="button"
            className="btn btn-secondary"
            aria-expanded={open}
            aria-label={t(
              open ? 'pricing.types.closeNamed' : 'pricing.types.editNamed',
              { name: type.name }
            )}
            onClick={() => onPick(!open)}
          >
            {t(open ? 'pricing.types.close' : 'pricing.types.edit')}
          </button>
        )}
      </div>
      {open && (
        <div className="bg-surface-muted rounded-control mt-3 grid gap-x-10 gap-y-6 p-5 md:grid-cols-2">
          <form
            className="space-y-3"
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              // Taking a type needs a price; one typed while turned off must still be valid
              const bad = (accepting || fee !== '') && !valid
              setInvalid(bad)
              if (bad || !dirty) return
              // Stay open after saving, so the result is seen
              onPick(true)
              save.mutate()
            }}
          >
            <div className="flex items-center justify-between gap-4">
              <label htmlFor={id}>{t('pricing.types.clientPays')}</label>
              <div className="epr-field relative w-44">
                {/* ponytail: regrouping moves the caret to the end on a mid-number edit; restore it if experts complain */}
                <input
                  id={id}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={fee && format.number(Number(fee))}
                  disabled={save.isPending}
                  onChange={(event) => {
                    setFee(
                      event.target.value
                        .replace(/\D/g, '')
                        .replace(/^0+/, '')
                        .slice(0, String(limits.maxFee).length)
                    )
                    setInvalid(false)
                    save.reset()
                  }}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? `${id}-error` : undefined}
                  className="num pr-9! text-right font-semibold!"
                />
                <span
                  aria-hidden="true"
                  className="text-fg-muted pointer-events-none absolute inset-y-0 right-3.5 flex items-center"
                >
                  ₫
                </span>
              </div>
            </div>
            <dl className="num space-y-3">
              <div className="flex justify-between gap-4">
                <dt>
                  {t('pricing.types.platformFee', {
                    percent: service.platformFeePercent,
                  })}
                </dt>
                <dd>{net == null ? '—' : `− ${money(Number(fee) - net)}`}</dd>
              </div>
              <div className="border-border text-fg-strong flex justify-between gap-4 border-t pt-3 font-semibold">
                <dt>{t('pricing.types.net')}</dt>
                <dd>{money(net)}</dd>
              </div>
            </dl>
            <div className="text-sm" aria-live="polite">
              {invalid && (
                <p id={`${id}-error`} className="epr-field-error">
                  {t('pricing.errors.feeInvalid', {
                    min: format.money(limits.minFee),
                    max: format.money(limits.maxFee),
                    step: format.money(limits.feeStep),
                  })}
                </p>
              )}
              {error && (
                <p role="alert" className="epr-field-error">
                  {error}
                </p>
              )}
              {save.isSuccess && (
                <p className="epr-success">{t('pricing.types.saved')}</p>
              )}
            </div>
            {dirty && (
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={save.isPending}
                  onClick={() => {
                    setAccepting(saved?.accepting ?? false)
                    setFee(savedFee)
                    setInvalid(false)
                    save.reset()
                  }}
                >
                  {t('pricing.types.cancel')}
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={save.isPending}
                >
                  {save.isPending
                    ? t('pricing.saving')
                    : t('pricing.types.save')}
                </button>
              </div>
            )}
          </form>
          {history.length > 0 && (
            <div className="min-w-0 text-sm">
              <h3 className="text-fg-strong mb-2 font-semibold">
                {t('pricing.historyTitle')}
              </h3>
              <ul className="divide-border border-border max-h-60 divide-y overflow-y-auto border-t">
                {history.map((c) => (
                  <li key={c.changedAt} className="flex gap-4 py-2">
                    <span className="num text-fg-muted shrink-0">
                      {format.timestamp(c.changedAt, 'Asia/Ho_Chi_Minh')}
                    </span>
                    <span className="num min-w-0">{changeText(c)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </li>
  )
}
