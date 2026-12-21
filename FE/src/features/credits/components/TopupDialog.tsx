import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react'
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
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { useFormatters } from '@/hooks/useFormatters'
import { useAuthStore } from '@/features/auth/store/authStore'
import { Countdown } from '@/features/review-case/components/CaseUi'
import { createTopup, TOPUP_MAX, TOPUP_MIN } from '../api/creditsApi'
import { useTopupStatus } from '../hooks/useTopup'
import {
  openPayment,
  forgetPayment,
} from '../hooks/paymentSession'
import type { Topup } from '../types'

const inputCls =
  'border-border-control focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/20 rounded-lg bg-paper num h-14 w-full border px-4 pr-12 text-2xl font-semibold'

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
    <div className="flex items-center justify-between gap-3 px-4 py-2">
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
          title={
            copied
              ? t('wallet.topup.copied')
              : t('wallet.topup.copy', { field: label })
          }
          className="border-border-subtle text-fg hover:bg-sunken focus-visible:outline-accent grid size-11 shrink-0 place-items-center rounded-lg border transition-colors focus-visible:outline-2"
        >
          {copied ? (
            <Check size={17} aria-hidden="true" className="text-success" />
          ) : (
            <Copy size={17} aria-hidden="true" />
          )}
          <span className="sr-only" aria-live="polite">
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
  tone: 'success' | 'danger' | 'warning'
  children: ReactNode
}) {
  const Icon =
    tone === 'success' ? CircleCheck : tone === 'warning' ? Clock : CircleAlert
  return (
    <div
      role={tone === 'success' ? 'status' : 'alert'}
      className="mt-4 flex flex-col items-center gap-3 text-center"
    >
      <span
        className={
          tone === 'success'
            ? 'bg-success-soft text-success grid size-14 place-items-center rounded-full'
            : tone === 'warning'
              ? 'bg-warning-soft text-warning grid size-14 place-items-center rounded-full'
              : 'bg-danger-soft text-danger grid size-14 place-items-center rounded-full'
        }
      >
        <Icon size={28} aria-hidden="true" />
      </span>
      <div className="text-fg-strong w-full space-y-3 text-left text-sm leading-relaxed">
        {children}
      </div>
    </div>
  )
}

/* Top-up through PayOS: pick an amount, then pay on the PayOS page (its QR code) or by transfer before it expires.
 * Credits arrive when PayOS confirms the transfer; the dialog keeps asking billing until then. */
interface TopupDialogProps {
  initialAmount?: number
  /** Pays a review case fee instead of topping up: the link is created on open, onPaid runs once PayOS confirms */
  casePayment?: {
    caseId: string
    create: () => Promise<Topup>
    onPaid: () => void
  }
  onClose: () => void
}

export function TopupDialog(props: TopupDialogProps) {
  const session = useAuthStore((state) => state.sessionScope)
  const [openedIn] = useState(session)
  const { onClose } = props
  useEffect(() => {
    if (session !== openedIn) onClose()
  }, [session, openedIn, onClose])
  return session === openedIn ? <PaymentDialog {...props} /> : null
}

