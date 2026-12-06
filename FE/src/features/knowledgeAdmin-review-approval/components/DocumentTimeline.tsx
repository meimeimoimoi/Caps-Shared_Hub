import { Check, Circle, CircleDot, CircleX } from 'lucide-react'
import { cn, formatDayMonth } from '@/lib/utils'
import { RAIL_DOCUMENT } from '@/lib/constants'

const time = (iso: string) =>
  `${formatDayMonth(iso)} ${new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`

/** Missing historical timestamps do not move a known processing state backwards. */
export function DocumentTimeline({
  timeline,
  currentStep,
  failedStep,
}: {
  timeline: (string | null)[]
  currentStep?: number
  failedStep?: number
}) {
  const lastCompleted = timeline.reduce(
    (last, at, index) => (at ? index : last),
    -1
  )
  const current =
    currentStep ??
    timeline.findIndex((at, index) => !at && index > lastCompleted)
  return (
    <ol
      aria-label="Tiến trình xử lý"
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
    >
      {RAIL_DOCUMENT.map((label, index) => {
        const at = timeline[index]
        const failed = index === failedStep
        const active = index === current && !failed
        const Icon = failed ? CircleX : at ? Check : active ? CircleDot : Circle
        return (
          <li
            key={label}
            aria-current={active || failed ? 'step' : undefined}
            className="flex min-w-0 items-start gap-2.5"
          >
            <span
              className={cn(
                'rounded-control inline-flex size-7 shrink-0 items-center justify-center',
                failed
                  ? 'bg-danger-soft text-danger'
                  : at
                    ? 'bg-success-soft text-success'
                    : active
                      ? 'bg-info-soft text-info'
                      : 'bg-sunken text-fg-muted'
              )}
            >
              <Icon size={15} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p
                className={cn(
                  'text-sm font-medium',
                  failed ? 'text-danger' : 'text-fg-strong'
                )}
              >
                {label}
              </p>
              <p className="text-fg-muted num mt-1 text-xs">
                {failed
                  ? 'Cần thử lại'
                  : at
                    ? time(at)
                    : active
                      ? 'Đang xử lý'
                      : index < lastCompleted
                        ? 'Chưa ghi nhận thời điểm'
                        : 'Chưa thực hiện'}
              </p>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
