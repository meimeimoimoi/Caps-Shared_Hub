import { useCallback, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight,
  CheckCheck,
  FilterX,
  LoaderCircle,
  RefreshCw,
  Search,
} from 'lucide-react'
import { foldVietnamese, formatDateTime } from '@/lib/utils'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import { type ToastContent } from '@/components/ui/feedback/toast-content'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Pagination } from '@/components/ui/navigation/pagination'
import {
  BANK_REVIEW_PAGE_SIZE,
  type BankAccountOwner,
  type BankReviewStatus,
  type ReviewBankAccount,
} from '../api/bankReviewApi'
import { useBankReview } from '../hooks/useBankReview'
import { vietQrPayload } from '../utils/vietqr'

const STATUSES: BankReviewStatus[] = ['UNVERIFIED', 'VERIFIED', 'REJECTED']
const TONES = {
  UNVERIFIED: 'warning',
  VERIFIED: 'success',
  REJECTED: 'danger',
} as const
const MAX_REASON = 500

/** Review account details separately from the queue, with explicit confirmation before approval. */
export function BankAccountReviewTable({
  owner,
  asPage = false,
}: {
  owner: BankAccountOwner
  asPage?: boolean
}) {
  const { t } = useTranslation(['admin', 'common'])
  const review = useBankReview(owner)
  const copy = owner === 'CLIENT' ? 'bankReview.client' : 'bankReview'
  const [selected, setSelected] = useState<ReviewBankAccount | null>(null)
  const [mode, setMode] = useState<'detail' | 'verify' | 'reject'>('detail')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [qr, setQr] = useState(false)
  const [query, setQuery] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const nameOf = (a: ReviewBankAccount) =>
    review.users?.find((u) => u.id === a.userId)?.name ??
    review.names?.get(a.userId)?.name ??
    a.ownerEmail ??
    '—'
  const q = foldVietnamese(query.trim())
  const items = (review.data?.items ?? []).filter(
    (a) =>
      !q ||
      [
        nameOf(a),
        a.ownerEmail,
        a.bankName,
        a.accountNumber,
        a.accountHolderName,
      ].some((v) => foldVietnamese(v ?? '').includes(q))
  )
  const total = review.data?.total ?? 0
  const open = (a: ReviewBankAccount) => {
    setSelected(a)
    setMode('detail')
    setQr(false)
    setReason('')
    setActionError(null)
  }
  const run = async () => {
    if (!selected || busy || (mode === 'reject' && !reason.trim())) return
    setBusy(true)
    setActionError(null)
    try {
      if (mode === 'verify') await review.verify(selected.id)
      else await review.reject(selected.id, reason.trim())
      setSelected(null)
      setToast(
        t(mode === 'verify' ? 'bankReview.verified' : 'bankReview.rejected')
      )
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : t('common:states.actionFailed')
      )
    } finally {
      setBusy(false)
    }
  }
  const badge = (a: ReviewBankAccount, solid = false) => (
    <StatusBadge
      showIndicator={false}
      variant={solid ? 'solid' : 'soft'}
      status={{
        label: t(`bankReview.status.${a.status}`),
        tone: TONES[a.status],
      }}
    />
  )
  return (
    <section className="mt-6 min-w-0" aria-label={t(`${copy}.title`)}>
      {!asPage && <h2 className="text-h2 mb-5">{t(`${copy}.title`)}</h2>}
      <div className="mb-5 grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_240px_auto]">
        <label className="border-border-control bg-paper rounded-control focus-within:border-accent flex h-11 min-w-0 items-center gap-3 border px-4">
          <Search
            size={19}
            className="text-fg-muted shrink-0"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('bankReview.ui.search')}
            placeholder={t('bankReview.ui.search')}
            className="text-fg-strong placeholder:text-fg-muted w-full min-w-0 bg-transparent text-sm outline-none"
          />
        </label>
        <CustomSelect
          value={review.status ?? ''}
          onChange={(v) => review.setStatus(v || null)}
          label={t('bankReview.filter')}
          floating
          className="[&>span]:sr-only"
          triggerClassName="!h-11 !min-h-11"
          options={[
            { value: '', label: t('bankReview.all') },
            ...STATUSES.map((value) => ({
              value,
              label: t(`bankReview.status.${value}`),
            })),
          ]}
        />
        <div className="flex gap-2">
          {(query || review.status !== 'UNVERIFIED') && (
            <button
              type="button"
              className="btn btn-secondary !h-11 !px-3"
              title={t('bankReview.ui.reset')}
              aria-label={t('bankReview.ui.reset')}
              onClick={() => {
                setQuery('')
                review.setStatus('UNVERIFIED')
              }}
            >
              <FilterX size={18} />
            </button>
          )}
          <button
            type="button"
            onClick={() => void review.refetch()}
            disabled={review.isFetching}
            aria-busy={review.isFetching}
            className="btn btn-primary !h-11"
          >
            <RefreshCw
              size={17}
              className={review.isFetching ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            {t('disputes.ui.refresh')}
          </button>
        </div>
      </div>
      {review.error && (
        <p role="alert" className="text-danger mb-4 text-sm">
          {t('bankReview.ui.loadError')}
        </p>
      )}
      <div className="paper overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] table-fixed text-sm">
            <colgroup>
              {[19, 22, 21, 21, 17].map((w, i) => (
                <col key={i} style={{ width: `${w}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr className="bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-4 [&>th]:text-left [&>th]:font-semibold">
                <th>{t(`${copy}.col.owner`)}</th>
                <th>{t('bankReview.col.account')}</th>
                <th>{t('bankReview.ui.holder')}</th>
                <th>{t('bankReview.col.status')}</th>
                <th className="bg-sunken sticky right-0 !text-right">
                  {t('bankReview.col.actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {review.isLoading && <SkeletonRows cols={5} />}
              {items.map((a) => (
                <tr
                  key={a.id}
                  tabIndex={review.isPlaceholderData ? -1 : 0}
                  aria-label={`${t('bankReview.ui.detail')}: ${nameOf(a)}`}
                  className="group border-border-subtle hover:bg-sunken/60 focus-visible:outline-accent bg-paper cursor-pointer border-t [&>td]:px-4 [&>td]:py-5"
                  onKeyDown={(e) => {
                    if (
                      e.target === e.currentTarget &&
                      (e.key === 'Enter' || e.key === ' ')
                    ) {
                      e.preventDefault()
                      open(a)
                    }
                  }}
                  onClick={(e) => {
                    if (
                      review.isPlaceholderData ||
                      e.ctrlKey ||
                      e.metaKey ||
                      e.shiftKey ||
                      e.altKey ||
                      window.getSelection()?.toString() ||
                      (e.target as HTMLElement).closest('button,a,input')
                    )
                      return
                    open(a)
                  }}
                >
                  <td>
                    <p
                      className="text-fg-strong truncate font-semibold"
                      title={nameOf(a)}
                    >
                      {nameOf(a)}
                    </p>
                  </td>
                  <td>
                    <p className="text-fg-strong truncate" title={a.bankName}>
                      {a.bankName}
                    </p>
                    <p className="text-fg-muted mt-1 tabular-nums">
                      •••• {a.accountNumber.slice(-4)}
                    </p>
                  </td>
                  <td className="truncate" title={a.accountHolderName}>
                    {a.accountHolderName}
                  </td>
                  <td>{badge(a)}</td>
                  <td className="bg-paper sticky right-0 group-hover:bg-[color-mix(in_srgb,var(--color-sunken)_60%,var(--color-paper))]">
                    <button
                      type="button"
                      disabled={review.isPlaceholderData}
                      className="text-accent-text inline-flex min-h-11 w-full items-center justify-end gap-2 font-semibold whitespace-nowrap"
                      onClick={() => open(a)}
                    >
                      {t('bankReview.ui.detail')}
                      <ArrowRight size={17} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
              {!review.isLoading && !review.error && !items.length && (
                <tr>
                  <td
                    colSpan={5}
                    className="text-fg-muted px-5 py-16 text-center"
                  >
                    {q ? t('bankReview.ui.noMatches') : t(`${copy}.empty`)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {total > BANK_REVIEW_PAGE_SIZE && (
          <div className="border-border-subtle border-t p-4">
            <Pagination
              page={review.page}
              pageSize={BANK_REVIEW_PAGE_SIZE}
              total={total}
              onPageChange={(page) => {
                setQuery('')
                review.setPage(page)
              }}
              label={t(`${copy}.title`)}
            />
          </div>
        )}
      </div>
      {selected && (
        <Modal
          title={t(
            mode === 'verify'
              ? 'bankReview.ui.confirmVerify'
              : mode === 'reject'
                ? 'bankReview.confirmReject'
                : 'bankReview.ui.detailTitle'
          )}
          preventClose={busy}
          onClose={() => setSelected(null)}
          footer={
            <>
              {mode === 'detail' ? (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setSelected(null)}
                  >
                    {t('common:actions.close')}
                  </button>
                  {selected.status === 'UNVERIFIED' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary text-danger"
                        onClick={() => setMode('reject')}
                      >
                        {t('bankReview.reject')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setMode('verify')}
                      >
                        {t('bankReview.verify')}
                      </button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setMode('detail')
                      setActionError(null)
                    }}
                    className="btn btn-secondary"
                  >
                    {t('bankReview.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={busy || (mode === 'reject' && !reason.trim())}
                    aria-busy={busy}
                    onClick={() => void run()}
                    className={`btn ${mode === 'reject' ? 'btn-danger' : 'btn-primary'}`}
                  >
                    {busy && (
                      <LoaderCircle size={16} className="animate-spin" />
                    )}
                    {t(
                      mode === 'verify'
                        ? 'bankReview.verify'
                        : 'bankReview.confirmReject'
                    )}
                  </button>
                </>
              )}
            </>
          }
        >
          <div className="mt-5 space-y-5">
            <div className="border-border-subtle bg-sunken/50 rounded-control border p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-fg-strong font-semibold break-words">
                  {nameOf(selected)}
                </p>
                {badge(selected, true)}
              </div>
              {selected.ownerEmail && (
                <p className="text-fg mt-2 text-sm break-all">
                  {selected.ownerEmail}
                </p>
              )}
            </div>
            <dl className="divide-border-subtle divide-y text-sm">
              {[
                [t('bankReview.col.account'), selected.bankName],
                [t('bankReview.ui.accountNumber'), selected.accountNumber],
                [t('bankReview.ui.holder'), selected.accountHolderName],
                [
                  t('bankReview.col.createdAt'),
                  formatDateTime(selected.createdAt),
                ],
                ...(selected.reviewedAt
                  ? [
                      [
                        t('bankReview.ui.reviewedAt'),
                        formatDateTime(selected.reviewedAt),
                      ],
                    ]
                  : []),
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="grid gap-2 py-3 sm:grid-cols-[140px_minmax(0,1fr)]"
                >
                  <dt className="text-fg-muted">{label}</dt>
                  <dd className="text-fg-strong font-medium [overflow-wrap:anywhere]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            {selected.rejectionReason && (
              <div className="border-danger text-fg-strong border-l-4 pl-4 text-sm">
                <p className="font-semibold">{t('bankReview.reason')}</p>
                <p className="mt-2 [overflow-wrap:anywhere] whitespace-pre-wrap">
                  {selected.rejectionReason}
                </p>
              </div>
            )}
            {mode === 'detail' && selected.status === 'UNVERIFIED' && (
              <div className="border-border-subtle border-t pt-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    aria-expanded={qr}
                    onClick={() => setQr(!qr)}
                  >
                    {t(qr ? 'bankReview.hideQr' : 'bankReview.showQr')}
                  </button>
                  <HelpTip label={t('bankReview.showQr')}>
                    {t(`${copy}.help`)}
                  </HelpTip>
                </div>
                {qr && (
                  <div className="mt-4 flex justify-center">
                    <QRCodeSVG
                      value={vietQrPayload(
                        selected.bankBin,
                        selected.accountNumber
                      )}
                      size={192}
                      marginSize={3}
                      role="img"
                      aria-label={t('bankReview.qrHint')}
                      className="rounded-control max-w-full bg-white"
                    />
                  </div>
                )}
              </div>
            )}
            {mode === 'verify' && (
              <div className="border-border-subtle bg-sunken/40 rounded-control flex gap-3 border p-4 text-sm leading-relaxed">
                <CheckCheck
                  size={22}
                  className="text-accent-text shrink-0"
                  aria-hidden="true"
                />
                <p>{t('bankReview.ui.verifyNotice')}</p>
              </div>
            )}
            {mode === 'reject' && (
              <div>
                <label
                  htmlFor="bank-rejection-reason"
                  className="text-fg-strong mb-2 block text-sm font-semibold"
                >
                  {t('bankReview.reason')}
                </label>
                <textarea
                  id="bank-rejection-reason"
                  autoFocus
                  rows={4}
                  maxLength={MAX_REASON}
                  disabled={busy}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="border-border-control bg-paper text-fg-strong focus-visible:border-accent rounded-control w-full resize-none border p-3 text-sm outline-none"
                />
                <p className="text-fg-muted mt-2 text-right text-xs tabular-nums">
                  {reason.length}/{MAX_REASON}
                </p>
              </div>
            )}
            {actionError && (
              <p role="alert" className="text-danger text-sm">
                {actionError}
              </p>
            )}
          </div>
        </Modal>
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </section>
  )
}
