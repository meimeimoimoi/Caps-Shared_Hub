import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import type { FixRequestDto } from '../types'
import { useCaseFormat } from '../ui'

/** The errors the client listed, each with the expert's answer once given; the list is locked when sent. */
export function FixRequestList({ fix }: { fix: FixRequestDto }) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  return (
    <section aria-label={t('fix.listTitle')} className="space-y-3 text-sm">
      <p className="text-fg-muted num">
        {t('fix.requestedAt', { at: f.at(fix.requestedAt) })}
        {fix.answeredAt &&
          ` · ${t('fix.answeredAt', { at: f.at(fix.answeredAt) })}`}
      </p>
      <ol className="divide-border-subtle border-border-subtle divide-y rounded-lg border">
        {fix.items.map((item, i) => (
          <li key={i} className="space-y-2 p-4">
            <p className="text-fg-strong flex flex-wrap items-center gap-2 font-semibold">
              {t('fix.error', { n: i + 1 })}
              {item.fixed != null && (
                <span
                  className={cn(
                    'rounded-md px-2 py-1 text-xs',
                    item.fixed
                      ? 'bg-success-soft text-success'
                      : 'bg-sunken text-fg'
                  )}
                >
                  {t(item.fixed ? 'fix.fixed' : 'fix.kept')}
                </span>
              )}
            </p>
            <p className="text-fg-strong break-words whitespace-pre-wrap">
              {item.error}
            </p>
            {item.reply && (
              <p className="text-fg bg-sunken/60 rounded-lg p-3 break-words whitespace-pre-wrap">
                <span className="font-semibold">{t('fix.expertReply')}</span>{' '}
                {item.reply}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
