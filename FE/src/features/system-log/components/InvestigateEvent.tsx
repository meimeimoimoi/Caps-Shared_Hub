import {
  Fingerprint,
  ShieldCheck,
  UserRound,
  Clock3,
  LoaderCircle,
} from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Toast } from '@/components/ui/feedback/toast'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/components/ui/feedback/modal'
import { api, ApiError } from '@/lib/api-client'

type Entry = {
  id: string
  userId: string | null
  occurredAt: string
  eventType: string
}
type Investigation = {
  entryId: string
  ipAddress: string | null
  sourcePort: number | null
  holds: { id: string; reason: string; placedAt: string }[]
}
const base = '/api/v1/admin/users/authentication-logs'

export function InvestigateEvent({
  badge,
  account,
  entry,
  onClose,
}: {
  badge: React.ReactNode
  account: React.ReactNode
  entry: Entry
  onClose: () => void
}) {
  const { t, i18n } = useTranslation('admin', { keyPrefix: 'authLog' })
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const valid = reason.trim().length >= 10
  const date = (value: string) => new Date(value).toLocaleString(i18n.language)
  const query = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async () =>
      (
        await api.post<{ data: Investigation }>(base + '/investigations', {
          entryId: entry.id,
          reason: reason.trim(),
        })
      ).data,
  })
  const change = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (holdId?: string) => {
      if (holdId) await api.post(base + '/holds/' + holdId + '/release', {})
      else
        await api.post(base + '/holds', {
          userId: entry.userId,
          reason: reason.trim(),
        })
    },
    onSuccess: () => {
      query.reset()
      setReason('')
    },
  })
  const busy = query.isPending || change.isPending
  const data = query.data?.entryId === entry.id ? query.data : undefined
  return (
    <Modal
      title={t('details')}
      titleAddon={<HelpTip label={t('details')}>{t('help')}</HelpTip>}
      onClose={onClose}
      preventClose={busy}
      bodyClassName="!pt-5"
      onSubmit={
        !data
          ? () => {
              if (valid && !busy) {
                change.reset()
                query.mutate()
              }
            }
          : undefined
      }
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={confirm !== null ? () => setConfirm(null) : onClose}
          >
            {t(confirm !== null ? 'cancel' : 'close')}
          </button>
          {!data && (
            <button
              type="submit"
              className="btn btn-primary btn-press"
              disabled={!valid || busy}
            >
              {busy ? (
                <LoaderCircle size={18} className="animate-spin" />
              ) : (
                <Fingerprint size={18} />
              )}
              {t(busy ? 'pending' : 'verify')}
            </button>
          )}
          {confirm !== null && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => {
                change.mutate(confirm || undefined)
                setConfirm(null)
              }}
            >
              {t(confirm ? 'release' : 'hold')}
            </button>
          )}
        </>
      }
    >
      <div className="mt-5 grid min-w-0 gap-5 text-sm wrap-anywhere">
        <div className="bg-sunken rounded-xl p-4">
          <div className="flex items-center gap-3">
            <span className="bg-accent-soft text-accent-text shrink-0 rounded-full p-2.5">
              <UserRound size={20} />
            </span>
            <div className="min-w-0 [&_strong]:text-base">{account}</div>
          </div>
          <div className="border-border-subtle mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            {badge}
            <span className="text-fg-muted inline-flex items-center gap-1.5 tabular-nums">
              <Clock3 size={15} />
              {date(entry.occurredAt)}
            </span>
          </div>
        </div>
        {confirm !== null ? (
          <p className="bg-accent-soft rounded-lg p-4 font-medium">
            {t(confirm ? 'confirmRelease' : 'confirmHold')}
          </p>
        ) : (
          <>
            <label className="grid gap-2">
              <span className="flex items-center justify-between gap-2 font-semibold">
                {t('why')}
                <span className="text-fg-muted text-xs font-normal tabular-nums">
                  {reason.length}/500
                </span>
              </span>
              <textarea
                required
                minLength={10}
                maxLength={500}
                rows={3}
                disabled={busy}
                className="border-border-control bg-paper focus:border-accent focus:ring-accent/15 w-full resize-y rounded-lg border p-3 text-base transition-shadow outline-none focus:ring-2"
                placeholder={t('example')}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value)
                  query.reset()
                  change.reset()
                }}
              />
              <span className="text-fg-muted">{t('hint')}</span>
            </label>
            {!data && (
              <div className="bg-accent-soft flex items-start gap-2 rounded-lg p-3">
                <ShieldCheck
                  className="text-accent-text mt-0.5 shrink-0"
                  size={18}
                />
                <span className="min-w-0 text-balance wrap-normal whitespace-pre-line">
                  {t('notice')}
                </span>
              </div>
            )}
            {data && (
              <>
                <dl className="bg-sunken grid grid-cols-[auto_1fr] gap-3 rounded-lg p-3">
                  <dt>{t('address')}</dt>
                  <dd className="font-mono break-all">
                    {data.ipAddress ?? '—'}
                  </dd>
                  <dt>{t('port')}</dt>
                  <dd>{data.sourcePort ?? '—'}</dd>
                </dl>
                {entry.userId && (
                  <section className="grid gap-3">
                    <h3 className="font-semibold">{t('holds')}</h3>
                    {!data.holds.length && <p>{t('noHolds')}</p>}
                    {data.holds.map((hold) => (
                      <div
                        key={hold.id}
                        className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-b pb-2"
                      >
                        <div className="min-w-0 break-all">
                          {date(hold.placedAt)} · {hold.reason}
                        </div>
                        <button
                          disabled={busy}
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => setConfirm(hold.id)}
                        >
                          {t('release')}
                        </button>
                      </div>
                    ))}
                    <button
                      disabled={busy || !valid}
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setConfirm('')}
                    >
                      {t('hold')}
                    </button>
                  </section>
                )}
              </>
            )}
          </>
        )}
        {(query.isError || change.isError) && (
          <Toast
            message={{
              tone: 'error',
              text:
                query.error instanceof ApiError &&
                query.error.code === 'FORBIDDEN'
                  ? t('noAccess')
                  : t('denied'),
            }}
            onDone={query.isError ? query.reset : change.reset}
          />
        )}
        {change.isSuccess && (
          <Toast message={t('updated')} onDone={change.reset} />
        )}
      </div>
    </Modal>
  )
}