function PaymentDialog({ initialAmount, casePayment, onClose }: TopupDialogProps) {
  const { t } = useTranslation('reviewCase')
  const amountId = useId()
  const format = useFormatters()
  const [amount, setAmount] = useState(
    initialAmount ? String(initialAmount) : ''
  )
  const scope = casePayment ? `case:${casePayment.caseId}` : 'wallet'
  const [topup, setTopup] = useState<Topup | null>(null)
  const [notTransferred, setNotTransferred] = useState(false)
  const creationLock = useRef(false)
  const retryLock = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(() =>
    Boolean(topup && Date.parse(topup.expiresAt) <= Date.now())
  )
  const paymentQuery = useTopupStatus(topup)
  const status = paymentQuery.data?.status
  // Keep an expired link visible so a late confirmation can still be observed.
  const expire = useCallback(() => setExpired(true), [])
  const value = Number(amount)
  const paid = status === 'SUCCEEDED'
  const ended = !paid && (expired || status === 'FAILED' || status === 'CANCELLED' || status === 'EXPIRED')
  // A case payment cannot be dismissed while waiting for the transfer
  const locked = Boolean(topup) && !paid && !ended
  const [confirming, setConfirming] = useState(false)
  // Closing keeps the same payment recoverable; it never cancels the provider order.
  const requestClose = () => {
    if (busy) return
    // A nested dialog's Escape event can also reach this parent through React.
    if (confirming) return setConfirming(false)
    if (locked) return setConfirming(true)
    if (paid && topup && !casePayment) forgetPayment(scope, topup.paymentId)
    onClose()
  }

  const startCase = useCallback(() => {
    if (!casePayment || creationLock.current) return
    creationLock.current = true
    setBusy(true)
    setError(null)
    openPayment(scope, casePayment.create)
      .then((created) => {
        setExpired(Date.parse(created.expiresAt) <= Date.now())
        setTopup(created)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => {
        creationLock.current = false
        setBusy(false)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the link is created once per open
  }, [])
  useEffect(startCase, [startCase])
  const notifiedPayment = useRef<string | null>(null)
  useEffect(() => {
    if (paid && topup && notifiedPayment.current !== topup.paymentId) {
      notifiedPayment.current = topup.paymentId
      casePayment?.onPaid()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once when the payment succeeds
  }, [paid])

  const start = () => {
    if (creationLock.current || busy) return
    if (!Number.isInteger(value) || value < TOPUP_MIN || value > TOPUP_MAX)
      return setError(
        t('wallet.topup.range', {
          min: format.money(TOPUP_MIN),
          max: format.money(TOPUP_MAX),
        })
      )
    creationLock.current = true
    setBusy(true)
    setError(null)
    openPayment(scope, () => createTopup(value), value)
      .then((created) => {
        setExpired(Date.parse(created.expiresAt) <= Date.now())
        setTopup(created)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => {
        creationLock.current = false
        setBusy(false)
      })
  }

  const retryPayment = async () => {
    if (!topup || retryLock.current || busy || !notTransferred) return
    retryLock.current = true
    setBusy(true)
    setError(null)
    try {
      const latest = await paymentQuery.refetch()
      if (latest.isError || !latest.data) {
        setError(t('wallet.topup.checkFailed'))
        return
      }
      if (latest.data.status === 'SUCCEEDED') return
      if (
        latest.data.status === 'PENDING' &&
        Date.parse(topup.expiresAt) > Date.now()
      ) {
        setExpired(false)
        return
      }
      forgetPayment(scope, topup.paymentId)
      setNotTransferred(false)
      setTopup(null)
      if (casePayment) startCase()
    } finally {
      retryLock.current = false
      if (!creationLock.current) setBusy(false)
    }
  }

  if (!topup && casePayment)
    return (
      <Modal
        showCloseButton={false}
        bodyClassName="[&_h2]:font-sans [&_h2]:text-xl [&_h2]:font-semibold"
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
            <span className="text-fg mt-3 block">
              {t('wallet.topup.creationUncertain')}
            </span>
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
        showCloseButton={false}
        bodyClassName="[&_h2]:font-sans [&_h2]:text-xl [&_h2]:font-semibold"
        title={t('wallet.topup.title')}
        onClose={onClose}
        preventClose={busy}
        titleAddon={
          <HelpTip label={t('wallet.topup.title')}>
            <p>
              {t('wallet.topup.range', {
                min: format.money(TOPUP_MIN),
                max: format.money(TOPUP_MAX),
              })}
            </p>
            <p className="mt-2">{t('wallet.topup.createHelp')}</p>
          </HelpTip>
        }
        onSubmit={start}
        footer={
          <>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="btn btn-press btn-secondary disabled:opacity-60"
            >
              {t('wallet.topup.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="btn btn-press btn-primary min-w-44 disabled:opacity-60"
            >
              <Loader2
                size={17}
                aria-hidden="true"
                className={
                  busy ? 'animate-spin motion-reduce:animate-none' : 'invisible'
                }
              />
              {t('wallet.topup.create')}
            </button>
          </>
        }
      >
        <div className="mt-5 space-y-4">
          <div>
            <label
              htmlFor={amountId}
              className="text-fg-strong flex items-center gap-1 text-sm font-semibold"
            >
              {t('wallet.topup.amount')}{' '}
              <span className="text-danger" aria-hidden="true">
                *
              </span>
            </label>
            <div className="relative mt-2">
              <input
                id={amountId}
                required
                inputMode="numeric"
                autoComplete="off"
                value={amount}
                disabled={busy}
                onChange={(event) => {
                  setAmount(event.target.value.replace(/\D/g, ''))
                  if (error) setError(null)
                }}
                aria-invalid={!!error}
                aria-describedby={error ? `${amountId}-error` : undefined}
                placeholder="100000"
                className={inputCls}
              />
              <span className="text-fg-muted pointer-events-none absolute inset-y-0 right-4 flex items-center text-base">
                ₫
              </span>
            </div>
          </div>
          <div
            className="flex flex-wrap gap-2"
            role="group"
            aria-label={t('wallet.topup.suggested')}
          >
            {[100000, 500000, 1000000].map((suggested) => (
              <button
                key={suggested}
                type="button"
                disabled={busy}
                aria-pressed={value === suggested}
                onClick={() => {
                  setAmount(String(suggested))
                  setError(null)
                }}
                className="border-border-subtle text-fg hover:border-accent hover:text-accent-text aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent-text focus-visible:outline-accent min-h-11 rounded-lg border px-4 text-sm font-medium focus-visible:outline-2 disabled:opacity-60"
              >
                {format.money(suggested)}
              </button>
            ))}
          </div>
        </div>
        {error && (
          <p
            id={`${amountId}-error`}
            role="alert"
            className="text-danger mt-3 text-sm"
          >
            {error}
          </p>
        )}
      </Modal>
    )

  if (confirming && locked)
    return (
      <Modal
        showCloseButton={false}
        bodyClassName="[&_h2]:font-sans [&_h2]:text-xl [&_h2]:font-semibold"
        title={t('wallet.topup.confirmCloseTitle')}
        titleAddon={
          <HelpTip label={t('wallet.topup.confirmCloseTitle')}>
            {t('wallet.topup.closePaymentHelp')}
          </HelpTip>
        }
        onClose={() => setConfirming(false)}
        footer={
          <>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-press btn-secondary max-sm:w-full"
            >
              {t('wallet.topup.closeAnyway')}
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => setConfirming(false)}
              className="btn btn-press btn-primary max-sm:w-full"
            >
              {t('wallet.topup.stay')}
            </button>
          </>
        }
      >
        <div className="mt-4 space-y-3 text-sm">
          <p className="text-fg-strong">{t('wallet.topup.closeSummary')}</p>
          <div className="bg-warning-soft text-warning flex items-start gap-2 rounded-lg p-3">
            <CircleAlert
              size={18}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <p>{t('wallet.topup.closeAlreadyTransferred')}</p>
          </div>
        </div>
      </Modal>
    )

  return (
    <Modal
      showCloseButton={false}
      bodyClassName="[&_h2]:font-sans [&_h2]:text-xl [&_h2]:font-semibold"
      title={
        paid
          ? t('wallet.topup.successTitle')
          : ended
            ? t(
                status === 'FAILED'
                  ? 'wallet.topup.failedTitle'
                  : 'wallet.topup.expiredTitle'
              )
            : t('wallet.topup.payTitle', { amount: format.money(topup.amount) })
      }
      titleAddon={
        <HelpTip label={t('wallet.topup.paymentHelpLabel')}>
          {paid
            ? t(
                casePayment
                  ? 'wallet.topup.successCaseNext'
                  : 'wallet.topup.successWalletNext'
              )
            : ended
              ? t('wallet.topup.endedTransferred')
              : t('wallet.topup.paymentHelpShort')}
        </HelpTip>
      }
      onClose={requestClose}
      preventClose={busy}
      size={paid || ended ? 'md' : 'lg'}
      footer={
        <>
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            className={`btn btn-press ${paid ? 'btn-primary' : ended ? 'btn-ghost border-0! text-fg' : 'btn-secondary'}`}
          >
            {paid
              ? t(
                  casePayment
                    ? 'wallet.topup.backCase'
                    : 'wallet.topup.backWallet'
                )
              : t('wallet.topup.close')}
          </button>
          {!paid && !ended && topup.checkoutUrl && (
            <a
              href={topup.checkoutUrl}
              title={t('wallet.topup.providerPageHelp')}
              target="_blank"
              rel="noreferrer"
              className="btn btn-press btn-primary gap-2 no-underline max-sm:w-full"
            >
              {t('wallet.topup.openPayos')}
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          )}
          {ended && (
            <button
              type="button"
              onClick={() =>
                notTransferred
                  ? void retryPayment()
                  : void paymentQuery.refetch()
              }
              disabled={busy || paymentQuery.isFetching}
              aria-busy={busy || paymentQuery.isFetching}
              className="btn btn-primary min-w-44 disabled:opacity-60"
            >
              <Loader2
                size={17}
                aria-hidden="true"
                className={
                  busy || paymentQuery.isFetching
                    ? 'animate-spin motion-reduce:animate-none'
                    : 'invisible'
                }
              />
              {t(
                notTransferred
                  ? 'wallet.topup.again'
                  : 'wallet.topup.checkStatus'
              )}
            </button>
          )}
        </>
      }
    >
      {paid ? (
        <Outcome tone="success">
          <div className="bg-success-soft flex flex-wrap items-center justify-between gap-3 rounded-lg p-4">
            <span className="text-success font-medium">
              {t('wallet.topup.confirmedAmount')}
            </span>
            <strong className="text-fg-strong text-2xl tabular-nums">
              {format.money(topup.amount)}
            </strong>
          </div>
          <p>
            {t(
              casePayment
                ? 'wallet.topup.casePaidShort'
                : 'wallet.topup.walletPaidShort'
            )}
          </p>
        </Outcome>
      ) : ended ? (
        <Outcome tone={status === 'FAILED' ? 'danger' : 'warning'}>
          <div className="bg-sunken/60 flex flex-wrap items-center justify-between gap-3 rounded-lg p-3">
            <span>{t('wallet.topup.amountLabel')}</span>
            <strong className="tabular-nums">
              {format.money(topup.amount)}
            </strong>
          </div>
          <div className="bg-warning-soft text-warning flex items-start gap-2 rounded-lg p-3">
            <CircleAlert
              size={18}
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <p>{t('wallet.topup.endedTransferred')}</p>
          </div>
          <label className="bg-sunken/60 flex cursor-pointer items-start gap-3 rounded-lg p-3 text-sm">
            <input
              type="checkbox"
              checked={notTransferred}
              disabled={busy}
              onChange={(event) => setNotTransferred(event.target.checked)}
              className="app-custom-checkbox mt-0.5 shrink-0 disabled:cursor-not-allowed disabled:opacity-60"
            />
            <span>{t('wallet.topup.notTransferred')}</span>
          </label>
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          {paymentQuery.isError && (
            <p role="alert" className="text-danger">
              {t('wallet.topup.checkFailed')}
            </p>
          )}
        </Outcome>
      ) : (
        <div className="mt-4 space-y-3">
          {/* QR on the left, the same details for a manual transfer on the right; stacked on phones */}
          {paymentQuery.isError && (
            <p role="alert" className="text-danger text-sm">
              {t('wallet.topup.checkFailed')}
            </p>
          )}
          <div className="bg-accent-soft flex flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-sm">
            <span className="text-accent-text flex items-center gap-2 font-semibold">
              <Loader2
                size={17}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
              {t('wallet.topup.pendingLabel')}
            </span>
            <span className="text-fg-strong inline-flex items-center gap-2">
              <Clock size={16} aria-hidden="true" />
              {t('wallet.topup.expiresIn')}
              <Countdown
                dueAt={topup.expiresAt}
                onExpire={expire}
                showSeconds
                className="text-accent-text font-semibold tabular-nums"
              />
            </span>
          </div>
          <div className="grid items-stretch gap-3 md:grid-cols-2">
            {topup.qrCode && (<div
              data-payment-card="qr"
              className="border-border-subtle flex min-w-0 flex-col items-center justify-center gap-3 rounded-xl border p-3"
            >
              <div className="max-w-full rounded-lg bg-white p-2">
                <QRCodeSVG
                  value={topup.qrCode}
                  size={200}
                  marginSize={1}
                  role="img"
                  aria-label={t('wallet.topup.scanHint')}
                />
              </div>
              <p className="text-fg flex items-center gap-1.5 text-sm">
                <ScanLine size={14} aria-hidden="true" />
                {t('wallet.topup.scanHint')}
              </p>
            </div>)}

            <dl
              data-payment-card="transfer"
              className="border-border-subtle divide-border-subtle flex h-full min-w-0 flex-col divide-y rounded-xl border text-sm [&>div]:flex-1"
            >
              {topup.accountName && (
                <Row label={t('wallet.topup.accountName')}>
                  {topup.accountName}
                </Row>
              )}
              <Row
                label={t('wallet.topup.amountLabel')}
                copy={String(topup.amount)}
              >
                {format.money(topup.amount)}
              </Row>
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
          </div>

        </div>
      )}
    </Modal>
  )
}
