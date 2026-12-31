import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { useCallback, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api-client'
import {
  CalendarDays,
  History,
  Pencil,
  ChevronDown,
  RefreshCw,
  LoaderCircle,
  Percent,
  BriefcaseBusiness,
  MessageSquareText,
  ChartPie,
} from 'lucide-react'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { useFormatters } from '@/hooks/useFormatters'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { netOf } from '@/features/expert-pricing/model'
import { adminKeys } from '../../features/expert-vetting/api/queryKeys'
import {
  cancelPendingPlatformFee,
  getPlatformFees,
  MAX_REASON_LENGTH,
  setPlatformFee,
  type LateRule,
  type NoResponseRule,
  type PlatformFee,
} from '../../features/expert-vetting/api/platformFeeApi'
import { formatDate } from '../../features/expert-vetting/utils/applications'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { PlatformFeeHistory } from '@/features/expert-vetting/components/PlatformFeeHistory'
import { EmptyState } from '@/components/ui/feedback/empty-state'

const LATE_FIELDS = [
  'penaltyHours',
  'penaltyPercent',
  'cancelHours',
  'noDeliveryRefundPercent',
] as const
type LateDraft = Record<(typeof LATE_FIELDS)[number], string>
// Suggested rule (2026-11-20): late within 24h refunds 20% from the platform's share, one tier so cancel
// hours equal penalty hours, nothing delivered refunds 100%
const DEFAULT_LATE: LateRule = {
  penaltyHours: 24,
  penaltyPercent: 20,
  cancelHours: 24,
  noDeliveryRefundPercent: 100,
}
// Mirrors ReviewCase.Settle: the late refund comes out of the platform's share, never below zero
const lateSplit = (fee: number, refund: number) => {
  const platform = Math.max(fee - refund, 0)
  return { client: refund, platform, expert: 100 - refund - platform }
}
// Agreed platform share; a service's first fee starts here
const DEFAULT_PERCENT = 40
// Mirror PlatformFee.MaxLateHours and PlatformFee.MaxNoResponseDays on the server
const MAX_LATE_HOURS = 720
const MAX_NO_RESPONSE_DAYS = 3
const toDraft = (late: LateRule): LateDraft => ({
  penaltyHours: String(late.penaltyHours),
  penaltyPercent: String(late.penaltyPercent),
  cancelHours: String(late.cancelHours),
  noDeliveryRefundPercent: String(late.noDeliveryRefundPercent),
})
const NO_RESPONSE_FIELDS = ['days', 'refundPercent', 'expertPercent'] as const
type NoResponseDraft = Record<(typeof NO_RESPONSE_FIELDS)[number], string>
// Client did not supply the requested info: no refund, the fee splits 60/40 (agreed 2026-11-11)
const DEFAULT_NO_RESPONSE: NoResponseRule = {
  days: 1,
  refundPercent: 0,
  expertPercent: 60,
}
const toNoResponseDraft = (rule: NoResponseRule): NoResponseDraft => ({
  days: String(rule.days),
  refundPercent: String(rule.refundPercent),
  expertPercent: String(rule.expertPercent),
})
const isWhole = (text: string) => /^\d+$/.test(text.trim())
const lateDrifts = (rule: LateRule) =>
  rule.penaltyPercent !== DEFAULT_LATE.penaltyPercent
const silenceDrifts = (rule: NoResponseRule) =>
  rule.refundPercent !== DEFAULT_NO_RESPONSE.refundPercent ||
  rule.expertPercent !== DEFAULT_NO_RESPONSE.expertPercent
// The API saves the three terms together; the UI edits one at a time and resends the others unchanged
type Scope = 'all' | 'percent' | 'late' | 'noResponse'

const SAVE_ERRORS = [
  'PLATFORM_FEE_INVALID',
  'LATE_RULE_INVALID',
  'NO_RESPONSE_RULE_INVALID',
  'PLATFORM_FEE_TOO_SOON',
  'PLATFORM_FEE_NOT_PENDING',
  'SERVICE_NOT_FOUND',
  'POLICY_REASON_REQUIRED',
  'POLICY_REASON_TOO_LONG',
  'NO_DELIVERY_RULE_INVALID',
  'LATE_REFUND_ABOVE_HALF_FEE',
] as const
type SaveError = (typeof SAVE_ERRORS)[number]
const isSaveError = (code?: string): code is SaveError =>
  (SAVE_ERRORS as readonly (string | undefined)[]).includes(code)
// Sample prices that show the admin what experts receive before and after the change
const SAMPLE_PRICES = [500_000, 1_000_000, 2_000_000]

type Party = 'client' | 'expert' | 'platform'
interface Share {
  who: Party
  percent: number
}
// One hue per party, the same on every row, so a share reads at a glance down the list
const PARTY_COLOR: Record<Party, string> = {
  client: 'bg-info-soft text-info',
  expert: 'bg-accent-soft text-accent-text',
  platform: 'bg-sunken text-fg-strong',
}

interface ScenarioItem {
  label: string
  parts: Share[]
  /** Shown under the split, e.g. that this case does not follow the fee */
  note?: string
}

/** Each case on its own line: when it applies, then who gets what share of the price */
function Scenarios({
  items,
  separated = false,
}: {
  items: ScenarioItem[]
  separated?: boolean
}) {
  const { t } = useTranslation('admin')
  if (separated)
    return (
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-112 text-sm">
          <thead className="text-fg-muted bg-sunken/50">
            <tr>
              <th
                scope="col"
                className="rounded-l-lg px-3 py-3 text-left text-xs font-medium"
              >
                {t('platformFees.scenarioLabel')}
              </th>
              {(['client', 'expert', 'platform'] as const).map((party) => (
                <th
                  key={party}
                  scope="col"
                  className="px-3 py-3 text-right text-xs font-medium whitespace-nowrap last:rounded-r-lg"
                >
                  {t(`platformFees.who.${party}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-border-subtle divide-y">
            {items.map((item) => (
              <tr
                key={item.label}
                className="hover:bg-sunken/30 transition-colors"
              >
                <th scope="row" className="px-3 py-4 text-left font-medium">
                  <span className="flex items-center gap-2">
                    <span>{item.label.replace(/\s*\([^)]*\)/g, '')}</span>
                    {(item.label.includes('(') || item.note) && (
                      <HelpTip label={item.label}>
                        {item.label}
                        {item.note ? ` · ${item.note}` : ''}
                      </HelpTip>
                    )}
                  </span>
                </th>
                {(['client', 'expert', 'platform'] as const).map((party) => (
                  <td key={party} className="px-3 py-4 text-right">
                    <span
                      className={`num inline-flex min-w-12 justify-center rounded-md px-2 py-1 text-xs font-semibold ${PARTY_COLOR[party]}`}
                    >
                      {item.parts.find((part) => part.who === party)?.percent ??
                        0}
                      %
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  return (
    <dl
      className={
        separated
          ? 'divide-border-subtle divide-y text-sm'
          : 'grid gap-3 text-sm'
      }
    >
      {items.map((item) => (
        <div
          key={item.label}
          className={`flex flex-wrap items-center justify-between gap-3 ${separated ? 'py-4' : ''}`}
        >
          <dt className="text-fg-strong flex min-w-0 items-center gap-2 font-medium">
            <span>{item.label.replace(/\s*\([^)]*\)/g, '')}</span>
            {(item.label.includes('(') || item.note) && (
              <HelpTip label={item.label}>
                {item.label}
                {item.note ? ` · ${item.note}` : ''}
              </HelpTip>
            )}
          </dt>
          <dd className="min-w-0">
            <ul className="flex flex-wrap gap-2">
              {item.parts.map((part) => (
                <li
                  key={part.who}
                  className={`num inline-flex items-center gap-2 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap ${PARTY_COLOR[part.who]}`}
                >
                  {t(`platformFees.who.${part.who}`)}{' '}
                  <span className="font-semibold">{part.percent}%</span>
                </li>
              ))}
            </ul>
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** One clause per line, so a rule cell never breaks mid-clause */
function Clauses({ text }: { text: string }) {
  return (
    <ul className="space-y-0.5">
      {text.split(' · ').map((clause) => (
        <li key={clause}>{clause}</li>
      ))}
    </ul>
  )
}

/** The numeric inputs of one case rule (late delivery, client silence) under its legend and help */
function RuleFields<K extends string>({
  legend,
  help,
  fields,
  label,
  draft,
  onChange,
  error,
  note,
  summary,
  open = false,
  restore,
}: {
  legend: string
  help: string
  fields: readonly K[]
  label: (field: K) => string
  draft: Record<K, string>
  onChange: (field: K, value: string) => void
  /** Which rule the values break, shown under the inputs */
  error?: string | null
  /** Live result of the values, e.g. what the platform keeps */
  note?: string
  /** The rule in one line, shown while the section is closed */
  summary: string
  /** The dialog edits only this rule: no fold, the title already names it */
  open?: boolean
  /** Put the agreed values back; shown only when the draft differs from them */
  restore?: { label: string; onClick: () => void }
}) {
  const errorId = useId()
  const { t } = useTranslation('common')
  const fieldset = (
    <fieldset className={open ? 'mt-4' : 'mt-2'}>
      <legend
        className={
          open ? 'sr-only' : 'flex items-center gap-2 text-sm font-semibold'
        }
      >
        <span className={open ? undefined : 'sr-only'}>{legend}</span>
        <HelpTip label={t('helpFor', { topic: legend })}>{help}</HelpTip>
      </legend>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {fields.map((field) => (
          <label
            key={field}
            className="flex flex-col gap-2 text-sm font-semibold"
          >
            {label(field)}
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={draft[field]}
              onChange={(e) => onChange(field, e.target.value)}
              aria-describedby={error ? errorId : undefined}
              className={`border-border-control focus:border-fg-muted rounded-control bg-paper h-11 border px-3 py-2 text-sm font-normal outline-none ${error ? 'border-danger' : ''}`}
            />
          </label>
        ))}
      </div>
      {error ? (
        <p id={errorId} className="text-danger mt-2 text-sm">
          {error}
        </p>
      ) : (
        note && (
          <p className="bg-accent-soft text-accent-text mt-3 rounded-md px-3 py-2 text-sm">
            {note}
          </p>
        )
      )}
      {restore && (
        <button
          type="button"
          onClick={restore.onClick}
          className="text-accent-text mt-2 text-sm font-semibold underline-offset-4 hover:underline"
        >
          {restore.label}
        </button>
      )}
    </fieldset>
  )
  if (open) return fieldset
  return (
    <details
      className="motion-details border-border-subtle mt-4 border-t pt-3"
      open={!!error || undefined}
    >
      <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
        <span className="text-fg-strong font-semibold whitespace-nowrap">
          {legend}
        </span>
        {/* The whole rule stays readable while closed: it wraps, never truncates */}
        <span className="text-fg-muted min-w-0 flex-1">{summary}</span>
      </summary>
      {fieldset}
    </details>
  )
}

/** The platform's percent of each service; experts set their own prices on top of it */
export default function AdminPlatformFeesPage() {
  const nav = useAdminNav()
  const { t } = useTranslation(['admin', 'common'])
  const format = useFormatters()
  const qc = useQueryClient()
  const [editing, setEditing] = useState<PlatformFee | null>(null)
  const [scope, setScope] = useState<Scope>('all')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const shows = (part: Exclude<Scope, 'all'>) =>
    scope === 'all' || scope === part
  const [percent, setPercent] = useState('')
  const [late, setLate] = useState<LateDraft>(toDraft(DEFAULT_LATE))
  const [noResponse, setNoResponse] = useState<NoResponseDraft>(
    toNoResponseDraft(DEFAULT_NO_RESPONSE)
  )
  const [effectiveOn, setEffectiveOn] = useState('')
  // Every fee needs the reason it was set, kept with the fee's history
  const [reason, setReason] = useState('')
  const [historyOf, setHistoryOf] = useState<PlatformFee | null>(null)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const [withdrawing, setWithdrawing] = useState<PlatformFee | null>(null)
  // Saving a fee moves money for every new request, so the edit is reviewed before it is sent
  const [reviewing, setReviewing] = useState(false)
  // A failed save is shown inside the dialog, next to what the admin is fixing
  const [saveError, setSaveError] = useState<string | null>(null)
  const clearToast = useCallback(() => setToast(null), [])

  const key = [...adminKeys.all, 'platform-fees'] as const
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getPlatformFees(signal),
  })
  const save = useMutation({
    mutationFn: (input: {
      serviceCode: string
      percent: number
      late: LateRule
      noResponse: NoResponseRule
      effectiveOn: string | null
      reason: string
    }) =>
      setPlatformFee(
        input.serviceCode,
        input.percent,
        input.late,
        input.noResponse,
        input.effectiveOn,
        input.reason
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
  const cancel = useMutation({
    mutationFn: (serviceCode: string) => cancelPendingPlatformFee(serviceCode),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
  const rows = query.data ?? []
  const paged = usePagination(rows)
  const value = Number(percent)
  const maxPercent = editing?.maxPercent ?? 0
  // The very first fee applies at once; any later change needs its effective day
  const needsDate = editing?.percent != null
  const lateRule: LateRule = {
    penaltyHours: Number(late.penaltyHours),
    penaltyPercent: Number(late.penaltyPercent),
    cancelHours: Number(late.cancelHours),
    noDeliveryRefundPercent: Number(late.noDeliveryRefundPercent),
  }
  // Same rules as the server
  const lateValid =
    LATE_FIELDS.every((f) => isWhole(late[f])) &&
    lateRule.penaltyPercent <= 100 &&
    lateRule.cancelHours >= lateRule.penaltyHours &&
    lateRule.cancelHours <= MAX_LATE_HOURS &&
    lateRule.noDeliveryRefundPercent <= 100
  const noResponseRule: NoResponseRule = {
    days: Number(noResponse.days),
    refundPercent: Number(noResponse.refundPercent),
    expertPercent: Number(noResponse.expertPercent),
  }
  // Same rule as the server: the platform keeps what the client and the expert do not get
  const noResponseValid =
    NO_RESPONSE_FIELDS.every((f) => isWhole(noResponse[f])) &&
    noResponseRule.days >= 1 &&
    noResponseRule.days <= MAX_NO_RESPONSE_DAYS &&
    noResponseRule.refundPercent + noResponseRule.expertPercent <= 100
  // One message per broken rule, same rules as the checks above
  const percentError =
    percent !== '' && !(isWhole(percent) && value >= 0 && value <= maxPercent)
      ? t('admin:platformFees.errors.PLATFORM_FEE_INVALID', { max: maxPercent })
      : null
  const lateError = !LATE_FIELDS.every((f) => isWhole(late[f]))
    ? t('admin:platformFees.rules.wholeNumbers')
    : lateRule.noDeliveryRefundPercent > 100
      ? t('admin:platformFees.rules.noDeliveryOver')
      : lateRule.cancelHours > MAX_LATE_HOURS
        ? t('admin:platformFees.rules.maxHours', { max: MAX_LATE_HOURS })
        : lateRule.cancelHours < lateRule.penaltyHours
          ? t('admin:platformFees.rules.cancelBeforePenalty')
          : lateRule.penaltyPercent > 100
            ? t('admin:platformFees.rules.penaltyOver')
            : null
  const noResponseError = !NO_RESPONSE_FIELDS.every((f) =>
    isWhole(noResponse[f])
  )
    ? t('admin:platformFees.rules.wholeNumbers')
    : noResponseRule.days < 1 || noResponseRule.days > MAX_NO_RESPONSE_DAYS
      ? t('admin:platformFees.rules.daysRange', { max: MAX_NO_RESPONSE_DAYS })
      : noResponseRule.refundPercent + noResponseRule.expertPercent > 100
        ? t('admin:platformFees.rules.splitOver', {
            sum: noResponseRule.refundPercent + noResponseRule.expertPercent,
          })
        : null
  const dateError =
    needsDate &&
    effectiveOn !== '' &&
    effectiveOn < editing!.earliestEffectiveOn
      ? t('admin:platformFees.rules.dateTooSoon', {
          date: formatDate(editing!.earliestEffectiveOn),
        })
      : null
  const valid =
    isWhole(percent) &&
    value >= 0 &&
    value <= maxPercent &&
    lateValid &&
    noResponseValid &&
    reason.trim() !== '' &&
    reason.trim().length <= MAX_REASON_LENGTH &&
    (!needsDate ||
      (effectiveOn !== '' && effectiveOn >= editing!.earliestEffectiveOn))

  const errorText = (e: unknown) =>
    e instanceof ApiError && isSaveError(e.code)
      ? t(`admin:platformFees.errors.${e.code}`, {
          days: editing?.noticeDays,
          max: maxPercent,
          maxHours: MAX_LATE_HOURS,
          maxDays: MAX_NO_RESPONSE_DAYS,
          half: Math.floor(Number(percent) / 2),
        })
      : t('admin:platformFees.errors.failed')
  const failed = (e: unknown) => setToast(errorToast(errorText(e)))
  const open = (row: PlatformFee, part: Scope = 'all') => {
    setReviewing(false)
    setSaveError(null)
    setEditing(row)
    setScope(row.percent == null ? 'all' : part)
    setPercent(String(row.percent ?? DEFAULT_PERCENT))
    setLate(toDraft(row.late ?? DEFAULT_LATE))
    setNoResponse(toNoResponseDraft(row.noResponse ?? DEFAULT_NO_RESPONSE))
    setEffectiveOn(row.percent == null ? '' : row.earliestEffectiveOn)
    setReason('')
  }
  const confirm = () => {
    if (!editing || !valid) return
    save
      .mutateAsync({
        serviceCode: editing.serviceCode,
        percent: value,
        late: lateRule,
        noResponse: noResponseRule,
        effectiveOn: needsDate ? effectiveOn : null,
        reason: reason.trim(),
      })
      .then(() => {
        setToast(t('admin:platformFees.saved', { name: editing.serviceName }))
        setEditing(null)
      })
      .catch((e: unknown) => {
        setReviewing(false)
        setSaveError(errorText(e))
      })
  }
  // Server rule: late within the penalty hours refunds the penalty percent, later refunds all,
  // and past the cancel hours an undelivered request is cancelled. Equal hours drop the middle step.
  function lateTimeline(rule: LateRule) {
    return [
      t('admin:platformFees.lateSteps.penalty', {
        hours: rule.penaltyHours,
        percent: rule.penaltyPercent,
      }),
      rule.cancelHours > rule.penaltyHours &&
        t('admin:platformFees.lateSteps.full', {
          from: rule.penaltyHours,
          to: rule.cancelHours,
        }),
      t('admin:platformFees.lateSteps.cancel', {
        hours: rule.cancelHours,
        percent: rule.noDeliveryRefundPercent,
      }),
    ]
      .filter(Boolean)
      .join(' · ')
  }
  // Server rules: on time the expert gets price minus fee; late within the penalty window refunds from the
  // platform's share; nothing delivered refunds its share and the platform keeps the rest, the expert none
  function scenarios(
    fee: number,
    lateRule: LateRule,
    silence: NoResponseRule
  ): ScenarioItem[] {
    const split = (
      client: number,
      expert: number,
      platform: number
    ): Share[] => [
      { who: 'client', percent: client },
      { who: 'expert', percent: expert },
      { who: 'platform', percent: platform },
    ]
    const lateShare = lateSplit(fee, lateRule.penaltyPercent)
    return [
      {
        label: t('admin:platformFees.cases.onTime'),
        parts: split(0, 100 - fee, fee),
      },
      {
        label: t('admin:platformFees.cases.late', {
          hours: lateRule.penaltyHours,
        }),
        parts: split(lateShare.client, lateShare.expert, lateShare.platform),
      },
      ...(lateRule.cancelHours > lateRule.penaltyHours
        ? [
            {
              label: t('admin:platformFees.cases.lateMore', {
                from: lateRule.penaltyHours,
                to: lateRule.cancelHours,
              }),
              parts: split(100, 0, 0),
            },
          ]
        : []),
      {
        label: t('admin:platformFees.cases.cancel', {
          hours: lateRule.cancelHours,
        }),
        parts: split(
          lateRule.noDeliveryRefundPercent,
          0,
          100 - lateRule.noDeliveryRefundPercent
        ),
      },
      {
        label: t('admin:platformFees.cases.silence', { days: silence.days }),
        parts: split(
          silence.refundPercent,
          silence.expertPercent,
          100 - silence.refundPercent - silence.expertPercent
        ),
        // Its three percents are set on their own; say so when the platform share differs from the fee
        note:
          100 - silence.refundPercent - silence.expertPercent !== fee
            ? t('admin:platformFees.cases.silenceIndependent')
            : undefined,
      },
    ]
  }
  const lateShareText =
    isWhole(late.penaltyPercent) && isWhole(percent)
      ? t(
          'admin:platformFees.rules.lateIncident',
          lateSplit(value, lateRule.penaltyPercent)
        )
      : undefined
  const changed = editing
    ? {
        percent: editing.percent !== value,
        late: lateText(editing.late) !== lateText(lateRule),
        noResponse:
          noResponseText(editing.noResponse) !== noResponseText(noResponseRule),
      }
    : { percent: false, late: false, noResponse: false }
  const changedCount = Object.values(changed).filter(Boolean).length
  // Closing with typed changes asks first, the same as leaving the policy page
  const askClose = () =>
    editing?.percent != null && changedCount > 0
      ? setConfirmDiscard(true)
      : setEditing(null)
  // A service that already has a fee needs at least one changed term before review
  const unchanged = editing?.percent != null && changedCount === 0
  function lateText(rule: LateRule | null | undefined) {
    return rule ? lateTimeline(rule) : '—'
  }
  function noResponseText(rule: NoResponseRule | null | undefined) {
    return rule
      ? t('admin:platformFees.noResponseValue', {
          ...rule,
          platformPercent: 100 - rule.refundPercent - rule.expertPercent,
        })
      : '—'
  }
  const partLabel = (part: Exclude<Scope, 'all'>) =>
    t(
      part === 'percent'
        ? 'admin:platformFees.percent'
        : part === 'late'
          ? 'admin:platformFees.late'
          : 'admin:platformFees.noResponse'
    )
  // One small action per term, named for screen readers by term and service
  const editButton = (row: PlatformFee, part: Exclude<Scope, 'all'>) => (
    <button
      key={part}
      type="button"
      onClick={() => open(row, part)}
      aria-label={`${t(`admin:platformFees.editButtons.${part}`)} · ${row.serviceName}`}
      className="text-accent-text hover:bg-accent-soft inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold"
    >
      <Pencil size={14} aria-hidden="true" />
      {t(`admin:platformFees.editButtons.${part}`)}
    </button>
  )
  const withdraw = (row: PlatformFee) =>
    cancel
      .mutateAsync(row.serviceCode)
      .then(() =>
        setToast(t('admin:platformFees.cancelled', { name: row.serviceName }))
      )
      .catch(failed)
      .finally(() => setWithdrawing(null))

  return (
    <AdminLayout
      {...nav}
      section="platformFees"
      breadcrumb={t('admin:navigation.platformFees')}
    >
      <PageHeader
        title={t('admin:platformFees.title')}
        help={t('admin:platformFees.description')}
        helpLabel={t('admin:platformFees.helpLabel')}
        actions={
          <button
            type="button"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
            className="btn btn-press btn-secondary"
          >
            <RefreshCw
              size={16}
              className={query.isFetching ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            {t('admin:listUi.refresh')}
          </button>
        }
      />

      <div className="mt-7 grid gap-5">
        {paged.rows.map((row) => (
          <article key={row.serviceCode} className="paper min-w-0">
            <header className="border-border-subtle flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 sm:px-6">
              <h2 className="text-h3 text-fg-strong">{row.serviceName}</h2>
              {row.percent != null && (
                <button
                  type="button"
                  className="btn btn-press btn-ghost min-h-9 px-3 text-sm"
                  onClick={() => setHistoryOf(row)}
                  aria-label={t('admin:platformFees.history.openFor', {
                    name: row.serviceName,
                  })}
                >
                  <History size={16} aria-hidden="true" />
                  {t('admin:platformFees.history.open')}
                </button>
              )}
            </header>
            <div className="grid xl:grid-cols-[minmax(13rem,1fr)_minmax(0,2.4fr)]">
              <section className="bg-sunken/30 border-border-subtle flex flex-col border-b px-5 py-5 sm:px-6 xl:border-r xl:border-b-0">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-fg-strong text-sm font-semibold">
                    {t('admin:platformFees.percent')}
                  </h3>
                  {row.percent != null && editButton(row, 'percent')}
                </div>
                {row.percent == null ? (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <span className="text-warning text-sm font-semibold">
                      {t('admin:platformFees.notSet')}
                    </span>
                    <button
                      type="button"
                      className="btn btn-press btn-primary min-h-9 px-3 text-sm"
                      onClick={() => open(row)}
                      aria-label={t('admin:platformFees.setFor', {
                        name: row.serviceName,
                      })}
                    >
                      {t('admin:platformFees.set')}
                    </button>
                  </div>
                ) : (
                  <>
                    <dl className="mt-5 grid grid-cols-2 gap-4">
                      <div>
                        <dt className="text-fg-muted text-xs">
                          {t('admin:platformFees.who.platform')}
                        </dt>
                        <dd className="num text-fg-strong mt-1 text-3xl font-semibold">
                          {row.percent}%
                        </dd>
                      </div>
                      <div className="text-right">
                        <dt className="text-fg-muted text-xs">
                          {t('admin:platformFees.who.expert')}
                        </dt>
                        <dd className="num text-accent-text mt-1 text-3xl font-semibold">
                          {100 - row.percent}%
                        </dd>
                      </div>
                    </dl>
                    <div
                      aria-hidden="true"
                      className="bg-sunken mt-4 flex h-2 overflow-hidden rounded-full"
                    >
                      <span
                        className="bg-fg-muted/50 h-full"
                        style={{ width: `${row.percent}%` }}
                      />
                      <span
                        className="bg-accent h-full"
                        style={{ width: `${100 - row.percent}%` }}
                      />
                    </div>
                    <span className="bg-paper text-fg-muted border-border-subtle mt-4 self-start rounded-md border px-2 py-1 text-xs">
                      {row.percent === DEFAULT_PERCENT
                        ? t('admin:platformFees.isDefault')
                        : t('admin:platformFees.defaultIs', {
                            percent: DEFAULT_PERCENT,
                          })}
                    </span>
                  </>
                )}
                {row.effectiveFrom && (
                  <div className="mt-5 flex flex-1 flex-col justify-end">
                    <dl className="border-border-subtle mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-sm">
                      <dt className="text-fg-muted flex items-center gap-2">
                        <CalendarDays size={15} aria-hidden="true" />
                        {t('admin:platformFees.effectiveFrom')}
                      </dt>
                      <dd className="num text-fg-strong font-medium whitespace-nowrap">
                        {formatDate(row.effectiveFrom)}
                      </dd>
                    </dl>
                  </div>
                )}
              </section>
              <section className="min-w-0 px-5 py-5 sm:px-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-fg-strong text-sm font-semibold">
                    {t('admin:platformFees.splitColumn')}
                  </h3>
                  {row.percent != null && (
                    <div className="flex flex-wrap items-center gap-1">
                      {editButton(row, 'late')}
                      {editButton(row, 'noResponse')}
                    </div>
                  )}
                </div>
                {row.percent == null || !row.late || !row.noResponse ? (
                  <p className="text-fg-muted mt-3">—</p>
                ) : (
                  <Scenarios
                    items={scenarios(row.percent, row.late, row.noResponse)}
                    separated
                  />
                )}
                {row.late && lateDrifts(row.late) && (
                  <p className="text-warning mt-2 text-xs font-semibold">
                    {t('admin:platformFees.agreed.late', {
                      percent: DEFAULT_LATE.penaltyPercent,
                    })}
                  </p>
                )}
                {row.noResponse && silenceDrifts(row.noResponse) && (
                  <p className="text-warning mt-2 text-xs font-semibold">
                    {t('admin:platformFees.agreed.silence', {
                      refund: DEFAULT_NO_RESPONSE.refundPercent,
                      expert: DEFAULT_NO_RESPONSE.expertPercent,
                    })}
                  </p>
                )}
              </section>
            </div>
            {row.pending && (
              <div className="border-border-subtle flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 sm:px-6">
                <div className="text-sm">
                  <p className="text-accent-text font-semibold">
                    {t('admin:platformFees.pending')}
                  </p>
                  <p className="text-fg-muted">
                    {t('admin:platformFees.pendingValue', {
                      percent: row.pending.percent,
                      date: formatDate(row.pending.effectiveFrom),
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-press btn-ghost min-h-9 px-3 text-sm"
                  disabled={cancel.isPending}
                  onClick={() => setWithdrawing(row)}
                  aria-label={t('admin:platformFees.cancelFor', {
                    name: row.serviceName,
                  })}
                >
                  {t('admin:platformFees.cancelPending')}
                </button>
              </div>
            )}
          </article>
        ))}
        {query.isLoading && (
          <div role="status" className="paper h-64 motion-safe:animate-pulse">
            <span className="sr-only">{t('common:loading')}</span>
          </div>
        )}
        {!query.isLoading && rows.length === 0 && (
          <div className="paper text-fg-muted px-5 py-10 text-center">
            {query.error ? (
              <LoadError error={query.error} />
            ) : (
              <EmptyState
                appearance="accent"
                title={t('admin:platformFees.empty')}
              />
            )}
          </div>
        )}
      </div>
      {!query.isLoading && !query.error && paged.pageCount > 1 && (
        <Pagination
          page={paged.page}
          pageSize={paged.pageSize}
          total={paged.total}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
        />
      )}

      {editing && (
        <Modal
          size="lg"
          title={
            scope === 'all' ? t('admin:platformFees.title') : partLabel(scope)
          }
          bodyClassName="[&_input]:border-border-subtle [&_input:focus]:border-fg-muted [&_input:focus-visible]:border-fg-muted [&_button[aria-haspopup]]:border-border-subtle"
          titleAddon={
            <HelpTip label={t('admin:platformFees.helpLabel')}>
              {scope === 'late'
                ? t('admin:platformFees.lateHelp', { maxHours: MAX_LATE_HOURS })
                : scope === 'noResponse'
                  ? t('admin:platformFees.noResponseHelp', {
                      maxDays: MAX_NO_RESPONSE_DAYS,
                    })
                  : needsDate
                    ? t('admin:platformFees.dialogHelp')
                    : t('admin:platformFees.firstFeeHelp')}
            </HelpTip>
          }
          onClose={askClose}
          preventClose={save.isPending}
          onSubmit={() => {
            if (reviewing) return confirm()
            if (!valid || unchanged) return
            setSaveError(null)
            setReviewing(true)
          }}
          footer={
            reviewing ? (
              <>
                <button
                  type="button"
                  autoFocus
                  disabled={save.isPending}
                  onClick={() => setReviewing(false)}
                  className="btn btn-press btn-secondary"
                >
                  {t('admin:platformFees.backToEdit')}
                </button>
                <button
                  type="submit"
                  disabled={save.isPending}
                  className="btn btn-press btn-primary"
                >
                  {save.isPending && (
                    <LoaderCircle
                      size={16}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  )}
                  {t('admin:platformFees.confirmSave')}
                </button>
              </>
            ) : (
              <>
                {unchanged && (
                  <span
                    id="fee-unchanged"
                    className="text-fg-muted mr-auto self-center text-sm"
                  >
                    {t('admin:platformFees.unchanged')}
                  </span>
                )}
                <button
                  type="button"
                  onClick={askClose}
                  className="btn btn-press btn-secondary"
                >
                  {t('common:actions.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={!valid || unchanged}
                  aria-describedby={unchanged ? 'fee-unchanged' : undefined}
                  className="btn btn-press btn-primary"
                >
                  {t('admin:platformFees.review')}
                </button>
              </>
            )
          }
        >
          <div className="bg-info-soft text-info mt-4 flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-semibold">
            <BriefcaseBusiness
              size={18}
              aria-hidden="true"
              className="shrink-0"
            />
            {editing.serviceName}
          </div>
          {reviewing ? (
            <table className="mt-4 w-full text-sm">
              <caption className="text-fg-strong mb-2 text-left font-semibold">
                {t('admin:platformFees.reviewTitle')}
                <span className="text-fg-muted ml-2 font-normal">
                  {t('admin:platformFees.reviewChanged', {
                    count: changedCount,
                  })}
                </span>
              </caption>
              <thead className="text-fg-muted">
                <tr className="[&>th]:py-1 [&>th]:pr-4 [&>th]:text-left [&>th]:font-semibold">
                  <th scope="col">
                    <span className="sr-only">
                      {t('admin:platformFees.reviewItem')}
                    </span>
                  </th>
                  <th scope="col">{t('admin:platformFees.reviewBefore')}</th>
                  <th scope="col">{t('admin:platformFees.reviewAfter')}</th>
                </tr>
              </thead>
              <tbody className="[&>tr]:border-border-subtle [&_td]:py-2 [&_td]:pr-4 [&_td]:align-top [&_th]:py-2 [&_th]:pr-4 [&_th]:text-left [&_th]:align-top [&_th]:font-semibold [&>tr]:border-t">
                {shows('percent') && (
                  <tr
                    className={
                      changed.percent ? 'bg-accent-soft' : 'text-fg-muted'
                    }
                  >
                    <th scope="row">{t('admin:platformFees.percent')}</th>
                    <td className="num">
                      {editing.percent == null ? '—' : `${editing.percent}%`}
                    </td>
                    <td className="num text-fg-strong font-semibold">{`${value}%`}</td>
                  </tr>
                )}
                {shows('late') && (
                  <tr
                    className={
                      changed.late ? 'bg-accent-soft' : 'text-fg-muted'
                    }
                  >
                    <th scope="row">{t('admin:platformFees.late')}</th>
                    <td className="num">
                      <Clauses text={lateText(editing.late)} />
                    </td>
                    <td className="num text-fg-strong">
                      <Clauses text={lateText(lateRule)} />
                      {lateShareText && (
                        <p className="text-fg-muted mt-1">{lateShareText}</p>
                      )}
                    </td>
                  </tr>
                )}
                {shows('noResponse') && (
                  <tr
                    className={
                      changed.noResponse ? 'bg-accent-soft' : 'text-fg-muted'
                    }
                  >
                    <th scope="row">{t('admin:platformFees.noResponse')}</th>
                    <td className="num">
                      <Clauses text={noResponseText(editing.noResponse)} />
                    </td>
                    <td className="num text-fg-strong">
                      <Clauses text={noResponseText(noResponseRule)} />
                    </td>
                  </tr>
                )}
                <tr className="bg-accent-soft">
                  <th scope="row">
                    {t('admin:platformFees.effectiveOnLabel')}
                  </th>
                  <td>—</td>
                  <td className="num text-fg-strong font-semibold">
                    {needsDate
                      ? formatDate(effectiveOn)
                      : t('admin:platformFees.reviewNow')}
                  </td>
                </tr>
                <tr className="bg-accent-soft">
                  <th scope="row">{t('admin:platformFees.reasonLabel')}</th>
                  <td>—</td>
                  <td className="text-fg-strong wrap-break-word whitespace-pre-wrap">
                    {reason.trim()}
                  </td>
                </tr>
              </tbody>
            </table>
          ) : (
            <>
              {saveError && (
                <p
                  role="alert"
                  className="bg-danger-soft text-danger rounded-control mt-4 px-3 py-2 text-sm font-semibold"
                >
                  {saveError}
                </p>
              )}
              {shows('percent') && (
                <div className="bg-accent-soft mt-4 flex flex-col gap-3 rounded-xl p-4 text-sm font-semibold">
                  <label
                    htmlFor="fee-percent"
                    className="text-accent-text flex items-center gap-2"
                  >
                    <Percent size={17} aria-hidden="true" />
                    {t('admin:platformFees.percentLabel', { max: maxPercent })}
                  </label>
                  <input
                    id="fee-percent"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={percent}
                    onChange={(e) => setPercent(e.target.value)}
                    aria-invalid={!!percentError}
                    aria-describedby={
                      percentError ? 'fee-percent-error' : 'fee-percent-share'
                    }
                    className="border-border-control focus:border-fg-muted rounded-control bg-paper aria-[invalid=true]:border-danger h-11 border px-3 py-2 text-sm font-normal outline-none"
                  />
                  {percentError ? (
                    <span
                      id="fee-percent-error"
                      className="text-danger font-normal"
                    >
                      {percentError}
                    </span>
                  ) : (
                    isWhole(percent) && (
                      <span
                        id="fee-percent-share"
                        className="text-accent-text bg-paper self-start rounded-md px-3 py-2 text-sm font-semibold"
                      >
                        {t('admin:platformFees.expertShare', {
                          percent: Math.max(0, 100 - value),
                        })}
                      </span>
                    )
                  )}
                  {percent !== String(DEFAULT_PERCENT) && (
                    <button
                      type="button"
                      onClick={() => setPercent(String(DEFAULT_PERCENT))}
                      className="text-accent-text self-start text-sm font-semibold underline-offset-4 hover:underline"
                    >
                      {t('admin:platformFees.useDefault', {
                        percent: DEFAULT_PERCENT,
                      })}
                    </button>
                  )}
                </div>
              )}
              {shows('late') && (
                <RuleFields
                  open={scope === 'late'}
                  legend={t('admin:platformFees.late')}
                  help={t('admin:platformFees.lateHelp', {
                    maxHours: MAX_LATE_HOURS,
                  })}
                  fields={LATE_FIELDS}
                  label={(field) => t(`admin:platformFees.lateFields.${field}`)}
                  draft={late}
                  onChange={(field, text) =>
                    setLate((d) => ({ ...d, [field]: text }))
                  }
                  error={lateError}
                  note={lateShareText}
                  summary={lateValid ? lateTimeline(lateRule) : ''}
                  restore={
                    isWhole(late.penaltyPercent) && lateDrifts(lateRule)
                      ? {
                          label: t('admin:platformFees.agreed.useLate', {
                            percent: DEFAULT_LATE.penaltyPercent,
                          }),
                          onClick: () =>
                            setLate((d) => ({
                              ...d,
                              penaltyPercent: String(
                                DEFAULT_LATE.penaltyPercent
                              ),
                            })),
                        }
                      : undefined
                  }
                />
              )}
              {shows('noResponse') && (
                <RuleFields
                  open={scope === 'noResponse'}
                  legend={t('admin:platformFees.noResponse')}
                  help={t('admin:platformFees.noResponseHelp', {
                    maxDays: MAX_NO_RESPONSE_DAYS,
                  })}
                  fields={NO_RESPONSE_FIELDS}
                  label={(field) =>
                    t(`admin:platformFees.noResponseFields.${field}`)
                  }
                  draft={noResponse}
                  onChange={(field, text) =>
                    setNoResponse((d) => ({ ...d, [field]: text }))
                  }
                  error={noResponseError}
                  summary={
                    noResponseValid ? noResponseText(noResponseRule) : ''
                  }
                  restore={
                    noResponseValid && silenceDrifts(noResponseRule)
                      ? {
                          label: t('admin:platformFees.agreed.useSilence', {
                            refund: DEFAULT_NO_RESPONSE.refundPercent,
                            expert: DEFAULT_NO_RESPONSE.expertPercent,
                          }),
                          onClick: () =>
                            setNoResponse((d) => ({
                              ...d,
                              refundPercent: String(
                                DEFAULT_NO_RESPONSE.refundPercent
                              ),
                              expertPercent: String(
                                DEFAULT_NO_RESPONSE.expertPercent
                              ),
                            })),
                        }
                      : undefined
                  }
                  note={t('admin:platformFees.rules.platformKeeps', {
                    percent: Math.max(
                      0,
                      100 -
                        noResponseRule.refundPercent -
                        noResponseRule.expertPercent
                    ),
                  })}
                />
              )}
              {needsDate && (
                <div className="border-border-subtle mt-4 flex flex-col gap-2 border-t pt-3 text-sm font-semibold">
                  <span className="flex items-center gap-2">
                    <label
                      htmlFor="fee-effective-on"
                      className="text-info flex items-center gap-2"
                    >
                      <CalendarDays size={17} aria-hidden="true" />
                      {t('admin:platformFees.effectiveOnLabel')}
                    </label>
                    <HelpTip
                      label={t('common:helpFor', {
                        topic: t('admin:platformFees.effectiveOnLabel'),
                      })}
                    >
                      {t('admin:platformFees.effectiveOnHelp', {
                        days: editing.noticeDays,
                        date: formatDate(editing.earliestEffectiveOn),
                      })}
                    </HelpTip>
                  </span>
                  <DatePicker
                    id="fee-effective-on"
                    name="effectiveOn"
                    min={editing.earliestEffectiveOn}
                    max={null}
                    value={effectiveOn}
                    onChange={setEffectiveOn}
                    error={dateError ?? undefined}
                    errorId="fee-date-error"
                    floating
                  />
                  {dateError && (
                    <span
                      id="fee-date-error"
                      className="text-danger font-normal"
                    >
                      {dateError}
                    </span>
                  )}
                </div>
              )}
              <div className="border-border-subtle mt-4 flex flex-col gap-2 border-t pt-3 text-sm font-semibold">
                <label
                  htmlFor="fee-reason"
                  className="text-fg-strong flex items-center gap-2"
                >
                  <MessageSquareText
                    size={17}
                    className="text-accent-text"
                    aria-hidden="true"
                  />
                  {t('admin:expertPolicy.reason')}
                </label>
                <textarea
                  id="fee-reason"
                  required
                  rows={2}
                  maxLength={MAX_REASON_LENGTH}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="border-border-control focus:border-fg-muted rounded-control bg-paper min-h-24 resize-none border px-3 py-3 text-sm font-normal outline-none"
                />
              </div>
              {/* Every case recomputed from the values being typed, so a change shows its effect on money */}
              {(valid ||
                (editing.percent != null &&
                  editing.late &&
                  editing.noResponse)) && (
                <details className="border-border-subtle bg-sunken/50 group/preview mt-5 rounded-lg border px-4 py-2">
                  <summary
                    id="fee-preview"
                    className="text-fg-strong focus-visible:outline-fg-muted flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold outline-none focus-visible:outline-2 [&::-webkit-details-marker]:hidden"
                  >
                    <span className="flex items-center gap-2">
                      <ChartPie
                        size={17}
                        aria-hidden="true"
                        className="text-accent-text"
                      />
                      {valid
                        ? t('admin:platformFees.cases.preview')
                        : t('admin:platformFees.cases.previewStale')}
                    </span>
                    <ChevronDown
                      size={16}
                      aria-hidden="true"
                      className="text-fg-muted transition-transform group-open/preview:rotate-180"
                    />
                  </summary>
                  <div className={valid ? undefined : 'opacity-60'}>
                    <Scenarios
                      items={
                        valid
                          ? scenarios(value, lateRule, noResponseRule)
                          : scenarios(
                              editing.percent!,
                              editing.late!,
                              editing.noResponse!
                            )
                      }
                    />
                  </div>
                </details>
              )}
              {valid &&
                editing.percent != null &&
                editing.percent !== value && (
                  <table className="mt-4 w-full text-sm">
                    <caption className="text-fg-strong mb-2 text-left font-semibold">
                      {t('admin:platformFees.example')}
                    </caption>
                    <thead className="text-fg-muted">
                      <tr className="[&>th]:py-1 [&>th]:text-left [&>th]:font-semibold">
                        <th scope="col">
                          {t('admin:platformFees.examplePrice')}
                        </th>
                        <th scope="col">
                          {t('admin:platformFees.exampleNet')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {SAMPLE_PRICES.map((price) => (
                        <tr key={price} className="[&>td]:py-1">
                          <td className="num">{format.money(price)}</td>
                          <td className="num">
                            {`${format.money(netOf(price, editing.percent!))} → ${format.money(netOf(price, value))}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
            </>
          )}
        </Modal>
      )}
      {confirmDiscard && (
        <Modal
          title={t('admin:platformFees.discardTitle')}
          description={t('admin:platformFees.discardBody')}
          onClose={() => setConfirmDiscard(false)}
          footer={
            <>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmDiscard(false)}
                className="btn btn-press btn-secondary"
              >
                {t('admin:platformFees.keepEditing')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscard(false)
                  setEditing(null)
                }}
                className="btn btn-press btn-danger"
              >
                {t('admin:platformFees.discard')}
              </button>
            </>
          }
        />
      )}
      {withdrawing?.pending && (
        <Modal
          title={t('admin:platformFees.confirmCancelTitle', {
            name: withdrawing.serviceName,
          })}
          description={t('admin:platformFees.confirmCancelBody', {
            percent: withdrawing.pending.percent,
            date: formatDate(withdrawing.pending.effectiveFrom),
            current: withdrawing.percent,
          })}
          onClose={() => setWithdrawing(null)}
          preventClose={cancel.isPending}
          footer={
            <>
              <button
                type="button"
                autoFocus
                onClick={() => setWithdrawing(null)}
                disabled={cancel.isPending}
                className="btn btn-press btn-secondary"
              >
                {t('admin:platformFees.keepPending')}
              </button>
              <button
                type="button"
                disabled={cancel.isPending}
                onClick={() => void withdraw(withdrawing)}
                className="btn btn-press btn-danger"
              >
                {t('admin:platformFees.cancelPending')}
              </button>
            </>
          }
        />
      )}
      {historyOf && (
        <PlatformFeeHistory
          serviceCode={historyOf.serviceCode}
          serviceName={historyOf.serviceName}
          onClose={() => setHistoryOf(null)}
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </AdminLayout>
  )
}
