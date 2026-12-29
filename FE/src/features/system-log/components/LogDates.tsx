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
          <div className="bg-accent-soft text-accent-text focus-within:ring-accent mr-1.5 flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1.5 focus-within:ring-1">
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

export function LogDates() {
  const [from, setFrom] = useState({ day: '', time: '00:00' })
  const [to, setTo] = useState({ day: '', time: '00:00' })
  return (
    <>
      <LogDate name="from" current={from} other={to} update={setFrom} />
      <LogDate name="to" current={to} other={from} update={setTo} />
    </>
  )
}
