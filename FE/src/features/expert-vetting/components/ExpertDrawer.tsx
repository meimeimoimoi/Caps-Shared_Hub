import { Toast } from '@/components/ui/feedback/toast'
import { useTranslation } from 'react-i18next'
import { ChevronDown, Pause, Play, X } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useState, type ReactNode } from 'react'
import { APPLICATION_STATUS, SERVICE_STATUS } from '@/lib/constants'
import { Modal } from '@/components/ui/feedback/modal'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { cn } from '@/lib/utils'
import type { Expert } from '../types'
import { formatVnd } from '@/lib/format-money'
import { formatDate, formatDateTime } from '../utils/applications'
import { ServiceAccessDialog } from './ServiceAccessDialog'
import { ExpertViolationsSection } from './ExpertViolationsSection'
import type { ServiceAccessAction } from '../types'
import { ApiError } from '@/lib/api-client'
import { i18n } from '@/lib/i18n'

interface ExpertDrawerProps {
  expert: Expert
  onClose: () => void
  /** A suspension carries the admin's note (required by the API) */
  onSetServiceStatus: (
    status: Expert['serviceStatus'],
    note?: string
  ) => Promise<unknown> | void
  /** Takes one field (code) off the expert's profile; rejects when the server refuses */
  onRevokeField?: (field: string, reason: string) => Promise<unknown>
}

