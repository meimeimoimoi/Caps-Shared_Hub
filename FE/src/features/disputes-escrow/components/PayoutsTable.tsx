import { RowAction } from '@/components/ui/actions/row-action'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, FilterX, SlidersHorizontal } from 'lucide-react'
import { getUsers } from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { PayoutDetail } from './PayoutDetail'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { formatDateTime } from '@/lib/utils'
import { formatVnd } from '@/lib/format-money'
import { Button } from '@/components/ui/actions/button'
import {
  ListFilter,
  ListCombobox,
  ListDateFilter,
  ListFilterInput,
} from '@/components/ui/forms/list-toolbar'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { Modal } from '@/components/ui/feedback/modal'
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
  HOLD_GROUNDS,
  type Payout,
  type PayoutStatus,
} from '../api/payoutsApi'
import { usePayouts } from '../hooks/usePayouts'
import {
  ManualPayoutPanel,
  type ManualMode,
  type ShownAccount,
} from './ManualPayoutPanel'
import { caseCode } from '@/features/review-case/mapper'

// Filter labels sit above their control, like the app's selects
const filterCls = 'flex min-w-0 flex-col gap-1.5 text-sm font-semibold'
const legendCls = 'text-text-strong mb-1.5 text-sm font-semibold'
const inputCls =
  'border-border-control rounded-control bg-paper h-11 border px-3 text-sm font-normal focus-visible:border-accent focus-visible:outline-none'

