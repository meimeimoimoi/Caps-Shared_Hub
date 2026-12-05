import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { formatDateTime } from '@/lib/utils'
import { formatVnd } from '@/lib/format-money'
import { Button } from '@/components/ui/actions/button'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Combobox } from '@/components/ui/forms/combobox'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { Modal } from '@/components/ui/feedback/modal'
import { formControlClassName } from '@/components/ui/forms/form-control'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { Pagination } from '@/components/ui/navigation/pagination'
import {
  downloadPaidPayoutsCsv,
  PAYOUT_PAGE_SIZE,
  type Payout,
  type PayoutStatus,
} from '../api/payoutsApi'
import { usePayouts } from '../hooks/usePayouts'
import { ManualPayoutPanel, type ManualMode } from './ManualPayoutPanel'
import { caseCode } from '@/features/review-case/mapper'

const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold'
const rowCls = 'border-border-subtle border-t align-top [&>td]:px-4 [&>td]:py-3'
// Filter labels sit above their control, like the app's selects
const filterCls = 'flex min-w-0 flex-col gap-1.5 text-sm font-semibold'
const legendCls = 'text-text-strong mb-1.5 text-sm font-semibold'
const inputCls =
  'border-border-control rounded-control shadow-control bg-paper h-control border px-3 text-sm font-normal'

const STATUSES: PayoutStatus[] = [
  'PENDING',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
]
const TONES = {
  PENDING: 'warning',
  PROCESSING: 'accent',
  SUCCEEDED: 'success',
  FAILED: 'danger',
} as const

// Where an unsent payout stands against its hold and deadline (advisor 2026-11-28)
type Stage = 'overdue' | 'dueSoon' | 'ready' | 'holding' | 'waitingAccount'
const STAGE_TONES = {
  overdue: 'text-danger font-semibold',
  dueSoon: 'text-warning font-semibold',
  ready: 'text-fg',
  holding: 'text-fg-muted',
  waitingAccount: 'text-warning',
} as const
const stageOf = (p: Payout, now: number): Stage | null => {
  if (p.status !== 'PENDING' && p.status !== 'FAILED') return null
  if (p.holdReason) return null
  if (now < new Date(p.transferableFrom).getTime()) return 'holding'
  // No verified account yet: the deadline waits until staff verify one
  if (!p.dueAt || !p.remindAt) return 'waitingAccount'
  if (now > new Date(p.dueAt).getTime()) return 'overdue'
  if (now > new Date(p.remindAt).getTime()) return 'dueSoon'
  return 'ready'
}

