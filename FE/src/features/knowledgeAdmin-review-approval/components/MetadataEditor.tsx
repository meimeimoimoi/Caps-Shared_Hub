import { useState } from 'react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { LIFECYCLE_STATUSES, STORE_STATUS } from '../constants'
import type { MetadataInput } from '../types'

const inputCls =
  'border-border-subtle rounded-control bg-paper h-11 w-full border px-3 text-sm font-normal focus:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/20'

export interface MetadataEditorProps {
  documentNumber: string
  currentStatus?: string | null
  currentEffectiveFrom?: string | null
  currentEffectiveTo?: string | null
  onSave: (input: MetadataInput) => Promise<unknown>
  onSaved: (message: string) => void
}

/** Effective period and lifecycle status; ingestion syncs the payload of the indexed vectors */
export function MetadataEditor({
  documentNumber,
  currentStatus,
  currentEffectiveFrom,
  currentEffectiveTo,
  onSave,
  onSaved,
}: MetadataEditorProps) {
  const initialStatus = currentStatus ?? 'INDEXED'
  const initialFrom = currentEffectiveFrom ?? ''
  const initialTo = currentEffectiveTo ?? ''

  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  const [clearTo, setClearTo] = useState(false)
  const [status, setStatus] = useState(initialStatus)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const statusChanged = status !== initialStatus
  const input: MetadataInput = {
    ...(from && from !== initialFrom ? { effectiveFrom: from } : {}),
    ...(to && !clearTo && to !== initialTo ? { effectiveTo: to } : {}),
    ...(clearTo ? { clearEffectiveTo: true } : {}),
    ...(statusChanged
      ? { status: status as MetadataInput['status'], reason: reason.trim() }
      : {}),
  }
  const changed = Object.keys(input).length > 0

  return (
    <form
      className="space-y-3 pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (from && to && !clearTo && to < from)
          return setError('Ngày hết hiệu lực phải sau ngày bắt đầu.')
        setBusy(true)
        setError(null)
        onSave(input)
          .then(() => onSaved(`Đã cập nhật ${documentNumber}`))
          .catch((err: Error) => setError(err.message))
          .finally(() => setBusy(false))
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Hiệu lực từ
        <input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className={`${inputCls} num`}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Hết hiệu lực
        <input
          type="date"
          value={to}
          disabled={clearTo}
          onChange={(e) => setTo(e.target.value)}
          className={`${inputCls} num`}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={clearTo}
          onChange={(e) => setClearTo(e.target.checked)}
        />
        Bỏ ngày hết hiệu lực
      </label>
      <CustomSelect
        label="Trạng thái"
        value={status}
        onChange={setStatus}
        options={LIFECYCLE_STATUSES.map((value) => ({
          value,
          label: STORE_STATUS[value],
        }))}
        triggerClassName={inputCls}
      />
      {statusChanged && (
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Lý do đổi trạng thái (bắt buộc)
          <textarea
            required
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="border-border-control rounded-control shadow-control bg-paper resize-y border px-3 py-2 text-sm font-normal"
          />
        </label>
      )}
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || !changed || (statusChanged && !reason.trim())}
        className="btn btn-press btn-primary w-full"
      >
        {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
      </button>
    </form>
  )
}