const STATUSES: PayoutStatus[] = [
  'PENDING',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
]
const TONES = {
  PENDING: 'warning',
  PROCESSING: 'info',
  SUCCEEDED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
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
export function PayoutsTable({
  onDetailChange,
}: {
  onDetailChange?: (open: boolean) => void
}) {
  const { t } = useTranslation(['admin', 'common'])
  const payouts = usePayouts()
  const sorting = {
    sort: {
      key: payouts.filters.sortBy ?? 'due',
      direction:
        payouts.filters.sortDescending === false
          ? ('asc' as const)
          : ('desc' as const),
    },
    onSort: (key: string) =>
      payouts.setFilters({
        sortBy: key,
        sortDescending:
          payouts.filters.sortBy === key &&
          payouts.filters.sortDescending === false,
      }),
  }
  const user = useAuthStore((state) => state.user)
  const directory = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
    enabled: hasAnyPermission(user, [Permission.UserManage]),
  })
  const [selected, setSelected] = useState<Payout | null>(null)
  useEffect(() => {
    onDetailChange?.(!!selected)
  }, [selected?.id, onDetailChange])
  // Opened for one expert from another page: scroll past the escrows to the payouts
  const [params] = useSearchParams()
  const sectionRef = useRef<HTMLElement>(null)
  // The account each manual transfer screen showed, so its confirm records that account
  const shownRef = useRef(new Map<string, ShownAccount>())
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
  // Holding longer than the first hold, or past 30 days in all, needs one of HOLD_GROUNDS
  const [extending, setExtending] = useState(false)
  const [ground, setGround] = useState('')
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
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])
  const recipientName = (p: Payout) =>
    directory.data?.find((person) => person.id === p.recipientUserId)?.name ??
    payouts.names?.get(p.recipientUserId)?.name ??
    p.holderName ??
    '—'
  const clearToast = useCallback(() => setToast(null), [])
  const statusLabel = (s: string) =>
    STATUSES.includes(s as PayoutStatus)
      ? t(`payouts.status.${s as PayoutStatus}`)
      : s

  // What staff weigh before paying or holding (advisor 2026-11-28); the decision stays theirs
  const signals = (p: Payout) => {
    const expert = payouts.names?.get(p.recipientUserId)
    const badge = 'mt-1 block text-xs font-semibold action-inline'
    return (
      <>
        {expert?.accountStatus && expert.accountStatus !== 'ACTIVE' && (
          <Link to="/admin/users" className={`${badge} text-danger`}>
            {t('payouts.ui.accountWarning')}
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
          t('payouts.col.recipient'))
      const count = r.unsent
        ? t('payouts.filters.unsent', { count: r.unsent })
        : t('payouts.filters.orders', { count: r.total })
      const email =
        r.email ??
        (client ? null : payouts.names?.get(r.recipientUserId)?.email)
      let label = [who, email, count].filter(Boolean).join(' · ')
      // The search box picks by label, so two people must never share one
      if (labels.has(label)) label += ` (${labels.size + 1})`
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
    if (!parts.length && !short) return null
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
    setBusyId(p.id)
    call(p.id)
      .then((next) => {
        // Closed only once saved: a refused save keeps what staff typed
        setManual(null)
        // The saved order may leave this page of the list; the open detail shows what the server saved. A
        // transfer's own response carries no case id (only the list loads it), so keep the one already shown
        setSelected((open) =>
          open?.id === next.id
            ? { ...next, reviewCaseId: next.reviewCaseId ?? open.reviewCaseId }
            : open
        )
        setToast(
          next.status === 'FAILED'
            ? errorToast(t('payouts.result.FAILED'))
            : t(
                next.status === 'SUCCEEDED' && isRefund(next)
                  ? 'payouts.result.refundSucceeded'
                  : `payouts.result.${next.status}`
              )
        )
      })
      .catch((e: Error) =>
        setToast(errorToast(e.message || t('common:states.actionFailed')))
      )
      .finally(() => {
        setConfirmId(null)
        setBusyId(null)
      })
  }

  const submitHold = (p: Payout) => {
    setBusyId(p.id)
    const releasing = p.holdReason && !extending
    const call = releasing
      ? payouts.release(p.id, holdText)
      : payouts.hold(p.id, holdText, holdDays, ground || undefined)
    call
      .then(() => {
        setHoldId(null)
        setToast(
          t(
            releasing
              ? 'payouts.hold.released'
              : extending
                ? 'payouts.hold.extended'
                : 'payouts.hold.held'
          )
        )
      })
      .catch((e: Error) =>
        setToast(errorToast(e.message || t('common:states.actionFailed')))
      )
      .finally(() => setBusyId(null))
  }

  // Advisor 2026-11-28: a hold needs a reason and a review date; lifting it keeps a note
  const holdForm = (p: Payout) => {
    const releasing = Boolean(p.holdReason) && !extending
    const daysLeft = p.holdDaysLeft ?? 30
    const needsGround = !releasing && (extending || daysLeft === 0)
    const maxDays = needsGround ? 30 : daysLeft
    return (
      <div className="flex w-full flex-col gap-2 text-left">
        {!releasing && daysLeft === 0 && (
          <p role="note" className="text-warning text-sm">
            {t('payouts.hold.limitReached')}
          </p>
        )}
        {needsGround && (
          <label className="flex flex-col gap-1.5 text-sm">
            {t('payouts.hold.ground')}
            <select
              value={ground}
              onChange={(e) => setGround(e.target.value)}
              className={inputCls}
            >
              <option value="">{t('payouts.hold.groundPick')}</option>
              {HOLD_GROUNDS.map((x) => (
                <option key={x} value={x}>
                  {t(`payouts.hold.grounds.${x}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        <textarea
          value={holdText}
          onChange={(e) => setHoldText(e.target.value)}
          maxLength={1000}
          rows={3}
          placeholder={t(
            releasing
              ? 'payouts.hold.notePlaceholder'
              : 'payouts.hold.reasonPlaceholder'
          )}
          aria-label={t(
            releasing ? 'payouts.hold.note' : 'payouts.hold.reason'
          )}
          className={`${inputCls} !h-auto resize-none py-3`}
        />
        {!releasing && (
          <label className="flex flex-wrap items-center gap-2 text-sm">
            {t('payouts.hold.reviewDays')}
            <input
              type="number"
              min={1}
              max={maxDays}
              value={holdDays}
              onChange={(e) => setHoldDays(Number(e.target.value) || 1)}
              className={`${inputCls} w-20`}
            />
            {!needsGround && (
              <span className="text-fg-muted">
                {t('payouts.hold.daysLeft', { count: daysLeft })}
              </span>
            )}
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button
            size="sm"
            disabled={
              !releasing &&
              (holdText.trim().length < 10 ||
                holdDays < 1 ||
                holdDays > maxDays ||
                (needsGround && !ground))
            }
            onClick={() => submitHold(p)}
          >
            {t(releasing ? 'payouts.hold.release' : 'payouts.hold.submit')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setHoldId(null)}>
            {t('payouts.cancel')}
          </Button>
        </div>
      </div>
    )
  }

  const openHold = (p: Payout, longer = false) => {
    setConfirmId(null)
    setManual(null)
    setHoldText('')
    setExtending(longer)
    setGround('')
    setHoldDays(longer ? 7 : Math.min(7, p.holdDaysLeft || 7))
    setHoldId(p.id)
  }

  const actions = (p: Payout) => {
    const busy = busyId === p.id
    if (holdId === p.id)
      return <fieldset disabled={busy}>{holdForm(p)}</fieldset>
    if (manual?.id === p.id)
      return (
        <fieldset disabled={busy}>
          <ManualPayoutPanel
            payout={p}
            mode={manual.mode}
            onConfirm={(ref, amount, at) =>
              run(p, (id) =>
                payouts.confirmManual(
                  id,
                  ref,
                  amount,
                  at,
                  shownRef.current.get(id)?.bankAccountId
                )
              )
            }
            onShown={(a) => shownRef.current.set(p.id, a)}
            shown={shownRef.current.get(p.id)}
            onFail={(reason) => run(p, (id) => payouts.failManual(id, reason))}
            onClose={() => setManual(null)}
          />
        </fieldset>
      )
    if (p.holdReason)
      return (
        <div className="flex w-full flex-col gap-2">
          <Button
            className="w-full"
            variant="outline"
            disabled={busy}
            onClick={() => openHold(p)}
          >
            {t('payouts.hold.release')}
          </Button>
          <Button
            className="w-full"
            variant="ghost"
            disabled={busy}
            onClick={() => openHold(p, true)}
          >
            {t('payouts.hold.extend')}
          </Button>
        </div>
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
    if (!payouts.summary || payouts.summaryError)
      return (
        <div className="space-y-3">
          <p
            role={payouts.summaryLoading ? 'status' : 'alert'}
            className="text-warning text-sm"
          >
            {payouts.summaryLoading
              ? t('common:loading')
              : t('payouts.ui.channelUnknown')}
          </p>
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
    if (confirmId === p.id)
      return (
        <Modal
          title={t('payouts.ui.transferConfirmTitle')}
          onClose={() => setConfirmId(null)}
          preventClose={busy}
          footer={
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setConfirmId(null)}
              >
                {t('payouts.cancel')}
              </Button>
              <Button disabled={busy} onClick={() => run(p, payouts.transfer)}>
                {t('payouts.ui.confirmTransfer')}
              </Button>
            </>
          }
        >
          <div className="bg-sunken/50 border-border-subtle rounded-control mt-5 border p-4">
            <p className="text-fg-strong text-xl font-semibold tabular-nums">
              {formatVnd(p.amount)}
            </p>
            <p className="text-fg mt-3 text-sm">{recipientName(p)}</p>
            <p className="text-fg-muted mt-1 text-sm">
              {p.bankName} •••• {p.accountLast4}
            </p>
          </div>
          <p className="text-fg mt-4 text-sm leading-relaxed">
            {t('payouts.ui.transferConfirmBody')}
          </p>
        </Modal>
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

  const selectedPayout =
    selected && (items.find((item) => item.id === selected.id) ?? selected)
  if (selectedPayout)
    return (
      <>
        <PayoutDetail
          payout={selectedPayout}
          recipient={recipientName(selectedPayout)}
          actions={actions(selectedPayout)}
          signals={signals(selectedPayout)}
          stage={stageLine(selectedPayout)}
          busy={busyId === selectedPayout.id}
          refreshing={payouts.isFetching || payouts.summaryFetching}
          refreshFailed={!!(payouts.error || payouts.summaryError)}
          onBack={() => {
            setSelected(null)
            setManual(null)
            setHoldId(null)
            setConfirmId(null)
          }}
          onRefresh={() => void payouts.refreshList()}
        />
        {toast && <Toast message={toast} onDone={clearToast} />}
      </>
    )

  return (
    <section ref={sectionRef} className="mt-6" aria-labelledby="payouts-title">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 id="payouts-title" className="font-serif text-xl font-semibold">
          {t('payouts.ui.queueTitle')}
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
          titleAddon={
            <HelpTip label={t('payouts.export.title')}>
              {t('payouts.export.body')}
            </HelpTip>
          }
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
                floating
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
                floating
              />
            </div>
          </div>
        </Modal>
      )}
      {banner()}
      {/* Filters in two rows: what and whom, then the ranges as paired fields */}
      <div className="border-border-subtle mt-4 grid gap-x-4 gap-y-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-[14rem_14rem_minmax(0,1fr)]">
        <ListFilter
          label={t('payouts.filter')}
          value={payouts.filters.status ?? ''}
          onChange={(value) => payouts.setFilters({ status: value || null })}
          options={[
            { value: '', label: t('payouts.ui.allStatuses') },
            ...STATUSES.map((s) => ({ value: s, label: statusLabel(s) })),
          ]}
          className={`${filterCls} [&>span]:sr-only`}
        />
        <ListFilter
          label={t('payouts.filters.kind')}
          value={payouts.filters.payoutType ?? ''}
          onChange={(value) =>
            payouts.setFilters({
              payoutType: value || undefined,
              recipientUserId: undefined,
            })
          }
          options={[
            { value: '', label: t('payouts.ui.allKinds') },
            { value: 'EXPERT_PAYOUT', label: t('payouts.kind.expertPayout') },
            { value: 'USER_REFUND', label: t('payouts.kind.clientRefund') },
          ]}
          className={`${filterCls} [&>span]:sr-only`}
        />
        {/* Only people the table holds orders for, those still waiting first; experts by name, clients by
            their account holder */}
        {/* Searchable: with many people a plain list is too long to scan. Typing only narrows the list;
            the table filters once a person is picked, and clearing the box shows everyone again */}
        <label className={`${filterCls} sm:col-span-2 lg:col-span-1`}>
          <span className="sr-only">{t('payouts.filters.recipient')}</span>
          <ListCombobox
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
      <details className="group rounded-control border-border-subtle bg-paper mt-4 border">
        <summary className="flex cursor-pointer list-none items-center gap-2 p-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <SlidersHorizontal size={16} aria-hidden="true" />
          {t('payouts.ui.advanced')}
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="ml-auto transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="grid items-end gap-x-4 gap-y-3 p-4 pt-0 sm:grid-cols-2 lg:grid-cols-[minmax(22rem,1.4fr)_minmax(13rem,1fr)_auto]">
          <fieldset className="min-w-0">
            <legend className={legendCls}>
              {t('payouts.filters.created')}
            </legend>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 [&_button]:whitespace-nowrap">
              <ListDateFilter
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
              <ListDateFilter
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
                    <ListFilterInput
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
                      className={`num [appearance:textfield] pr-7 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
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
            className="min-h-11 !w-11 justify-self-start !p-0"
            aria-label={t('payouts.filters.clear')}
            title={t('payouts.filters.clear')}
          >
            <FilterX size={20} aria-hidden="true" />
          </Button>
        </div>
      </details>
      {payouts.isFetching && !payouts.isLoading && (
        <p role="status" className="text-fg-muted mt-3 text-sm">
          {t('payouts.ui.refreshing')}
        </p>
      )}
      {(payouts.error || payouts.summaryError) && payouts.data && (
        <p role="alert" className="text-warning mt-3 text-sm">
          {t('disputes.ui.refreshFailed')}
        </p>
      )}
      <div className="paper mt-5 overflow-hidden">
        {payouts.error && !payouts.data ? (
          <div className="p-6">
            <LoadError error={payouts.error} />
          </div>
        ) : !payouts.isLoading && !items.length ? (
          <EmptyState
            title={filtered ? t('payouts.ui.noMatches') : t('payouts.empty')}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] table-fixed text-sm">
              <caption className="sr-only">{t('payouts.title')}</caption>
              <colgroup>
                {[14, 20, 17, 17, 17, 15].map((width, index) => (
                  <col key={index} style={{ width: `${width}%` }} />
                ))}
              </colgroup>
              <thead>
                <tr className="bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-4 [&>th]:text-left [&>th]:font-semibold [&>th]:whitespace-nowrap">
                  <th scope="col">{t('disputes.col.caseId')}</th>
                  <th scope="col">{t('payouts.col.recipient')}</th>
                  <SortableTh
                    column="kind"
                    sort={sorting.sort}
                    onSort={sorting.onSort}
                  >
                    {t('payouts.filters.kind')}
                  </SortableTh>
                  <SortableTh
                    column="amount"
                    sort={sorting.sort}
                    onSort={sorting.onSort}
                  >
                    {t('payouts.col.amount')}
                  </SortableTh>
                  <SortableTh
                    column="status"
                    sort={sorting.sort}
                    onSort={sorting.onSort}
                  >
                    {t('payouts.col.status')}
                  </SortableTh>
                  <th
                    scope="col"
                    className="bg-sunken sticky right-0 !text-right"
                  >
                    {t('payouts.col.actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {payouts.isLoading && <SkeletonRows cols={6} />}
                {items.map((p) => (
                  <tr
                    key={p.id}
                    onClick={(event) => {
                      if (
                        event.target instanceof Element &&
                        event.target.closest(
                          'a,button,input,select,textarea,summary'
                        )
                      )
                        return
                      if (
                        event.ctrlKey ||
                        event.metaKey ||
                        event.shiftKey ||
                        event.altKey ||
                        window.getSelection()?.toString() ||
                        payouts.isPlaceholderData
                      )
                        return
                      setSelected(p)
                    }}
                    className="group border-border-subtle bg-paper data-row focus-within:bg-row-hover cursor-pointer border-t [&>td]:px-4 [&>td]:py-5"
                  >
                    <td>
                      <button
                        type="button"
                        onClick={() => setSelected(p)}
                        disabled={payouts.isPlaceholderData}
                        className="text-fg-strong hover:text-accent-text block max-w-full truncate text-left font-semibold"
                      >
                        {p.reviewCaseId ? caseCode(p.reviewCaseId) : '—'}
                      </button>
                    </td>
                    <td>
                      <span className="block truncate" title={recipientName(p)}>
                        {recipientName(p)}
                      </span>
                    </td>
                    <td>
                      <StatusBadge
                        showIndicator={false}
                        status={{
                          label: t(
                            p.isExtra
                              ? 'payouts.kind.clientExtra'
                              : isRefund(p)
                                ? 'payouts.kind.clientRefund'
                                : 'payouts.kind.expertPayout'
                          ),
                          tone: isRefund(p) ? 'info' : 'neutral',
                        }}
                      />
                    </td>
                    <td className="font-medium whitespace-nowrap tabular-nums">
                      {formatVnd(p.amount)}
                    </td>
                    <td>
                      <StatusBadge
                        showIndicator={false}
                        status={{
                          label:
                            p.holdReason && p.status === 'PENDING'
                              ? t('payouts.ui.held')
                              : statusLabel(p.status),
                          tone: TONES[p.status],
                        }}
                      />
                    </td>
                    <td className="sticky right-0 bg-inherit !pl-0 text-right">
                      <RowAction
                        label={t('disputes.view')}
                        disabled={payouts.isPlaceholderData}
                        onClick={() => setSelected(p)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total > 0 && (
          <Pagination
            page={payouts.page}
            pageSize={payouts.pageSize}
            total={total}
            onPageChange={payouts.setPage}
            onPageSizeChange={payouts.setPageSize}
            label={t('payouts.title')}
          />
        )}
      </div>
      {toast && <Toast message={toast} onDone={clearToast} />}
    </section>
  )
}