function Section({
  title,
  rows,
}: {
  title: string
  rows: { label: string; value: ReactNode }[]
}) {
  return (
    <section>
      <h3 className="text-fg-strong border-border-subtle border-b pb-3 text-base font-semibold">
        {title}
      </h3>
      <dl className="divide-border-subtle mt-1 divide-y text-sm">
        {rows.map(({ label, value }) => (
          <div
            key={label}
            className="grid gap-1 py-3 sm:grid-cols-[112px_minmax(0,1fr)] sm:gap-4"
          >
            <dt className="text-fg-muted">{label}</dt>
            <dd className="text-fg-strong min-w-0 [overflow-wrap:anywhere]">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <p className="text-fg-muted text-sm">{label}</p>
      <div className="text-fg-strong mt-2 text-xl font-semibold">
        {children}
      </div>
    </div>
  )
}

/* Keep summary metrics above profile and review details, with a full-width audit history. */
export function ExpertDrawer({
  expert: e,
  onClose,
  onSetServiceStatus,
  onRevokeField,
}: ExpertDrawerProps) {
  const { t } = useTranslation(['admin', 'common'])
  // Suspend and reinstate go through the same confirmation as the approval panel
  const [access, setAccess] = useState<ServiceAccessAction | null>(null)
  const [revoking, setRevoking] = useState<{ code: string; label: string } | null>(null)
  // The last field cannot be taken back (the server refuses it too)
  const canRevoke = Boolean(onRevokeField && e.fieldCodes) && e.fields.length > 1
  // Keep the service state separate from the expert name.
  const statusLabel = t(`serviceStatus.${e.serviceStatus}.label`)
  const statusNote =
    e.serviceStatus === 'ACTIVE' ? t('serviceStatus.ACTIVE.note') : null
  const history = usePagination(e.history, e.id, 5)
  const load = e.capacity > 0 ? Math.min(1, e.activeCases / e.capacity) : 0

  return (
    <Modal
      size="lg"
      title={e.name}
      titleAddon={
        <HelpTip label={t('experts.helpLabel')}>
          {t('experts.description')}
        </HelpTip>
      }
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-press btn-secondary"
          >
            {t('common:actions.close')}
          </button>
          {e.serviceStatus !== 'SUSPENDED' && (
            <button
              type="button"
              onClick={() => setAccess('SUSPEND')}
              className="btn btn-press bg-danger-soft text-danger hover:bg-danger-soft/80 border-transparent"
            >
              <Pause size={16} aria-hidden="true" />
              {t('experts.drawer.suspend')}
            </button>
          )}
          {e.serviceStatus === 'SUSPENDED' && (
            <button
              type="button"
              onClick={() => setAccess('REINSTATE')}
              className="btn btn-press btn-primary"
            >
              <Play size={16} aria-hidden="true" />
              {t('experts.drawer.resume')}
            </button>
          )}
        </>
      }
    >
      {revoking && onRevokeField && (
        <RevokeFieldDialog
          expertName={e.name}
          field={revoking.label}
          onConfirm={(reason) => onRevokeField(revoking.code, reason)}
          onClose={() => setRevoking(null)}
        />
      )}
      {access && (
        <ServiceAccessDialog
          action={access}
          expertName={e.name}
          serviceName={e.serviceName}
          onConfirm={(note) =>
            onSetServiceStatus(
              access === 'SUSPEND' ? 'SUSPENDED' : 'ACTIVE',
              note || undefined
            )
          }
          onClose={() => setAccess(null)}
        />
      )}

      <div className="border-border-subtle mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-b pb-5">
        <StatusBadge
          showIndicator={false}
          status={{
            label: statusLabel,
            tone:
              e.serviceStatus === 'ACTIVE'
                ? 'success'
                : SERVICE_STATUS[e.serviceStatus].tone,
          }}
        />
        {statusNote && <HelpTip label={statusLabel}>{statusNote}</HelpTip>}
      </div>

      <div className="bg-sunken/60 divide-border-subtle mt-4 grid grid-cols-1 divide-y rounded-xl sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Stat label={t('experts.drawer.fee')}>
          <span className="num">{e.fee === null ? '—' : formatVnd(e.fee)}</span>
        </Stat>
        <Stat label={t('experts.drawer.active')}>
          <span className="num">
            {t('experts.drawer.activeValue', {
              active: e.activeCases,
              capacity: e.capacity,
            })}
          </span>
          <span
            aria-hidden="true"
            className="bg-border mt-3 block h-1.5 overflow-hidden rounded-full"
          >
            <span
              className={cn(
                'block h-full rounded-full',
                load >= 1 ? 'bg-warning' : 'bg-accent'
              )}
              style={{ width: `${load * 100}%` }}
            />
          </span>
        </Stat>
        <Stat label={t('experts.drawer.experience')}>
          <span className="num">
            {t('detail.meta.years', { count: e.experienceYears })}
          </span>
        </Stat>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          <Section
            title={t('experts.drawer.info')}
            rows={[
              { label: t('experts.drawer.email'), value: e.email },
              {
                label: t('experts.drawer.fields'),
                value: (
                  <ul className="flex flex-wrap gap-1.5">
                    {e.fields.map((f, i) => (
                      <li
                        key={f}
                        className="bg-info-soft text-info inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium"
                      >
                        {f}
                        {canRevoke && e.fieldCodes?.[i] && (
                          <button
                            type="button"
                            aria-label={t('experts.revoke.open', { field: f })}
                            title={t('experts.revoke.open', { field: f })}
                            onClick={() => setRevoking({ code: e.fieldCodes![i], label: f })}
                            className="hover:text-danger focus-visible:outline-accent -mr-0.5 rounded p-0.5"
                          >
                            <X size={12} aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ),
              },
            ]}
          />
          <Section
            title={t('experts.drawer.service')}
            rows={[
              ...(e.serviceName
                ? [
                    {
                      label: t('experts.drawer.serviceName'),
                      value: e.serviceName,
                    },
                  ]
                : []),
              { label: t('experts.drawer.schedule'), value: e.schedule },
            ]}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <Section
            title={t('experts.drawer.review')}
            rows={[
              {
                label: t('experts.drawer.result'),
                value: (
                  <StatusBadge
                    showIndicator={false}
                    status={APPLICATION_STATUS.APPROVED}
                  />
                ),
              },
              { label: t('experts.drawer.reviewer'), value: e.reviewer },
              {
                label: t('experts.drawer.approvedAt'),
                value: <span className="num">{formatDate(e.approvedAt)}</span>,
              },
            ]}
          />
        </div>
      </div>

      {e.expertId && (
        <ExpertViolationsSection expertId={e.expertId} expertName={e.name} />
      )}

      {history.total > 0 && (
        <details className="border-border-subtle group/history mt-6 border-t pt-4">
          <summary className="text-fg-strong focus-visible:outline-fg-muted flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold outline-none focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
            {t('experts.drawer.history')}
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="text-fg-muted transition-transform group-open/history:rotate-180"
            />
          </summary>
          <ol className="divide-border-subtle mt-3 divide-y text-sm">
            {history.rows.map((h, i) => (
              <li
                key={`${h.at}-${i}`}
                className="grid gap-2 py-4 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-5"
              >
                <time
                  dateTime={h.at}
                  className="text-fg-muted num text-xs leading-6"
                >
                  {formatDateTime(h.at)}
                </time>
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="text-fg-strong font-semibold">{h.actor}</p>
                  <p className="text-fg mt-1 leading-relaxed">{h.text}</p>
                </div>
              </li>
            ))}
          </ol>
          {history.pageCount > 1 && (
            <Pagination
              page={history.page}
              pageSize={history.pageSize}
              total={history.total}
              onPageChange={history.setPage}
              onPageSizeChange={history.setPageSize}
            />
          )}
        </details>
      )}
    </Modal>
  )
}

/** Admin takes one field back: the reason goes to the expert; waiting requests are refunded, running ones offered a stop */
function RevokeFieldDialog({
  expertName,
  field,
  onConfirm,
  onClose,
}: {
  expertName: string
  field: string
  onConfirm: (reason: string) => Promise<unknown>
  onClose: () => void
}) {
  const { t } = useTranslation(['admin', 'common'])
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const missing = !reason.trim()

  const confirm = async () => {
    setTried(true)
    if (missing || pending) return
    setPending(true)
    setError(null)
    try {
      await onConfirm(reason.trim())
      onClose()
    } catch (err) {
      // Stay open so the typed reason is not lost
      const code = err instanceof ApiError ? err.code : undefined
      const key = `experts.revoke.errors.${code}`
      setError(
        code && i18n.exists(key, { ns: 'admin' })
          ? (i18n.t(key as never, { ns: 'admin' }) as string)
          : t('common:states.actionFailed')
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <Modal
      title={t('experts.revoke.title', { field })}
      description={t('experts.revoke.body', { name: expertName, field })}
      onClose={onClose}
      preventClose={pending}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="btn btn-press btn-secondary"
          >
            {t('common:actions.cancel')}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => void confirm()}
            className="btn btn-press btn-danger"
          >
            {t('experts.revoke.confirm')}
          </button>
        </>
      }
    >
      <label className="mt-4 flex flex-col gap-2 text-sm font-semibold">
        {t('experts.revoke.reason')}
        <textarea
          rows={3}
          maxLength={1000}
          autoFocus
          value={reason}
          aria-invalid={tried && missing}
          aria-describedby={tried && missing ? 'revoke-reason-error' : undefined}
          onChange={(ev) => setReason(ev.target.value)}
          className="border-border-control rounded-control shadow-control bg-paper aria-[invalid=true]:border-danger resize-y border px-3 py-2 text-base font-normal"
        />
        {tried && missing && (
          <span id="revoke-reason-error" className="text-danger font-normal">
            {t('experts.revoke.reasonMissing')}
          </span>
        )}
      </label>
      {error && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
    </Modal>
  )
}
