import {
  Fingerprint,
  Globe,
  Network,
  Shield,
  Pencil,
  ShieldOff,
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
  method,
  account,
  entry,
  onClose,
}: {
  badge: React.ReactNode
  method: string | null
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
            className="btn btn-ghost btn-press"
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
          {data && entry.userId && confirm === null && (
            <button
              type="button"
              disabled={busy || !valid}
              className="btn btn-primary btn-press"
              onClick={() => setConfirm('')}
            >
              <Shield size={17} />
              {t('hold')}
            </button>
          )}
          {confirm !== null && (
            <button
              type="button"
              className="btn btn-primary btn-press"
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
        <div className="border-border-subtle rounded-xl border p-4">
          <div className="flex items-center gap-3">
            <span className="bg-accent-soft text-accent-text shrink-0 rounded-full p-2.5">
              <UserRound size={20} />
            </span>
            <div className="min-w-0 [&_strong]:text-base">{account}</div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            {badge}
            <span className="text-fg-muted inline-flex items-center gap-1.5 tabular-nums">
              <Clock3 size={15} />
              {date(entry.occurredAt)}
            </span>
          </div>
          {method && (
            <div className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-fg-muted">{t('method')}</span>
              <span className="font-medium">{method}</span>
            </div>
          )}
        </div>
        {data && (
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold">{t('why')}</h3>
              {confirm === null && (
                <button
                  type="button"
                  disabled={busy}
                  className="btn btn-ghost btn-press text-accent-text px-2 text-sm"
                  onClick={() => {
                    query.reset()
                    change.reset()
                  }}
                >
                  <Pencil size={15} />
                  {t('editReason')}
                </button>
              )}
            </div>
            <p className="text-fg-muted whitespace-pre-wrap">{reason.trim()}</p>
          </div>
        )}
        {confirm !== null ? (
          <div className="bg-accent-soft flex gap-3 rounded-xl p-4 font-medium">
            <ShieldCheck className="text-accent-text shrink-0" size={20} />
            <div>
              {t(confirm ? 'confirmRelease' : 'confirmHold')}
              {confirm && (
                <p className="mt-2 font-normal">
                  {data?.holds.find((h) => h.id === confirm)?.reason}
                </p>
              )}
            </div>
          </div>
        ) : (
          <>
            {!data && (
              <label className="grid gap-2">
                <span className="flex items-center justify-between gap-2 font-semibold">
                  <span>
                    {t('why')} <span className="text-accent-text">*</span>
                  </span>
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
                  className="border-border-control bg-paper focus:border-accent focus:ring-accent/15 w-full resize-y rounded-xl border p-3 text-base transition-shadow outline-none focus:ring-2"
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
            )}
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
                <dl className="bg-sunken grid grid-cols-1 gap-4 rounded-xl p-4 sm:grid-cols-[3fr_2fr]">
                  <div className="min-w-0">
                    <dt className="text-fg-muted flex items-center gap-2">
                      <Globe size={16} />
                      {t('address')}
                    </dt>
                    <dd className="mt-1.5 font-mono font-medium break-all">
                      {data.ipAddress ?? t('missingValue')}
                    </dd>
                  </div>
                  <div className="border-border sm:border-l sm:pl-4">
                    <dt className="text-fg-muted flex items-center gap-2">
                      <Network size={16} />
                      {t('port')}
                    </dt>
                    <dd className="mt-1.5 font-medium tabular-nums">
                      {data.sourcePort ?? t('missingValue')}
                    </dd>
                  </div>
                </dl>
                {entry.userId && (
                  <section className="border-border-subtle grid gap-3 border-t pt-4">
                    <h3 className="flex items-center gap-2 font-semibold">
                      <Shield size={17} className="text-accent-text" />
                      {t('holds')}
                    </h3>
                    {!data.holds.length && (
                      <p className="text-fg-muted">{t('noHolds')}</p>
                    )}
                    {data.holds.map((hold) => (
                      <div
                        key={hold.id}
                        className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-b pb-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p>{hold.reason}</p>
                          <time className="text-fg-muted text-xs tabular-nums">
                            {date(hold.placedAt)}
                          </time>
                        </div>
                        <button
                          disabled={busy}
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => setConfirm(hold.id)}
                        >
                          <ShieldOff size={16} />
                          {t('release')}
                        </button>
                      </div>
                    ))}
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
