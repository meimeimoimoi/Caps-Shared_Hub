import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { Clock3 } from 'lucide-react'
import { logField } from './LogControls'

type Moment = { day: string; time: string }
function LogDate({
  name,
  current,
  other,
  update,
}: {
  name: 'from' | 'to'
  current: Moment
  other: Moment
  update: (next: Moment) => void
}) {
  const { t } = useTranslation('admin')
  const id = useId()
  const { day, time } = current
  const invalid =
    name === 'to' &&
    day &&
    day === other.day &&
    time.length === 5 &&
    other.time.length === 5 &&
    time <= other.time
  const now = new Date()
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10)
  return (
    <div className={logField}>
      <label htmlFor={id}>{t(`authLog.${name}`)}</label>
      <div className="border-ex-input-border bg-paper focus-within:border-accent focus-within:ring-accent/15 @container flex h-11 min-w-0 items-center rounded-lg border font-normal tabular-nums focus-within:ring-2">
        <div className="min-w-0 flex-1">
          <DatePicker
            id={id}
            name={name + 'Day'}
            floating
            initialDate={other.day || today}
            min={name === 'to' ? other.day || undefined : undefined}
            max={name === 'from' ? other.day || null : null}
            value={day}
            onChange={(next) => {
              update({ day: next, time: next ? time : '00:00' })
            }}
            triggerClassName="h-10 min-h-10 flex-row-reverse justify-end gap-1.5 px-2 cursor-pointer rounded-lg border-0 text-sm outline-none focus:shadow-none [&_svg]:text-accent-text [&_svg]:size-4 @max-[184px]:[&_svg]:hidden hover:text-accent-text"
          />
        </div>
        {day && (
          <div className="bg-accent-soft text-accent-text focus-within:inset-ring-accent mr-1.5 flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1.5 focus-within:inset-ring-1">
            <Clock3
              size={14}
              aria-hidden="true"
              className="@max-[210px]:hidden"
            />
            <input
              ref={(el) => {
                el?.setCustomValidity(
                  invalid ? t('logLookup.invalidRange') : ''
                )
              }}
              aria-invalid={!!invalid}
              aria-label={t(`authLog.${name}`) + ' (HH:mm)'}
              className="w-11 bg-transparent text-center text-sm font-medium outline-none focus:font-semibold"
              type="text"
              required
              maxLength={5}
              pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
              title="HH:mm"
              placeholder="HH:mm"
              value={time}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                const digits = e.target.value
                update({
                  day,
                  time: /^[0-9]{3,4}$/.test(digits)
                    ? digits.slice(0, 2) + ':' + digits.slice(2)
                    : digits,
                })
              }}
            />
          </div>
        )}
        <input type="hidden" name={name} value={day ? day + 'T' + time : ''} />
      </div>
    </div>
  )
}

export function LogDates({
  onRange,
  quickRanges = false,
}: {
  quickRanges?: boolean
  onRange?: (
    range: { from?: string; to?: string } | null,
    invalidOrder?: boolean
  ) => void
} = {}) {
  const { t } = useTranslation('admin')
  const [from, setFrom] = useState({ day: '', time: '00:00' })
  const [to, setTo] = useState({ day: '', time: '00:00' })
  function notify(start: Moment, end: Moment) {
    if (!onRange) return
    const valid = (m: Moment) =>
      !m.day || /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(m.time)
    if (!valid(start) || !valid(end)) return onRange(null)
    const iso = (m: Moment) =>
      m.day ? new Date(m.day + 'T' + m.time).toISOString() : undefined
    const a = iso(start),
      b = iso(end)
    if (a && b && a >= b) return onRange(null, true)
    onRange({ from: a, to: b })
  }
  function midnight(offset: number) {
    const date = new Date()
    date.setHours(12, 0, 0, 0)
    date.setDate(date.getDate() + offset)
    return {
      day: new Date(date.getTime() - date.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10),
      time: '00:00',
    }
  }
  return (
    <>
      {quickRanges && (
        <div className="grid gap-2 @2xl:col-span-2 @min-[64rem]:col-span-1">
          <span className="text-sm font-semibold">
            {t('sensitiveAudit.dates')}
          </span>
          <div
            role="group"
            aria-label={t('sensitiveAudit.dates')}
            className="bg-sunken flex min-h-11 items-stretch gap-1 rounded-lg p-1"
          >
            {(
              [
                [0, 'allTime'],
                [1, 'today'],
                [7, 'week'],
                [30, 'month'],
              ] as const
            ).map(([days, key]) => {
              const start = days
                ? midnight(1 - days)
                : { day: '', time: '00:00' }
              const end = days ? midnight(1) : { day: '', time: '00:00' }
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={
                    from.day === start.day &&
                    to.day === end.day &&
                    from.time === start.time &&
                    to.time === end.time
                  }
                  className="text-fg-muted hover:text-accent-text aria-pressed:bg-paper aria-pressed:text-accent-text flex-1 cursor-pointer rounded-md px-1 text-sm font-medium aria-pressed:shadow-sm motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
                  onClick={() => {
                    setFrom(start)
                    setTo(end)
                    notify(start, end)
                  }}
                >
                  {t(`sensitiveAudit.${key}` as const)}
                </button>
              )
            })}
          </div>
        </div>
      )}
      <LogDate
        name="from"
        current={from}
        other={to}
        update={(v) => {
          setFrom(v)
          notify(v, to)
        }}
      />
      <LogDate
        name="to"
        current={to}
        other={from}
        update={(v) => {
          setTo(v)
          notify(from, v)
        }}
      />
    </>
  )
}
