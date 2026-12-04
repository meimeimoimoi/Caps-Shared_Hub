import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileDown } from 'lucide-react'
import type { SettlementAmounts } from '../types'
import { useCaseFormat } from '../ui'
import { useSettlementReason } from '../hooks/useSettlementReason'

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * Exports a settled case's statement as a printable page (saved as PDF by the browser): what was paid, what
 * came back and why, and the date the case was settled. Each side sees only its own money; the platform's share
 * stays internal. Only rendered once the backend returns a settlement, i.e. the case is closed.
 */
export function SettlementStatement({
  role,
  code,
  serviceName,
  fee,
  paidAt,
  settlement,
  refundStatus,
}: {
  role: 'CLIENT' | 'EXPERT'
  code: string
  serviceName: string
  fee: number
  paidAt?: string | null
  settlement: SettlementAmounts
  /** The client's refund transfer as a line of text; null when there is none to send */
  refundStatus?: string | null
}) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const reason = useSettlementReason()
  const [blocked, setBlocked] = useState(false)

  const exportStatement = () => {
    const refund = settlement.clientRefund ?? 0
    const rows: [string, string][] = [
      [t('statement.number'), `QT-${code}`],
      [t('statement.case'), code],
      [t('statement.service'), serviceName],
      ...(paidAt
        ? [[t('statement.paidAt'), f.at(paidAt)] as [string, string]]
        : []),
      ...(settlement.settledAt
        ? [
            [t('statement.settledAt'), f.at(settlement.settledAt)] as [
              string,
              string,
            ],
          ]
        : []),
      [t('statement.reason'), reason(settlement.refundReason)],
    ]
    const money: [string, string, boolean?][] =
      role === 'CLIENT'
        ? [
            [t('statement.fee'), f.money(fee)],
            [t('statement.refund'), f.money(refund)],
            ...(refund > 0 && refundStatus
              ? [[t('statement.refundStatus'), refundStatus] as [string, string]]
              : []),
            [t('statement.net'), f.money(fee - refund), true],
          ]
        : [
            [t('statement.fee'), f.money(fee)],
            [
              t('statement.expertAmount'),
              f.money(settlement.expertAmount ?? 0),
              true,
            ],
          ]
    const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escape(`QT-${code}`)}</title>
<style>body{font-family:Arial,sans-serif;color:#111;margin:40px;font-size:14px}h1{font-size:20px;margin:0}
.sub{color:#555;margin:4px 0 24px}table{width:100%;border-collapse:collapse;margin-bottom:20px}
td{padding:8px 4px;border-bottom:1px solid #ddd}td:last-child{text-align:right}.total td{font-weight:700;border-top:2px solid #111}
.note{color:#555;font-size:12px;margin-top:24px}</style></head><body>
<h1>${escape(t('statement.title'))}</h1><p class="sub">Shared Hub · ${escape(t('statement.issuedAt'))} ${escape(f.at(new Date().toISOString()))}</p>
<table>${rows.map(([k, v]) => `<tr><td>${escape(k)}</td><td>${escape(v)}</td></tr>`).join('')}</table>
<table>${money.map(([k, v, total]) => `<tr${total ? ' class="total"' : ''}><td>${escape(k)}</td><td>${escape(v)}</td></tr>`).join('')}</table>
<p class="note">${escape(t('statement.note'))}</p></body></html>`
    const page = window.open('', '_blank')
    if (!page) {
      setBlocked(true)
      return
    }
    setBlocked(false)
    page.opener = null
    page.document.write(html)
    page.document.close()
    page.focus()
    page.print()
  }

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={exportStatement}
        className="btn btn-secondary w-full"
      >
        <FileDown size={16} aria-hidden="true" />
        {t('statement.export')}
      </button>
      {blocked && (
        <p role="alert" className="text-danger mt-2 text-sm">
          {t('statement.popupBlocked')}
        </p>
      )}
    </div>
  )
}
