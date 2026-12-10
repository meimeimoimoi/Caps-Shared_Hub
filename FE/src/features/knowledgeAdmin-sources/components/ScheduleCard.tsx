import { CustomSelect } from '@/components/ui/forms/custom-select'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useState } from 'react'
import { formatDateTime } from '@/lib/utils'
import { FREQUENCY, type Frequency } from '../constants'
import type { CollectionSchedule } from '../types'

interface ScheduleCardProps {
  schedule: CollectionSchedule
  onSave: (frequency: Frequency) => Promise<unknown>
}

/** Save the selected frequency without changing the existing schedule contract. */
export function ScheduleCard({ schedule, onSave }: ScheduleCardProps) {
  const [frequency, setFrequency] = useState(schedule.frequency)
  const [saving, setSaving] = useState(false)

  return (
    <section className="paper p-5 shadow-none md:p-6">
      <div className="flex items-center gap-2">
        <h2 className="text-fg-strong text-base font-semibold">
          Lịch thu thập định kỳ
        </h2>
        <HelpTip label="Về lịch thu thập">
          {FREQUENCY[frequency].hint} Chọn tần suất rồi lưu để cập nhật lịch.
        </HelpTip>
      </div>
      <div className="border-border-subtle mt-4 grid items-start gap-5 border-t pt-4 sm:grid-cols-3">
        <CustomSelect
          label="Tần suất"
          value={frequency}
          onChange={setFrequency}
          options={Object.entries(FREQUENCY).map(([value, item]) => ({
            value: value as Frequency,
            label: item.label,
          }))}
          className="text-sm font-semibold"
          triggerClassName="bg-sunken mt-1.5 rounded-lg border-0! text-sm font-normal shadow-none!"
        />
        <div className="text-sm">
          <p className="text-fg-muted text-xs">Lần chạy gần nhất</p>
          <p className="text-fg-strong mt-1">
            {schedule.lastRunAt ? (
              <>
                <span className="num">
                  {formatDateTime(schedule.lastRunAt)}
                </span>
                {' · '}
                {schedule.lastRunOk ? 'thành công' : 'có lỗi'}
              </>
            ) : (
              'Chưa chạy'
            )}
          </p>
        </div>
        <div className="text-sm">
          <p className="text-fg-muted text-xs">Lần chạy tiếp theo</p>
          <p className="text-fg-strong num mt-1">
            {formatDateTime(schedule.nextRunAt)}
          </p>
        </div>
      </div>
      <button
        type="button"
        disabled={saving || frequency === schedule.frequency}
        onClick={() => {
          setSaving(true)
          onSave(frequency).finally(() => setSaving(false))
        }}
        className="btn btn-press btn-secondary mt-4 h-10! rounded-lg text-sm shadow-none"
      >
        {saving ? 'Đang lưu…' : 'Lưu lịch'}
      </button>
    </section>
  )
}
