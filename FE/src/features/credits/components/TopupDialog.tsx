import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Check,
  CircleAlert,
  CircleCheck,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  ScanLine,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Modal } from '@/components/ui/feedback/modal'
import { useFormatters } from '@/hooks/useFormatters'
import { Countdown } from '@/features/review-case/components/CaseUi'
import { createTopup, TOPUP_MAX, TOPUP_MIN } from '../api/creditsApi'
import { useTopupStatus } from '../hooks/useTopup'
import type { Topup } from '../types'

const inputCls =
  'border-border-control rounded-control shadow-control bg-paper h-control num w-full border px-3 text-base font-normal'

/* One transfer detail; copyable values get a copy button that confirms for a moment */
function Row({
  label,
  copy,
  children,
}: {
  label: string
  copy?: string
  children: ReactNode
}) {
  const { t } = useTranslation('reviewCase')
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const onCopy = () => {
    if (!copy) return
    void navigator.clipboard.writeText(copy).then(() => {
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <dt className="text-fg-muted text-xs">{label}</dt>
        <dd className="text-fg-strong num mt-0.5 font-semibold break-all">
          {children}
        </dd>
      </div>
      {copy && (
        <button
          type="button"
          onClick={onCopy}
          aria-label={t('wallet.topup.copy', { field: label })}
          className="btn btn-press btn-ghost h-8 flex-none gap-1.5 px-2.5 text-xs"
        >
          {copied ? (
            <Check size={14} aria-hidden="true" className="text-success" />
          ) : (
            <Copy size={14} aria-hidden="true" />
          )}
          <span aria-live="polite">
            {copied ? t('wallet.topup.copied') : t('wallet.topup.copyShort')}
          </span>
        </button>
      )}
    </div>
  )
}

/* Final state of a payment: a large icon above one sentence */
function Outcome({
  tone,
  children,
}: {
  tone: 'success' | 'danger'
  children: ReactNode
}) {
  const Icon = tone === 'success' ? CircleCheck : CircleAlert
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className="flex flex-col items-center gap-3 py-6 text-center"
    >
      <span
        className={
          tone === 'success'
            ? 'bg-success-soft text-success grid size-14 place-items-center rounded-full'
            : 'bg-danger-soft text-danger grid size-14 place-items-center rounded-full'
        }
      >
        <Icon size={28} aria-hidden="true" />
      </span>
      <p className="text-fg-strong max-w-sm font-semibold">{children}</p>
    </div>
  )
}

/* Top-up through PayOS: pick an amount, then pay on the PayOS page (its QR code) or by transfer before it expires.
 * Credits arrive when PayOS confirms the transfer; the dialog keeps asking billing until then. */
export function TopupDialog({
  initialAmount,
  casePayment,
  onClose,
}: {
  initialAmount?: number
  /** Pays a review case fee instead of topping up: the link is created on open, onPaid runs once PayOS confirms */
  casePayment?: { create: () => Promise<Topup>; onPaid: () => void }
  onClose: () => void
}) {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const [amount, setAmount] = useState(
    initialAmount ? String(initialAmount) : ''
  )
  const [topup, setTopup] = useState<Topup | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const status = useTopupStatus(topup).data?.status
  // A case payment closes itself once its 15-minute link expires
  const expire = useCallback(() => {
    setExpired(true)
    if (casePayment) onClose()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- set once per open
  }, [])
  const value = Number(amount)
  const paid = status === 'SUCCEEDED'
  const ended = !paid && (expired || status === 'FAILED')
  // A case payment cannot be dismissed while waiting for the transfer
  const locked = !!casePayment && !paid && !ended
  const [confirming, setConfirming] = useState(false)
  // Closing an unpaid case payment asks first; the link stays valid, reopening creates a new one
  const requestClose = () => (locked ? setConfirming(true) : onClose())

  const startCase = useCallback(() => {
    if (!casePayment) return
    setBusy(true)
    setError(null)
    casePayment
      .create()
      .then((created) => {
        setExpired(false)
        setTopup(created)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the link is created once per open
  }, [])
  useEffect(startCase, [startCase])
  useEffect(() => {
    if (paid) casePayment?.onPaid()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once when the payment succeeds
  }, [paid])

  const start = () => {
    if (!Number.isInteger(value) || value < TOPUP_MIN || value > TOPUP_MAX)
      return setError(
        t('wallet.topup.range', {
          min: format.money(TOPUP_MIN),
          max: format.money(TOPUP_MAX),
        })
      )
    setBusy(true)
    setError(null)
    createTopup(value)
      .then((created) => {
        setExpired(false)
        setTopup(created)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }

  if (!topup && casePayment)
    return (
      <Modal
        title={t('wallet.topup.caseTitle')}
        onClose={onClose}
        footer={
          <>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-press btn-secondary"
            >
              {t('wallet.topup.cancel')}
            </button>
            {error && (
              <button
                type="button"
                onClick={startCase}
                className="btn btn-press btn-primary"
              >
                {t('wallet.topup.again')}
              </button>
            )}
          </>
        }
      >
        {error ? (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        ) : (
          <p className="text-fg-muted text-sm" aria-live="polite">
            {busy && t('wallet.topup.creating')}
          </p>
        )}
      </Modal>
    )

  if (!topup)
    return (
      <Modal
        title={t('wallet.topup.title')}
        onClose={onClose}
        onSubmit={start}
        footer={
          <>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-press btn-secondary"
            >
              {t('wallet.topup.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="btn btn-press btn-primary"
            >
              {busy ? t('wallet.topup.creating') : t('wallet.topup.create')}
            </button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          {t('wallet.topup.amount')}
          <input
            required
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))}
            placeholder="100000"
            className={inputCls}
          />
        </label>
        {error && (
          <p role="alert" className="text-danger mt-2 text-sm">
            {error}
          </p>
        )}
      </Modal>
    )

  return (
    <Modal
      title={t('wallet.topup.payTitle', { amount: format.money(topup.amount) })}
      onClose={requestClose}
      size={paid || ended ? 'md' : 'lg'}
      footer={
        <>
          {ended && (
            <button
              type="button"
              onClick={() => {
                setTopup(null)
                startCase()
              }}
              className="btn btn-press btn-secondary"
            >
              {t('wallet.topup.again')}
            </button>
          )}
          {/* Closing is not the main action while waiting for the transfer */}
          {/* Rendered inside the payment dialog so the native top layer stacks it above */}
          {confirming && locked && (
            <Modal
              title={t('wallet.topup.confirmCloseTitle')}
              onClose={() => setConfirming(false)}
              footer={
                <>
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn btn-press btn-secondary"
                  >
                    {t('wallet.topup.closeAnyway')}
                  </button>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setConfirming(false)}
                    className="btn btn-press btn-primary"
                  >
                    {t('wallet.topup.stay')}
                  </button>
                </>
              }
            >
              <p className="mt-2 text-sm">
                {t('wallet.topup.confirmClose', {
                  time: new Date(topup.expiresAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                })}
              </p>
            </Modal>
          )}
          <button
            type="button"
            onClick={requestClose}
            className={`btn btn-press ${paid ? 'btn-primary' : 'btn-secondary'}`}
          >
            {paid ? t('wallet.topup.done') : t('wallet.topup.close')}
          </button>
        </>
      }
    >
      {paid ? (
        <Outcome tone="success">
          {t(casePayment ? 'wallet.topup.casePaid' : 'wallet.topup.paid')}
        </Outcome>
      ) : ended ? (
        <Outcome tone="danger">
          {status === 'FAILED'
            ? t('wallet.topup.failed')
            : t('wallet.topup.expired')}
        </Outcome>
      ) : (
        <div className="mt-1 space-y-5">
          {/* QR on the left, the same details for a manual transfer on the right; stacked on phones */}
          <div className="grid gap-5 md:grid-cols-[auto_minmax(0,1fr)] md:items-start">
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-control border-border bg-paper border p-3 shadow-sm">
                <QRCodeSVG
                  value={topup.qrCode}
                  size={200}
                  marginSize={1}
                  role="img"
                  aria-label={t('wallet.topup.scanHint')}
                />
              </div>
              <p className="text-fg-muted flex items-center gap-1.5 text-xs">
                <ScanLine size={14} aria-hidden="true" />
                {t('wallet.topup.scanHint')}
              </p>
            </div>

            <div className="flex min-w-0 flex-col gap-3">
              <p className="bg-surface-muted text-fg-strong inline-flex items-center gap-2 self-start rounded-full px-3 py-1.5 text-sm">
                <Clock size={15} aria-hidden="true" className="text-fg-muted" />
                {t('wallet.topup.expiresIn')}
                <Countdown
                  dueAt={topup.expiresAt}
                  onExpire={expire}
                  soonMs={120_000}
                  className="font-semibold"
                />
              </p>
              <dl className="rounded-control border-border divide-border divide-y border text-sm">
                <Row
                  label={t('wallet.topup.amountLabel')}
                  copy={String(topup.amount)}
                >
                  {format.money(topup.amount)}
                </Row>
                {topup.accountName && (
                  <Row label={t('wallet.topup.accountName')}>
                    {topup.accountName}
                  </Row>
                )}
                {topup.accountNumber && (
                  <Row
                    label={t('wallet.topup.accountNumber')}
                    copy={topup.accountNumber}
                  >
                    {topup.accountNumber}
                  </Row>
                )}
                {topup.transferNote && (
                  <Row label={t('wallet.topup.note')} copy={topup.transferNote}>
                    {topup.transferNote}
                  </Row>
                )}
              </dl>
              <a
                href={topup.checkoutUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-press btn-secondary w-full gap-2 no-underline"
              >
                {t('wallet.topup.openPayos')}
                <ExternalLink size={15} aria-hidden="true" />
              </a>
            </div>
          </div>

          <p
            className="bg-accent-soft text-fg-strong rounded-control flex items-start gap-2.5 px-4 py-3 text-sm"
            aria-live="polite"
          >
            <Loader2
              size={16}
              aria-hidden="true"
              className="text-accent-text mt-0.5 flex-none animate-spin motion-reduce:animate-none"
            />
            {t(
              casePayment ? 'wallet.topup.caseWaiting' : 'wallet.topup.waiting'
            )}
          </p>
        </div>
      )}
    </Modal>
  )
}
