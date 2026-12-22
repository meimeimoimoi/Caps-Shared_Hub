import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useFormatters } from '@/hooks/useFormatters'
import { ApiError } from '@/lib/api-client'
import { useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import {
  getDocumentTypes,
  type DocumentType,
} from '@/features/review-checklists/api/reviewChecklistApi'
import { getDocumentTypeHistory, saveDocumentType } from './pricingApi'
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
  const format = useFormatters()
  const nameOf = (code: string) =>
    types.data?.find((x) => x.code === code)?.name ?? code
  const feeText = (fee: number | null) =>
    fee == null ? '—' : format.money(fee)
  const takeText = (on: boolean) =>
    on ? t('pricing.types.on') : t('pricing.types.off')
  return (
    <section className="epr-editor" aria-labelledby="epr-types-title">
      <div className="epr-section-title">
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
        <ul className="divide-border-subtle divide-y">
          {open.map((type) => (
            <TypeRow
              key={type.code}
              type={type}
              service={service}
              expertFields={expertFields}
            />
          ))}
        </ul>
      )}
      {(history.data?.length ?? 0) > 0 && (
        <table className="mt-4 w-full text-sm">
          <caption className="text-fg-strong py-2 text-left font-semibold">
            {t('pricing.historyTitle')}
          </caption>
          <thead className="text-fg-muted">
            <tr className="[&>th]:py-2 [&>th]:text-left [&>th]:font-semibold">
              <th>{t('pricing.historyTime')}</th>
              <th>{t('pricing.types.type')}</th>
              <th>{t('pricing.amount')}</th>
              <th>{t('pricing.types.accept')}</th>
            </tr>
          </thead>
          <tbody>
            {history.data!.map((c) => (
              <tr
                key={c.changedAt + c.documentType}
                className="border-border-subtle border-t [&>td]:py-2"
              >
                <td className="num">
                  {format.timestamp(c.changedAt, 'Asia/Ho_Chi_Minh')}
                </td>
                <td>{nameOf(c.documentType)}</td>
                <td className="num">
                  {c.oldFee === c.newFee
                    ? feeText(c.newFee)
                    : `${feeText(c.oldFee)} → ${feeText(c.newFee)}`}
                </td>
                <td>
                  {c.oldAccepting === c.newAccepting
                    ? takeText(c.newAccepting)
                    : `${takeText(c.oldAccepting)} → ${takeText(c.newAccepting)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function TypeRow({
  type,
  service,
  expertFields,
}: {
  type: DocumentType
  service: MyService
  expertFields: string[]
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
      <form
        className="flex flex-wrap items-start gap-3"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          // Taking a type needs a price; one typed while turned off must still be valid
          const bad = (accepting || fee.trim() !== '') && !valid
          setInvalid(bad)
          if (!bad) save.mutate()
        }}
      >
        <span className="flex min-h-12 min-w-[200px] flex-1 items-center font-medium">
          {type.name}
        </span>
        <label className="flex min-h-12 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={accepting}
            onChange={(event) => {
              setAccepting(event.target.checked)
              save.reset()
            }}
          />
          {t('pricing.types.accept')}
        </label>
        <div className="epr-field mb-0! w-56">
          <label htmlFor={id} className="sr-only">
            {t('pricing.amount')}
          </label>
          {/* The unit sits inside the box, so the field needs no visible label */}
          <div className="relative">
            <input
              id={id}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              maxLength={String(limits.maxFee).length}
              value={fee}
              onChange={(event) => {
                setFee(event.target.value)
                setInvalid(false)
                save.reset()
              }}
              aria-invalid={invalid}
              className="pr-14!"
            />
            <span
              aria-hidden="true"
              className="text-fg-muted pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm"
            >
              VND
            </span>
          </div>
          {accepting && valid && (
            <p>
              {t('pricing.youReceive', {
                amount: format.money(
                  netOf(Number(fee), service.platformFeePercent)
                ),
              })}
            </p>
          )}
        </div>
        <button
          type="submit"
          className="ep-button ep-button-primary min-h-12"
          disabled={save.isPending}
        >
          {save.isPending ? t('pricing.saving') : t('pricing.types.save')}
        </button>
        <div className="basis-full text-sm" aria-live="polite">
          {invalid && (
            <p className="epr-field-error">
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
      </form>
    </li>
  )
}
