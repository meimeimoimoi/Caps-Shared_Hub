import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useTableSort } from '@/hooks/useTableSort'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { useCallback, useEffect, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api-client'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { FormField } from '@/components/ui/forms/form-field'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { useAuthStore } from '@/features/auth'
import {
  ClipboardCheck,
  ChevronDown,
  History,
  RefreshCw,
  Hourglass,
  RotateCcw,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { adminKeys } from '../../features/expert-vetting/api/queryKeys'
import {
  getExpertPolicy,
  getExpertPolicyHistory,
  updateExpertPolicy,
  type PolicySetting,
  type PolicySettingKey,
} from '../../features/expert-vetting/api/policyApi'
import { formatDateTime } from '../../features/expert-vetting/utils/applications'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'

const SAVE_ERRORS = [
  'POLICY_SETTING_OUT_OF_RANGE',
  'POLICY_REASON_REQUIRED',
  'POLICY_REASON_TOO_LONG',
  'UNKNOWN_POLICY_SETTING',
  'POLICY_EXPECTED_VALUE_REQUIRED',
  'POLICY_CHANGED',
  'POLICY_RANGE_INVERTED',
  'POLICY_SETTING_STEP',
] as const
type SaveError = (typeof SAVE_ERRORS)[number]
const isSaveError = (code?: string): code is SaveError =>
  (SAVE_ERRORS as readonly (string | undefined)[]).includes(code)

/** A tile is one setting, or a min/max pair edited side by side and checked against each other */
type Row =
  | { single: PolicySettingKey }
  | {
      range: 'fee'
      min: PolicySettingKey
      max: PolicySettingKey
    }

type Group = { id: 'review' | 'reapply' | 'pricing'; rows: Row[] }

const GROUPS: Group[] = [
  {
    id: 'review',
    rows: [
      { single: 'MinYearsExperience' },
      { single: 'MaxInformationRequests' },
      { single: 'SupplementDays' },
      { single: 'ReviewClaimHours' },
      { single: 'ReviewSlaDays' },
      { single: 'FinalApprovalDays' },
    ],
  },
  {
    id: 'reapply',
    rows: [
      { single: 'ReapplyNotEligibleDays' },
      { single: 'ReapplyCompetencyFailDays' },
    ],
  },
  {
    id: 'pricing',
    rows: [
      { range: 'fee', min: 'PricingMinFee', max: 'PricingMaxFee' },
      // No turnaround range: every case is due one working day after acceptance (meeting of 2026-11-11)
      { single: 'PriceChangeWarningPercent' },
      { single: 'PlatformFeeNoticeDays' },
    ],
  },
]

const MONEY_KEYS: PolicySettingKey[] = ['PricingMinFee', 'PricingMaxFee']

/** Each group has its own icon; the header band is neutral so colour keeps meaning state, not group */
const GROUP_HEADER = 'bg-sunken text-fg-strong'
const GROUP_BADGE = 'bg-accent-soft text-accent-text'
const GROUP_TONE: Record<
  Group['id'],
  { icon: LucideIcon; header: string; badge: string }
> = {
  review: { icon: ClipboardCheck, header: GROUP_HEADER, badge: GROUP_BADGE },
  reapply: { icon: Hourglass, header: GROUP_HEADER, badge: GROUP_BADGE },
  pricing: { icon: Wallet, header: GROUP_HEADER, badge: GROUP_BADGE },
}

const chip =
  'num inline-flex items-center gap-1 rounded-control px-2.5 py-1 text-sm font-medium whitespace-nowrap'

// Shortest reason accepted for a policy change, so the audit trail explains it
const MIN_REASON_LENGTH = 10

/** Expert policy values a System Admin changes without a restart; every change keeps its reason (BR-E29).
 * Settings are edited as tiles, reviewed and confirmed in a modal, and the change log sits at the bottom. */
export default function AdminExpertPolicyPage() {
  const nav = useAdminNav()
  const { t, i18n } = useTranslation(['admin', 'common'])
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const userName = useAuthStore((s) => s.user?.name)
  const [drafts, setDrafts] = useState<
    Partial<Record<PolicySettingKey, string>>
  >({})
  const [focused, setFocused] = useState<PolicySettingKey | null>(null)
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])

  const policyKey = [...adminKeys.all, 'expert-policy'] as const
  const historyKey = [...adminKeys.all, 'expert-policy-history'] as const
  const policy = useQuery({
    queryKey: policyKey,
    queryFn: ({ signal }) => getExpertPolicy(signal),
  })
  const history = useQuery({
    queryKey: historyKey,
    queryFn: ({ signal }) => getExpertPolicyHistory(signal),
  })
  const save = useMutation({
    mutationFn: (input: {
      values: Partial<Record<PolicySettingKey, number>>
      expected: Partial<Record<PolicySettingKey, number>>
      reason: string
    }) => updateExpertPolicy(input.values, input.expected, input.reason),
    onSuccess: async (settings) => {
      qc.setQueryData(policyKey, settings)
      await qc.invalidateQueries({ queryKey: historyKey })
    },
  })

  const settings = policy.data ?? []
  const byKey = new Map(settings.map((s) => [s.key, s]))
  const numberFormat = new Intl.NumberFormat(i18n.language)
  const show = (key: PolicySettingKey, n: number) =>
    MONEY_KEYS.includes(key) ? numberFormat.format(n) : String(n)
  const unit = (key: PolicySettingKey) =>
    t(`admin:expertPolicy.settings.${key}.unit`)
  const label = (key: PolicySettingKey) =>
    t(`admin:expertPolicy.settings.${key}.label`)

  const valueOf = (s: PolicySetting) => drafts[s.key] ?? String(s.value)
  const outOfRange = (s: PolicySetting) => {
    const raw = valueOf(s)
    const n = Number(raw)
    return (
      raw.trim() === '' ||
      !Number.isInteger(n) ||
      n < s.minValue ||
      n > s.maxValue
    )
  }
  const inverted = (row: Row) => {
    if (!('range' in row)) return false
    const lo = byKey.get(row.min)
    const hi = byKey.get(row.max)
    if (!lo || !hi || outOfRange(lo) || outOfRange(hi)) return false
    return Number(valueOf(lo)) > Number(valueOf(hi))
  }
  const rows = GROUPS.flatMap((g) => g.rows)
  const isDirty = (s: PolicySetting) =>
    drafts[s.key] !== undefined && valueOf(s) !== String(s.value)
  const changed = settings.filter(
    (s) => !outOfRange(s) && Number(valueOf(s)) !== s.value
  )
  const pending = settings.filter(isDirty)
  // Leaving with edits in the pending bar would drop them silently: ask first
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      pending.length > 0 &&
      !save.isPending &&
      currentLocation.pathname !== nextLocation.pathname
  )
  const hasPending = pending.length > 0
  useEffect(() => {
    if (!hasPending) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasPending])
  const hasInvalid = settings.some(outOfRange) || rows.some(inverted)
  const canReview = changed.length > 0 && !hasInvalid
  const reasonShort = reason.trim().length < MIN_REASON_LENGTH
  const canSave = canReview && !reasonShort && !save.isPending

  const setDraft = (key: PolicySettingKey, raw: string) =>
    // Digits only: grouping separators shown while not editing must not reach the value
    setDrafts((d) => ({ ...d, [key]: raw.replace(/\D/g, '') }))
  const discard = () => {
    setDrafts({})
    setReason('')
    setConfirmDiscard(false)
  }
  // Dropping several edits at once is asked first; a single edit is cheap to redo
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const askDiscard = () =>
    pending.length > 1 ? setConfirmDiscard(true) : discard()
  const closeConfirm = () => {
    if (save.isPending) return
    setConfirming(false)
    setSaveError(null)
  }

  const submit = () => {
    if (!canSave) return
    setSaveError(null)
    const values = Object.fromEntries(
      changed.map((s) => [s.key, Number(valueOf(s))])
    )
    // The values as read, so the server refuses the save if someone else changed them meanwhile
    const expected = Object.fromEntries(changed.map((s) => [s.key, s.value]))
    save
      .mutateAsync({ values, expected, reason })
      .then(() => {
        setDrafts({})
        setReason('')
        setConfirming(false)
        setToast(t('admin:expertPolicy.saved'))
      })
      .catch((err: unknown) => {
        const message =
          err instanceof ApiError && isSaveError(err.code)
            ? t(`admin:expertPolicy.errors.${err.code}`)
            : t('admin:expertPolicy.errors.failed')
        if (err instanceof ApiError && err.code === 'POLICY_CHANGED') {
          // Show the other admin's values; the reason being typed is kept for the next try
          setDrafts({})
          setConfirming(false)
          setToast(errorToast(message))
          void qc.invalidateQueries({ queryKey: policyKey })
          void qc.invalidateQueries({ queryKey: historyKey })
          return
        }
        setSaveError(message)
      })
  }

  const actor = (id: string | null) =>
    !id
      ? ''
      : id === userId
        ? t('admin:expertPolicy.youNamed', { name: userName ?? '' })
        : t('admin:expertPolicy.ui.otherAdmin')

  const historySort = useTableSort(
    history.data ?? [],
    {
      time: (r) => Date.parse(r.changedAt),
      setting: (r) => label(r.key),
      reason: (r) => r.reason,
      actor: (r) => actor(r.changedByUserId),
    },
    { key: 'time', direction: 'desc' }
  )
  const historyPaged = usePagination(
    historySort.rows,
    JSON.stringify(historySort.sort)
  )
  const field = (s: PolicySetting, ariaLabel?: string) => {
    const bad = outOfRange(s)
    const raw = valueOf(s)
    const display =
      focused === s.key || bad || raw === '' ? raw : show(s.key, Number(raw))
    const money = MONEY_KEYS.includes(s.key)
    return (
      <div
        className={cn(
          'rounded-control bg-paper flex h-11 shrink-0 items-center border transition-colors',
          'compound-field focus-within:border-accent focus-within:ring-accent-soft focus-within:ring-2',
          bad
            ? 'border-danger'
            : isDirty(s)
              ? 'border-accent'
              : 'border-border-control'
        )}
      >
        <input
          id={`policy-${s.key}`}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label={ariaLabel}
          aria-invalid={bad}
          aria-describedby={bad ? `policy-${s.key}-error` : undefined}
          value={display}
          onFocus={() => setFocused(s.key)}
          onBlur={() => setFocused(null)}
          onChange={(e) => setDraft(s.key, e.target.value)}
          className={cn(
            'num text-fg-strong h-full bg-transparent pl-3 text-right font-semibold outline-none',
            money ? 'w-28' : 'w-20'
          )}
        />
        <span className="text-fg-muted pr-3 pl-1.5 text-sm">{unit(s.key)}</span>
      </div>
    )
  }

  const errorFor = (s: PolicySetting) =>
    outOfRange(s) && (
      <p id={`policy-${s.key}-error`} className="text-danger text-xs">
        {t('admin:expertPolicy.outOfRange', {
          min: show(s.key, s.minValue),
          max: show(s.key, s.maxValue),
        })}
      </p>
    )

  const helpFor = (s: PolicySetting) =>
    t(`admin:expertPolicy.settings.${s.key}.help`, {
      defaultValue: show(s.key, s.defaultValue),
      min: show(s.key, s.minValue),
      max: show(s.key, s.maxValue),
    })

  /** The default value; when the input differs from it, clicking it puts the default back */
  const defaultCell = (items: PolicySetting[], text: string) => {
    const differs = items.some(
      (s) => valueOf(s) === '' || Number(valueOf(s)) !== s.defaultValue
    )
    if (!differs)
      return <span className={cn(chip, 'bg-sunken text-fg')}>{text}</span>
    return (
      <button
        type="button"
        title={t('admin:expertPolicy.resetDefault', { value: text })}
        onClick={() =>
          setDrafts((d) => ({
            ...d,
            ...Object.fromEntries(
              items.map((s) => [s.key, String(s.defaultValue)])
            ),
          }))
        }
        className={cn(
          chip,
          'bg-accent-soft text-accent-text action-hover transition-colors'
        )}
      >
        <RotateCcw size={13} aria-hidden="true" />
        {text}
      </button>
    )
  }

  const currentNote = (dirty: boolean, text: string) =>
    dirty && (
      <span className={cn(chip, 'bg-warning-soft text-warning')}>
        {t('admin:expertPolicy.currentValue', { value: text })}
      </span>
    )

  const rowClass = (dirty: boolean) =>
    cn(
      'align-middle [&>td]:px-5 [&>td]:py-3',
      dirty ? 'bg-accent-soft/40' : 'data-row'
    )

  const renderRow = (row: Row) => {
    if ('single' in row) {
      const s = byKey.get(row.single)
      if (!s) return null
      const u = unit(s.key)
      return (
        <tr key={s.key} className={rowClass(isDirty(s))}>
          <td>
            <div className="flex items-center gap-1.5">
              <label
                htmlFor={`policy-${s.key}`}
                className="text-fg-strong font-medium"
              >
                {label(s.key)}
              </label>
              <HelpTip label={label(s.key)}>{helpFor(s)}</HelpTip>
            </div>
          </td>
          <td data-label={t('admin:expertPolicy.columns.value')}>
            <div className="flex flex-col items-start gap-1">
              {field(s)}
              {errorFor(s)}
              {currentNote(isDirty(s), `${show(s.key, s.value)} ${u}`)}
            </div>
          </td>
          <td
            data-label={t('admin:expertPolicy.columns.default')}
            className="num"
          >
            {defaultCell([s], `${show(s.key, s.defaultValue)} ${u}`)}
          </td>
        </tr>
      )
    }
    const lo = byKey.get(row.min)
    const hi = byKey.get(row.max)
    if (!lo || !hi) return null
    const title = t(`admin:expertPolicy.ranges.${row.range}`)
    const dirty = isDirty(lo) || isDirty(hi)
    const u = unit(hi.key)
    return (
      <tr key={row.range} className={rowClass(dirty)}>
        <td>
          <div className="flex items-center gap-1.5">
            <span
              id={`policy-range-${row.range}`}
              className="text-fg-strong font-medium"
            >
              {title}
            </span>
            <HelpTip label={title}>
              {helpFor(lo)}
              <span className="mt-2 block">{helpFor(hi)}</span>
            </HelpTip>
          </div>
        </td>
        <td data-label={t('admin:expertPolicy.columns.value')}>
          <div
            role="group"
            aria-labelledby={`policy-range-${row.range}`}
            className="flex flex-col items-start gap-1"
          >
            <div className="flex flex-wrap items-center gap-2">
              {field(lo, label(lo.key))}
              <span aria-hidden="true" className="text-fg-muted">
                –
              </span>
              {field(hi, label(hi.key))}
            </div>
            {errorFor(lo)}
            {errorFor(hi)}
            {inverted(row) && (
              <p className="text-danger text-xs">
                {t('admin:expertPolicy.rangeInverted')}
              </p>
            )}
            {currentNote(
              dirty,
              `${show(lo.key, lo.value)}–${show(hi.key, hi.value)} ${u}`
            )}
          </div>
        </td>
        <td
          data-label={t('admin:expertPolicy.columns.default')}
          className="num"
        >
          {defaultCell(
            [lo, hi],
            `${show(lo.key, lo.defaultValue)}–${show(hi.key, hi.defaultValue)} ${u}`
          )}
        </td>
      </tr>
    )
  }

  return (
    <AdminLayout
      {...nav}
      section="expertPolicy"
      breadcrumb={t('admin:navigation.expertPolicy')}
    >
      <PageHeader
        title={t('admin:expertPolicy.title')}
        help={t('admin:expertPolicy.help')}
        helpLabel={t('admin:expertPolicy.helpLabel')}
        actions={
          <button
            type="button"
            className="btn btn-primary"
            disabled={policy.isFetching || history.isFetching || hasPending}
            onClick={() => {
              void policy.refetch()
              void history.refetch()
            }}
          >
            <RefreshCw
              size={17}
              className={
                policy.isFetching || history.isFetching ? 'animate-spin' : ''
              }
              aria-hidden="true"
            />
            {t('listUi.refresh')}
          </button>
        }
      />
      {policy.isLoading && (
        <section className="paper mt-8 overflow-x-auto">
          <table className="w-full text-sm">
            <tbody>
              <SkeletonRows cols={4} />
            </tbody>
          </table>
        </section>
      )}
      {policy.error && <LoadError className="paper mt-8 px-4 py-10" />}

      {settings.length > 0 && (
        <div className="mt-6 flex flex-col gap-6">
          <div className="space-y-6">
            {GROUPS.map((g) => {
              const Icon = GROUP_TONE[g.id].icon
              return (
                <section
                  key={g.id}
                  className="paper overflow-hidden"
                  aria-labelledby={`policy-group-${g.id}`}
                >
                  <div className="border-border-subtle flex items-center gap-3 border-b px-5 py-4 md:px-6">
                    <span
                      className={cn(
                        'rounded-control flex size-9 shrink-0 items-center justify-center',
                        GROUP_BADGE
                      )}
                    >
                      <Icon size={19} aria-hidden="true" />
                    </span>
                    <h2
                      id={`policy-group-${g.id}`}
                      className="font-serif text-xl font-semibold"
                    >
                      {t(`admin:expertPolicy.groups.${g.id}.title`)}
                    </h2>
                    <HelpTip
                      label={t(`admin:expertPolicy.groups.${g.id}.title`)}
                    >
                      {t(`admin:expertPolicy.groups.${g.id}.help`)}
                    </HelpTip>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="stack-table block w-full table-fixed text-sm md:table">
                      <colgroup className="hidden md:table-column-group">
                        <col className="w-[42%]" />
                        <col className="w-[34%]" />
                        <col className="w-[24%]" />
                      </colgroup>
                      <thead className="bg-sunken text-fg-muted text-left">
                        <tr className="[&>th]:px-5 [&>th]:py-3 [&>th]:font-medium">
                          <th>{t('admin:expertPolicy.history.setting')}</th>
                          <th>{t('admin:expertPolicy.columns.value')}</th>
                          <th>{t('admin:expertPolicy.columns.default')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-border-subtle divide-y">
                        {g.rows.map(renderRow)}
                      </tbody>
                    </table>
                  </div>
                </section>
              )
            })}
          </div>

          {/* Shown only while editing; pinned to the viewport bottom so it is never scrolled away */}
          {pending.length > 0 && (
            <div className="bg-paper text-fg-strong border-border-control rounded-overlay shadow-overlay sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 border px-5 py-3">
              <span className="font-semibold">
                {t('admin:expertPolicy.pending', { count: pending.length })}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={askDiscard}
                  className="btn btn-secondary"
                >
                  {t('admin:expertPolicy.discard')}
                </button>
                <button
                  type="button"
                  disabled={!canReview}
                  onClick={() => setConfirming(true)}
                  className="btn btn-press btn-primary disabled:opacity-50"
                >
                  {t('admin:expertPolicy.review')}
                </button>
              </div>
            </div>
          )}

          <details className="paper group" aria-labelledby="policy-history">
            <summary className="focus-visible:outline-accent flex cursor-pointer list-none items-center gap-3 p-5 md:px-6 [&::-webkit-details-marker]:hidden">
              <History size={19} className="text-fg-muted" aria-hidden="true" />
              <h2
                id="policy-history"
                className="font-serif text-xl font-semibold"
              >
                {t('admin:expertPolicy.historyTitle')}
              </h2>
              <ChevronDown
                size={18}
                className="ml-auto transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="border-border-subtle overflow-x-auto border-t">
              {history.data?.length ? (
                <table className="w-full min-w-200 text-sm">
                  <caption className="sr-only">
                    {t('admin:expertPolicy.historyTitle')}
                  </caption>
                  <thead className="bg-sunken text-fg-muted text-left">
                    <tr className="border-border border-b [&>th]:px-5 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                      <SortableTh
                        column="time"
                        sort={historySort.sort}
                        onSort={historySort.onSort}
                      >
                        {t('admin:expertPolicy.history.time')}
                      </SortableTh>
                      <SortableTh
                        column="setting"
                        sort={historySort.sort}
                        onSort={historySort.onSort}
                      >
                        {t('admin:expertPolicy.history.setting')}
                      </SortableTh>
                      <th scope="col" className="text-right">
                        {t('admin:expertPolicy.history.change')}
                      </th>
                      <SortableTh
                        column="reason"
                        sort={historySort.sort}
                        onSort={historySort.onSort}
                      >
                        {t('admin:expertPolicy.history.reason')}
                      </SortableTh>
                      <SortableTh
                        column="actor"
                        sort={historySort.sort}
                        onSort={historySort.onSort}
                      >
                        {t('admin:expertPolicy.history.actor')}
                      </SortableTh>
                    </tr>
                  </thead>
                  <tbody className="divide-border-subtle divide-y">
                    {historyPaged.rows.map((c) => (
                      <tr
                        key={c.id}
                        className="data-row align-top [&>td]:px-5 [&>td]:py-3"
                      >
                        <td className="num text-fg-muted whitespace-nowrap">
                          {formatDateTime(c.changedAt)}
                        </td>
                        <td className="text-fg-strong font-medium">
                          {label(c.key)}
                        </td>
                        <td className="num text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className={cn(
                                chip,
                                'bg-sunken text-fg-muted line-through'
                              )}
                            >
                              {Number.isFinite(c.oldValue)
                                ? show(c.key, c.oldValue)
                                : t('admin:expertPolicy.notSetBefore')}
                            </span>
                            <span aria-hidden="true" className="text-fg-muted">
                              →
                            </span>
                            <span
                              className={cn(
                                chip,
                                'bg-success-soft text-success'
                              )}
                            >
                              {show(c.key, c.newValue)} {unit(c.key)}
                            </span>
                          </span>
                        </td>
                        <td className="text-fg max-w-md whitespace-pre-line">
                          {c.reason}
                        </td>
                        <td className="whitespace-nowrap">
                          <span
                            className={cn(
                              chip,
                              'bg-accent-soft text-accent-text'
                            )}
                          >
                            {actor(c.changedByUserId)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : history.isLoading ? (
                <p
                  role="status"
                  className="text-fg-muted px-5 py-8 text-center text-sm"
                >
                  {t('common:loading')}
                </p>
              ) : history.error ? (
                <EmptyState
                  tone="error"
                  title={t('common:states.loadFailed')}
                />
              ) : (
                <EmptyState
                  appearance="accent"
                  title={t('admin:expertPolicy.history.empty')}
                />
              )}
            </div>
            {!history.isLoading && !history.error && historyPaged.total > 0 && (
              <Pagination
                page={historyPaged.page}
                pageSize={historyPaged.pageSize}
                total={historyPaged.total}
                onPageChange={historyPaged.setPage}
                onPageSizeChange={historyPaged.setPageSize}
              />
            )}
          </details>
        </div>
      )}

      {confirming && (
        <Modal
          size="lg"
          title={t('admin:expertPolicy.confirmTitle')}
          onClose={closeConfirm}
          onSubmit={submit}
          preventClose={save.isPending}
          footer={
            <>
              <button
                type="button"
                onClick={closeConfirm}
                disabled={save.isPending}
                className="btn btn-secondary"
              >
                {t('common:actions.cancel')}
              </button>
              <button
                type="submit"
                disabled={!canSave}
                className={cn(
                  'btn btn-press btn-primary',
                  save.isPending && 'btn-loading'
                )}
              >
                {t('admin:expertPolicy.confirm')}
              </button>
            </>
          }
        >
          <div className="border-border-subtle rounded-control mt-5 overflow-hidden border">
            <table className="w-full text-sm">
              <caption className="sr-only">
                {t('admin:expertPolicy.confirmTitle')}
              </caption>
              <thead className="bg-sunken text-fg-muted text-left">
                <tr className="[&>th]:px-4 [&>th]:py-2.5 [&>th]:font-medium">
                  <th scope="col">{t('admin:expertPolicy.history.setting')}</th>
                  <th scope="col" className="text-right">
                    {t('admin:expertPolicy.confirmBefore')}
                  </th>
                  <th scope="col" className="text-right">
                    {t('admin:expertPolicy.confirmAfter')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-border-subtle divide-y">
                {changed.map((s) => (
                  <tr key={s.key} className="data-row [&>td]:px-4 [&>td]:py-2.5">
                    <td className="text-fg-strong">{label(s.key)}</td>
                    <td className="text-right">
                      <span
                        className={cn(
                          chip,
                          'bg-sunken text-fg-muted line-through'
                        )}
                      >
                        {show(s.key, s.value)} {unit(s.key)}
                      </span>
                    </td>
                    <td className="text-right">
                      <span
                        className={cn(chip, 'bg-success-soft text-success')}
                      >
                        {show(s.key, Number(valueOf(s)))} {unit(s.key)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <FormField
            className="mt-5 !mb-0"
            htmlFor="policy-change-reason"
            label={t('admin:expertPolicy.reason')}
            required
            help={t('admin:expertPolicy.reasonMin', {
              count: MIN_REASON_LENGTH,
            })}
            error={
              reason.trim() && reasonShort
                ? t('admin:expertPolicy.reasonMin', {
                    count: MIN_REASON_LENGTH,
                  })
                : undefined
            }
            errorId="policy-reason-error"
          >
            <textarea
              id="policy-change-reason"
              rows={4}
              maxLength={1000}
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('admin:expertPolicy.reasonPlaceholder')}
              aria-invalid={!!reason.trim() && reasonShort}
              aria-describedby={
                reason.trim() && reasonShort ? 'policy-reason-error' : undefined
              }
              className="border-border-control rounded-control bg-paper focus:border-accent focus:ring-accent-soft w-full resize-none border px-3 py-2 outline-none focus:ring-2"
            />
          </FormField>
          {saveError && (
            <p role="alert" className="text-danger mt-3 text-sm">
              {saveError}
            </p>
          )}
        </Modal>
      )}

      {toast && <Toast message={toast} onDone={clearToast} />}
      {blocker.state === 'blocked' && (
        <Modal
          title={t('admin:expertPolicy.leaveTitle')}
          description={t('admin:expertPolicy.leaveBody', {
            count: pending.length,
          })}
          onClose={() => blocker.reset()}
          footer={
            <>
              <button
                type="button"
                autoFocus
                onClick={() => blocker.reset()}
                className="btn btn-press btn-secondary"
              >
                {t('admin:expertPolicy.stay')}
              </button>
              <button
                type="button"
                onClick={() => blocker.proceed()}
                className="btn btn-press btn-danger"
              >
                {t('admin:expertPolicy.leave')}
              </button>
            </>
          }
        />
      )}
      {confirmDiscard && (
        <Modal
          title={t('admin:expertPolicy.discardTitle', {
            count: pending.length,
          })}
          description={t('admin:expertPolicy.discardBody')}
          onClose={() => setConfirmDiscard(false)}
          footer={
            <>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmDiscard(false)}
                className="btn btn-press btn-secondary"
              >
                {t('admin:expertPolicy.keepEditing')}
              </button>
              <button
                type="button"
                onClick={discard}
                className="btn btn-press btn-danger"
              >
                {t('admin:expertPolicy.discard')}
              </button>
            </>
          }
        />
      )}
    </AdminLayout>
  )
}
