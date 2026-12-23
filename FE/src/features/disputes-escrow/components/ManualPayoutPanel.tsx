import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { useTranslation } from 'react-i18next'
import { formatVnd } from '@/lib/format-money'
import { Button } from '@/components/ui/actions/button'
import { getPayoutTransferInfo, type Payout } from '../api/payoutsApi'
import { vietQrPayload } from '../utils/vietqr'

export type ManualMode = 'info' | 'confirm' | 'fail'

const inputCls =
  'border-border-control rounded-control bg-paper h-11 border px-3 text-sm font-normal focus-visible:border-accent focus-visible:outline-none'

// datetime-local wants local time without a zone
const localNow = () => {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

interface Props {
  payout: Payout
  mode: ManualMode
  onConfirm: (bankRef: string, amount: number, at: string) => void
  onFail: (reason: string) => void
  onClose: () => void
  // The account staff were shown, so the confirm records that one (2026-12-23)
  onShown?: (a: ShownAccount) => void
  shown?: ShownAccount
}

export interface ShownAccount {
  bankAccountId: string
  bankName: string
  last4: string
}

/* Paying an expert by hand while no PayOS payout channel is configured */
export function ManualPayoutPanel({
  payout,
  mode,
  onConfirm,
  onFail,
  onClose,
  onShown,
  shown,
}: Props) {
  const { t } = useTranslation(['admin', 'common'])
  const [bankRef, setBankRef] = useState('')
  const [amount, setAmount] = useState('')
  const [at, setAt] = useState(localNow)
  const [reason, setReason] = useState('')
  const info = useQuery({
    queryKey: ['private', 'admin', 'payout-manual', payout.id],
    queryFn: () =>
      getPayoutTransferInfo(payout.id, payout.payoutType === 'USER_REFUND'),
    enabled: mode === 'info',
    // The full account number is not kept in the cache once the panel closes
    gcTime: 0,
  })
  const d0 = info.data
  useEffect(() => {
    if (d0)
      onShown?.({
        bankAccountId: d0.bankAccountId,
        bankName: d0.bankName,
        last4: d0.accountNumber.slice(-4),
      })
  }, [d0, onShown])

  const copyRow = (label: string, value: string) => (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="flex items-center gap-1">
        <span className="num text-fg-strong break-all">{value}</span>
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('payouts.manual.copy', { field: label })}
          onClick={() => void navigator.clipboard.writeText(value)}
        >
          {t('payouts.manual.copyShort')}
        </Button>
      </dd>
    </div>
  )

  const close = (
    <Button size="sm" variant="outline" onClick={onClose}>
      {t('payouts.cancel')}
    </Button>
  )

  if (mode === 'info') {
    const d = info.data
    return (
      <div className="flex w-full max-w-sm flex-col gap-2 text-left text-sm">
        {info.isLoading && (
          <p className="text-fg-muted">{t('common:loading')}</p>
        )}
        {info.error && <p className="text-danger">{info.error.message}</p>}
        {d && (
          <div className="rounded-control border-border bg-paper self-center border p-2">
            <QRCodeSVG
              value={vietQrPayload(
                d.bankBin,
                d.accountNumber,
                d.amount,
                d.description
              )}
              size={180}
              marginSize={1}
              role="img"
              aria-label={t('payouts.manual.qr')}
            />
          </div>
        )}
        {d && (
          <dl className="flex flex-col gap-1">
            {copyRow(t('payouts.manual.bank'), d.bankName)}
            {copyRow(t('payouts.manual.accountNumber'), d.accountNumber)}
            {copyRow(t('payouts.manual.holder'), d.accountHolderName)}
            {copyRow(t('payouts.manual.amount'), String(d.amount))}
            {copyRow(t('payouts.manual.description'), d.description)}
          </dl>
        )}
        <div className="flex justify-end">{close}</div>
      </div>
    )
  }

  if (mode === 'fail')
    return (
      <div className="flex w-full max-w-sm flex-col gap-2 text-left">
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={1000}
          rows={3}
          placeholder={t('payouts.manual.reasonPlaceholder')}
          aria-label={t('payouts.manual.reason')}
          className={`${inputCls} h-auto py-2`}
        />
        <div className="flex justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={reason.trim().length < 5}
            onClick={() => onFail(reason.trim())}
          >
            {t('payouts.manual.fail')}
          </Button>
          {close}
        </div>
      </div>
    )

  // Typing the amount again catches a slip between the banking app and this page
  const amountOk = Number(amount) === payout.amount
  return (
    <div className="flex w-full max-w-sm flex-col gap-2 text-left text-sm">
      {shown && (
        <p className="text-fg-muted">
          {t('payouts.manual.recordedTo', {
            bank: shown.bankName,
            last4: shown.last4,
          })}
        </p>
      )}
      <label className="flex flex-col gap-1 font-semibold">
        {t('payouts.manual.bankRef')}
        <input
          value={bankRef}
          onChange={(e) => setBankRef(e.target.value)}
          maxLength={100}
          className={inputCls}
        />
      </label>
      <label className="flex flex-col gap-1 font-semibold">
        {t('payouts.manual.amountAgain', { amount: formatVnd(payout.amount) })}
        <input
          type="number"
          min={1}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          aria-invalid={amount !== '' && !amountOk}
          className={inputCls}
        />
      </label>
      {amount !== '' && !amountOk && (
        <p className="text-danger">{t('payouts.errors.amountMismatch')}</p>
      )}
      <label className="flex flex-col gap-1 font-semibold">
        {t('payouts.manual.transferredAt')}
        <input
          type="datetime-local"
          value={at}
          max={localNow()}
          onChange={(e) => setAt(e.target.value)}
          className={inputCls}
        />
      </label>
      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          disabled={bankRef.trim().length < 4 || !amountOk || !at}
          onClick={() =>
            onConfirm(
              bankRef.trim(),
              Number(amount),
              new Date(at).toISOString()
            )
          }
        >
          {t('payouts.manual.confirm')}
        </Button>
        {close}
      </div>
    </div>
  )
}