/* Transfers owed to experts after an escrow is released; staff send them through PayOS payouts */
export function PayoutsTable() {
  const { t } = useTranslation(['admin', 'common'])
  const payouts = usePayouts()
  // Opened for one expert from another page: scroll past the escrows to the payouts
  const [params] = useSearchParams()
  const sectionRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (params.get('recipient'))
      sectionRef.current?.scrollIntoView({ block: 'start' })
  }, [params])
  const items = payouts.data?.items ?? []
  const total = payouts.data?.total ?? 0
  const [confirmId, setConfirmId] = useState<string | null>(null)
  // The payout whose hold or release form is open, with what staff typed
  const [holdId, setHoldId] = useState<string | null>(null)
  // What staff are typing in the recipient search; null shows the picked person
  const [recipientText, setRecipientText] = useState<string | null>(null)
  const [holdText, setHoldText] = useState('')
  const [holdDays, setHoldDays] = useState(7)
  const [busyId, setBusyId] = useState<string | null>(null)
  // The payout whose manual transfer panel is open, and which part of it
  const [manual, setManual] = useState<{ id: string; mode: ManualMode } | null>(
    null
  )
  // The paid range to export, defaulting to last month for the monthly statement check
  const [exportRange, setExportRange] = useState(() => {
    const d = new Date()
    const day = (x: Date) =>
      `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
    return {
      from: day(new Date(d.getFullYear(), d.getMonth() - 1, 1)),
      to: day(new Date(d.getFullYear(), d.getMonth(), 0)),
    }
  })
  const [exporting, setExporting] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const exportCsv = () => {
    setExporting(true)
    downloadPaidPayoutsCsv(exportRange.from, exportRange.to)
      .catch((e: Error) =>
        setToast(errorToast(e.message || t('common:states.actionFailed')))
      )
      .finally(() => setExporting(false))
  }
  // No PayOS payout channel: staff pay from the bank app and record it here
  const manualChannel = payouts.summary?.channelAvailable === false
  const [toast, setToast] = useState<ToastContent | null>(null)
  // Read once per mount: a hold ending while the page is open shows after a refresh
  const [now] = useState(Date.now)
  const clearToast = useCallback(() => setToast(null), [])
  const statusLabel = (s: string) =>
    STATUSES.includes(s as PayoutStatus)
      ? t(`payouts.status.${s as PayoutStatus}`)
      : s

  // What staff weigh before paying or holding (advisor 2026-11-28); the decision stays theirs
  const signals = (p: Payout) => {
    const expert = payouts.names?.get(p.recipientUserId)
    const badge =
      'mt-1 block text-xs font-semibold underline-offset-2 hover:underline'
    return (
      <>
        {/* Experts and clients share the queue: say which this is (a client's refund has no 7-day hold) */}
        <span
          className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${
            isRefund(p)
              ? 'bg-accent-soft text-accent-text'
              : 'bg-sunken text-fg-muted'
          }`}
        >
          {t(
            isRefund(p)
              ? 'payouts.kind.clientRefund'
              : 'payouts.kind.expertPayout'
          )}
        </span>
        {expert?.accountStatus && expert.accountStatus !== 'ACTIVE' && (
          <Link to="/admin/users" className={`${badge} text-danger`}>
            {t('payouts.signals.account', { status: expert.accountStatus })}
          </Link>
        )}
        {(expert?.violationPoints ?? 0) > 0 && (
          <Link to="/admin/experts" className={`${badge} text-warning`}>
            {t('payouts.signals.violations', {
              count: expert!.violationPoints,
            })}
          </Link>
        )}
        {expert?.serviceSuspended && (
          <Link to="/admin/experts" className={`${badge} text-warning`}>
            {t('payouts.signals.serviceSuspended')}
          </Link>
        )}
        {p.reviewCaseId && payouts.disputedCases.has(p.reviewCaseId) && (
          <Link
            to={`/admin/disputes/${p.reviewCaseId}`}
            className={`${badge} text-warning`}
          >
            {t('payouts.signals.disputed')}
          </Link>
        )}
        {p.reviewCaseId && (
          <span className="num text-fg-muted mt-1 block text-xs whitespace-nowrap">
            {t('payouts.signals.case', { id: caseCode(p.reviewCaseId) })}
          </span>
        )}
      </>
    )
  }

  const isRefund = (p: Payout) => p.payoutType === 'USER_REFUND'
  const seen = new Set<string>()
  const labels = new Set<string>()
  const recipientOptions = (payouts.recipients ?? [])
    .filter(
      (r) =>
        !payouts.filters.payoutType ||
        r.payoutType === payouts.filters.payoutType
    )
    .sort((a, b) => b.unsent - a.unsent)
    .flatMap((r) => {
      if (seen.has(r.recipientUserId)) return []
      seen.add(r.recipientUserId)
      const client = r.payoutType === 'USER_REFUND'
      const who = client
        ? r.holderName
          ? `${r.holderName} (${t('payouts.filters.client')})`
          : t('payouts.filters.clientNoAccount')
        : (payouts.names?.get(r.recipientUserId)?.name ??
          r.holderName ??
          r.recipientUserId)
      const count = r.unsent
        ? t('payouts.filters.unsent', { count: r.unsent })
        : t('payouts.filters.orders', { count: r.total })
      const email =
        r.email ??
        (client ? null : payouts.names?.get(r.recipientUserId)?.email)
      let label = [who, email, count].filter(Boolean).join(' · ')
      // The search box picks by label, so two people must never share one
      if (labels.has(label)) label += ` · ${r.recipientUserId.slice(-4)}`
      labels.add(label)
      return [{ value: r.recipientUserId, label }]
    })
  const recipientLabel =
    recipientOptions.find((o) => o.value === payouts.filters.recipientUserId)
      ?.label ?? ''
  const f = payouts.filters
  const filtered = !!(
    f.status ||
    f.payoutType ||
    f.recipientUserId ||
    f.fromDay ||
    f.toDay ||
    f.minAmount != null ||
    f.maxAmount != null
  )
  const stageLine = (p: Payout) => {
    const stage = stageOf(p, now)
    return (
      stage && (
        <p className={`mt-1 ${STAGE_TONES[stage]}`}>
          {t(
            `payouts.stage.${stage === 'waitingAccount' && isRefund(p) ? 'waitingAccountClient' : stage}`,
            {
              date: p.dueAt ? formatDateTime(p.dueAt) : '',
            }
          )}
        </p>
      )
    )
  }

  // What needs attention today, the same counts as the daily email (advisor 2026-11-28)
  const banner = () => {
    const s = payouts.summary
    if (!s) return null
    const short = s.balance != null && s.balance < s.summary.amountToSend
    const parts = [
      s.summary.overdue > 0 &&
        t('payouts.banner.overdue', {
          count: s.summary.overdue,
          amount: formatVnd(s.summary.overdueAmount),
        }),
      s.summary.dueSoon > 0 &&
        t('payouts.banner.dueSoon', { count: s.summary.dueSoon }),
      s.summary.ready > 0 &&
        t('payouts.banner.ready', { count: s.summary.ready }),
      s.summary.heldPastReview > 0 &&
        t('payouts.banner.heldPastReview', {
          count: s.summary.heldPastReview,
        }),
      s.summary.waitingForAccount > 0 &&
        t('payouts.banner.waiting', { count: s.summary.waitingForAccount }),
    ].filter(Boolean)
    return (
      <div
        role="status"
        className={`paper mt-3 px-4 py-3 text-sm ${parts.length > 0 || short ? 'border-warning' : ''}`}
      >
        <p className="text-fg-strong font-semibold">
          {parts.length > 0 ? parts.join(' · ') : t('payouts.banner.clear')}
        </p>
        {!manualChannel && (
          <p className={short ? 'text-danger mt-1' : 'text-fg-muted mt-1'}>
            {s.balance == null
              ? t('payouts.banner.balanceUnknown')
              : t(
                  short
                    ? 'payouts.banner.balanceShort'
                    : 'payouts.banner.balance',
                  {
                    balance: formatVnd(s.balance),
                    needed: formatVnd(s.summary.amountToSend),
                  }
                )}
          </p>
        )}
      </div>
    )
  }

  const run = (p: Payout, call: (id: string) => Promise<Payout>) => {
    setConfirmId(null)
    setManual(null)
    setBusyId(p.id)
    call(p.id)
      .then((next) =>
        setToast(
          next.status === 'FAILED'
            ? errorToast(t('payouts.result.FAILED'))
            : t(`payouts.result.${next.status}`)
        )
      )
      .catch((e: Error) =>
        setToast(errorToast(e.message || t('common:states.actionFailed')))
      )
      .finally(() => setBusyId(null))
  }

  const submitHold = (p: Payout) => {
    setHoldId(null)
    setBusyId(p.id)
    const call = p.holdReason
      ? payouts.release(p.id, holdText)
      : payouts.hold(p.id, holdText, holdDays)
    call
      .then(() =>
        setToast(
          t(p.holdReason ? 'payouts.hold.released' : 'payouts.hold.held')
        )
      )
      .catch((e: Error) =>
        setToast(errorToast(e.message || t('common:states.actionFailed')))
      )
      .finally(() => setBusyId(null))
  }

  // Advisor 2026-11-28: a hold needs a reason and a review date; lifting it keeps a note
  const holdForm = (p: Payout) => (
    <div className="flex w-72 flex-col gap-2 text-left">
      <textarea
        value={holdText}
        onChange={(e) => setHoldText(e.target.value)}
        maxLength={1000}
        rows={3}
        placeholder={t(
          p.holdReason
            ? 'payouts.hold.notePlaceholder'
            : 'payouts.hold.reasonPlaceholder'
        )}
        aria-label={t(
          p.holdReason ? 'payouts.hold.note' : 'payouts.hold.reason'
        )}
        className={`${inputCls} h-auto py-2`}
      />
      {!p.holdReason && (
        <label className="flex items-center gap-2 text-sm">
          {t('payouts.hold.reviewDays')}
          <input
            type="number"
            min={1}
            max={30}
            value={holdDays}
            onChange={(e) => setHoldDays(Number(e.target.value) || 7)}
            className={`${inputCls} w-20`}
          />
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          disabled={!p.holdReason && holdText.trim().length < 10}
          onClick={() => submitHold(p)}
        >
          {t(p.holdReason ? 'payouts.hold.release' : 'payouts.hold.submit')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => setHoldId(null)}>
          {t('payouts.cancel')}
        </Button>
      </div>
    </div>
  )

  const openHold = (p: Payout) => {
    setConfirmId(null)
    setManual(null)
    setHoldText('')
    setHoldDays(7)
    setHoldId(p.id)
  }

  const actions = (p: Payout) => {
    const busy = busyId === p.id
    if (holdId === p.id) return holdForm(p)
    if (manual?.id === p.id)
      return (
        <ManualPayoutPanel
          payout={p}
          mode={manual.mode}
          onConfirm={(ref, amount, at) =>
            run(p, (id) => payouts.confirmManual(id, ref, amount, at))
          }
          onFail={(reason) => run(p, (id) => payouts.failManual(id, reason))}
          onClose={() => setManual(null)}
        />
      )
    if (p.holdReason)
      return (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => openHold(p)}
        >
          {t('payouts.hold.release')}
        </Button>
      )
    if (p.status === 'PROCESSING' && !manualChannel)
      return (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => run(p, payouts.refresh)}
        >
          {t('payouts.refresh')}
        </Button>
      )
    if (p.status !== 'PENDING' && p.status !== 'FAILED') return null
    // Held for 7 days after settlement; the server refuses earlier transfers too
    if (new Date(p.transferableFrom).getTime() > now)
      return (
        <div className="flex flex-col items-end gap-2">
          <span className="text-fg-muted text-sm">
            {t('payouts.heldUntil', {
              date: formatDateTime(p.transferableFrom),
            })}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => openHold(p)}
          >
            {t('payouts.hold.open')}
          </Button>
        </div>
      )
    // No verified account: any transfer would be refused, the stage line already says what is missing
    if (stageOf(p, now) === 'waitingAccount')
      return (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => openHold(p)}
        >
          {t('payouts.hold.open')}
        </Button>
      )
    if (confirmId === p.id)
      return (
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" onClick={() => run(p, payouts.transfer)}>
            {t('payouts.confirm', { amount: formatVnd(p.amount) })}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setConfirmId(null)}
          >
            {t('payouts.cancel')}
          </Button>
        </div>
      )
    const openManual = (mode: ManualMode) => {
      setHoldId(null)
      setManual({ id: p.id, mode })
    }
    if (manualChannel)
      return (
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => openManual('info')}
          >
            {t('payouts.manual.info')}
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => openManual('confirm')}
          >
            {t('payouts.manual.confirm')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => openManual('fail')}
          >
            {t('payouts.manual.fail')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => openHold(p)}
          >
            {t('payouts.hold.open')}
          </Button>
        </div>
      )
    return (
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" disabled={busy} onClick={() => setConfirmId(p.id)}>
          {p.status === 'FAILED' ? t('payouts.retry') : t('payouts.transfer')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => openHold(p)}
        >
          {t('payouts.hold.open')}
        </Button>
      </div>
    )
  }

  return (
    <section ref={sectionRef} className="mt-6" aria-labelledby="payouts-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 id="payouts-title" className="text-h2">
          {t('payouts.title')}
        </h2>
        {/* Export is for reconciling with the bank statement, by transfer day: its own small dialog, so the
            page shows one date range only (the list filter, by creation day) */}
        <Button variant="outline" onClick={() => setExportOpen(true)}>
          {t('payouts.export.button')}
        </Button>
      </div>
      {exportOpen && (
        <Modal
          title={t('payouts.export.title')}
          description={t('payouts.export.body')}
          onClose={() => setExportOpen(false)}
          preventClose={exporting}
          footer={
            <>
              <Button
                variant="outline"
                disabled={exporting}
                onClick={() => setExportOpen(false)}
              >
                {t('common:actions.cancel')}
              </Button>
              <Button
                disabled={
                  exporting ||
                  !exportRange.from ||
                  !exportRange.to ||
                  exportRange.from > exportRange.to
                }
                onClick={exportCsv}
              >
                {t('payouts.export.download')}
              </Button>
            </>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 text-sm font-semibold">
              <label htmlFor="payouts-export-from">
                {t('payouts.export.from')}
              </label>
              <DatePicker
                id="payouts-export-from"
                name="exportFrom"
                errorId="payouts-export-from-error"
                max={exportRange.to || undefined}
                value={exportRange.from}
                onChange={(from) => setExportRange((r) => ({ ...r, from }))}
                inline
              />
            </div>
            <div className="flex flex-col gap-1.5 text-sm font-semibold">
              <label htmlFor="payouts-export-to">
                {t('payouts.export.to')}
              </label>
              <DatePicker
                id="payouts-export-to"
                name="exportTo"
                errorId="payouts-export-to-error"
                min={exportRange.from || undefined}
                value={exportRange.to}
                onChange={(to) => setExportRange((r) => ({ ...r, to }))}
                inline
              />
            </div>
          </div>
        </Modal>
      )}
      {banner()}
      {/* Filters in two rows: what and whom, then the ranges as paired fields */}
      <div className="border-border-subtle mt-4 grid gap-x-4 gap-y-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,10rem)_minmax(0,12rem)_minmax(0,1fr)]">
        <CustomSelect
          label={t('payouts.filter')}
          value={payouts.filters.status ?? ''}
          onChange={(value) => payouts.setFilters({ status: value || null })}
          options={[
            { value: '', label: t('payouts.all') },
            ...STATUSES.map((s) => ({ value: s, label: statusLabel(s) })),
          ]}
          className={filterCls}
        />
        <CustomSelect
          label={t('payouts.filters.kind')}
          value={payouts.filters.payoutType ?? ''}
          onChange={(value) =>
            payouts.setFilters({
              payoutType: value || undefined,
              recipientUserId: undefined,
            })
          }
          options={[
            { value: '', label: t('payouts.all') },
            { value: 'EXPERT_PAYOUT', label: t('payouts.kind.expertPayout') },
            { value: 'USER_REFUND', label: t('payouts.kind.clientRefund') },
          ]}
          className={filterCls}
        />
        {/* Only people the table holds orders for, those still waiting first; experts by name, clients by
            their account holder */}
        {/* Searchable: with many people a plain list is too long to scan. Typing only narrows the list;
            the table filters once a person is picked, and clearing the box shows everyone again */}
        <label className={`${filterCls} sm:col-span-2 lg:col-span-1`}>
          {t('payouts.filters.recipient')}
          <Combobox
            value={recipientText ?? recipientLabel}
            options={recipientOptions.map((o) => o.label)}
            placeholder={t('payouts.filters.searchRecipient')}
            onChange={(text) => {
              const hit = recipientOptions.find((o) => o.label === text)
              if (!hit && text.trim()) return setRecipientText(text)
              setRecipientText(null)
              payouts.setFilters({ recipientUserId: hit?.value })
            }}
            onBlur={() => setRecipientText(null)}
            className={`${inputCls} w-full`}
          />
        </label>
      </div>
      <div className="mt-3 grid items-end gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-[minmax(22rem,1.4fr)_minmax(13rem,1fr)_auto]">
        <fieldset className="min-w-0">
          <legend className={legendCls}>{t('payouts.filters.created')}</legend>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 [&_button]:whitespace-nowrap">
            <DatePicker
              id="payouts-from"
              name="payoutsFrom"
              errorId="payouts-from-error"
              max={payouts.filters.toDay || undefined}
              value={payouts.filters.fromDay ?? ''}
              onChange={(fromDay) =>
                payouts.setFilters({ fromDay: fromDay || undefined })
              }
            />
            <span aria-hidden="true" className="text-fg-muted">
              –
            </span>
            <DatePicker
              id="payouts-to"
              name="payoutsTo"
              errorId="payouts-to-error"
              min={payouts.filters.fromDay || undefined}
              value={payouts.filters.toDay ?? ''}
              onChange={(toDay) =>
                payouts.setFilters({ toDay: toDay || undefined })
              }
            />
          </div>
          <label htmlFor="payouts-from" className="sr-only">
            {t('payouts.filters.from')}
          </label>
          <label htmlFor="payouts-to" className="sr-only">
            {t('payouts.filters.to')}
          </label>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className={legendCls}>{t('payouts.filters.amount')}</legend>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
            {(['minAmount', 'maxAmount'] as const).map((key, i) => (
              <Fragment key={key}>
                {i === 1 && (
                  <span aria-hidden="true" className="text-fg-muted">
                    –
                  </span>
                )}
                <div className="relative">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={10000}
                    aria-label={t(`payouts.filters.${key}`)}
                    placeholder={t(
                      key === 'minAmount'
                        ? 'payouts.filters.minShort'
                        : 'payouts.filters.maxShort'
                    )}
                    value={payouts.filters[key] ?? ''}
                    onChange={(e) =>
                      payouts.setFilters({
                        [key]: e.target.value
                          ? Number(e.target.value)
                          : undefined,
                      })
                    }
                    className={`${formControlClassName} num [appearance:textfield] pr-7 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
                  />
                  <span
                    aria-hidden="true"
                    className="text-fg-muted pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm"
                  >
                    ₫
                  </span>
                </div>
              </Fragment>
            ))}
          </div>
        </fieldset>
        <Button
          variant="ghost"
          disabled={!filtered}
          onClick={() =>
            payouts.setFilters({
              status: null,
              payoutType: undefined,
              recipientUserId: undefined,
              fromDay: undefined,
              toDay: undefined,
              minAmount: undefined,
              maxAmount: undefined,
            })
          }
          className="min-h-11 justify-self-start"
        >
          {t('payouts.filters.clear')}
        </Button>
      </div>
      <div className="paper mt-3 overflow-x-auto">
        <table className="w-full min-w-200 text-sm">
          <thead>
            <tr className={headCls}>
              <th className="text-left">{t('payouts.col.createdAt')}</th>
              <th className="text-left">{t('payouts.col.recipient')}</th>
              <th className="text-left">{t('payouts.col.account')}</th>
              <th className="text-right">{t('payouts.col.amount')}</th>
              <th className="text-left">{t('payouts.col.status')}</th>
              <th className="text-right">
                <span className="sr-only">{t('payouts.col.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {payouts.isLoading && <SkeletonRows cols={6} />}
            {items.map((p) => (
              <tr key={p.id} className={rowCls}>
                <td className="num whitespace-nowrap">
                  {formatDateTime(p.createdAt)}
                </td>
                <td className="break-all">
                  {/* Names come from the expert list; a client's refund shows the account holder, else their email; never the raw id */}
                  {payouts.names?.get(p.recipientUserId)?.name ??
                    p.holderName ?? (
                      <span className="text-fg-muted">
                        {
                          payouts.recipients?.find(
                            (r) => r.recipientUserId === p.recipientUserId
                          )?.email
                        }
                      </span>
                    )}
                  {signals(p)}
                </td>
                <td>
                  {p.bankName ? (
                    <>
                      <p className="text-fg-strong">
                        {p.bankName}{' '}
                        <span className="num">•••• {p.accountLast4}</span>
                      </p>
                      <p className="text-fg-muted">{p.holderName}</p>
                    </>
                  ) : (
                    <span className="text-warning">
                      {t(
                        isRefund(p)
                          ? 'payouts.noAccountClient'
                          : 'payouts.noAccount'
                      )}
                    </span>
                  )}
                </td>
                <td className="num text-right">{formatVnd(p.amount)}</td>
                <td>
                  <StatusBadge
                    status={{
                      label: statusLabel(p.status),
                      tone: TONES[p.status] ?? 'neutral',
                    }}
                  />
                  {stageLine(p)}
                  {p.holdReason && p.holdReviewBy && (
                    <p className="text-warning mt-1 font-semibold">
                      {t('payouts.hold.label', {
                        date: formatDateTime(p.holdReviewBy),
                        reason: p.holdReason,
                      })}
                    </p>
                  )}
                  {p.transferFee != null && (
                    <p className="text-fg-muted mt-1">
                      {t('payouts.fee', { fee: formatVnd(p.transferFee) })}
                    </p>
                  )}
                  {p.completedAt && (
                    <p className="num text-fg-muted mt-1">
                      {formatDateTime(p.completedAt)}
                    </p>
                  )}
                  {p.lastError && (
                    <p className="text-danger mt-1">{p.lastError}</p>
                  )}
                  {p.history.length > 0 && (
                    <details className="mt-2">
                      <summary className="text-fg-muted cursor-pointer">
                        {t('payouts.history.title', {
                          count: p.history.length,
                        })}
                      </summary>
                      <ol className="text-fg-muted mt-1 space-y-1">
                        {p.history.map((h, i) => (
                          <li key={i}>
                            <span className="num">{formatDateTime(h.at)}</span>
                            {' · '}
                            {h.status === 'ON_HOLD'
                              ? t('payouts.hold.historyHeld')
                              : h.status === 'RELEASED'
                                ? t('payouts.hold.historyReleased')
                                : statusLabel(h.status)}
                            {h.attemptNo > 0 &&
                              ` · ${t('payouts.history.attempt', { n: h.attemptNo })}`}
                            {h.accountLast4 && (
                              <span className="num">
                                {' '}
                                · •••• {h.accountLast4}
                              </span>
                            )}
                            {' · '}
                            {h.actorUserId
                              ? t('payouts.history.by', { id: h.actorUserId })
                              : t('payouts.history.system')}
                            {h.note && (
                              <span className="break-all"> · {h.note}</span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                  {p.attemptsExhausted && (
                    <p className="text-danger mt-1 font-semibold">
                      {t('payouts.attemptsExhausted', {
                        count: p.attemptCount,
                      })}
                    </p>
                  )}
                </td>
                <td className="text-right">{actions(p)}</td>
              </tr>
            ))}
            {!payouts.isLoading && items.length === 0 && (
              <tr className="border-border-subtle border-t">
                <td
                  colSpan={6}
                  className="text-fg-muted px-4 py-10 text-center"
                >
                  {payouts.error?.message ?? t('payouts.empty')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {total > PAYOUT_PAGE_SIZE && (
        <div className="mt-3">
          <Pagination
            page={payouts.page}
            pageSize={PAYOUT_PAGE_SIZE}
            total={total}
            onPageChange={payouts.setPage}
            label={t('payouts.title')}
          />
        </div>
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </section>
  )
}
