import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  BookOpen,
  ClipboardCheck,
  Fingerprint,
  KeyRound,
  ShieldOff,
  LoaderCircle,
  LogIn,
  Shield,
  ShieldCheck,
  Users,
  TriangleAlert,
} from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { StatusBadge } from '@/components/ui/display/status-badge'

const staffRoles = [
  { label: 'admin', icon: Shield },
  { label: 'knowledge', icon: BookOpen },
  { label: 'reviewer', icon: ClipboardCheck },
] as const

interface Props {
  enabled: boolean
  initial: boolean
  saving: boolean
  error?: string
  onConfirm: (enabled: boolean, reason: string) => void
}

export function StaffPasskeyPolicy({
  enabled,
  initial,
  saving,
  error,
  onConfirm,
}: Props) {
  const { t } = useTranslation('admin', { keyPrefix: 'passkeyPolicy' })
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const [applyOff, setApplyOff] = useState(false)
  const target = !enabled && !applyOff
  const ActionIcon = target ? ShieldCheck : ShieldOff
  const action = target ? t('enable') : t('disable')
  return (
    <section className="bg-surface border-border rounded-2xl border">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="bg-accent-soft text-accent-text grid size-11 shrink-0 place-items-center rounded-xl">
            <Fingerprint aria-hidden />
          </span>
          <h2 className="text-lg font-semibold">{t('name')}</h2>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={t('name')}
          disabled={saving}
          onClick={() => {
            setApplyOff(false)
            setReason('')
            setConfirming(true)
          }}
          className="focus-visible:ring-accent ml-auto flex min-h-11 items-center gap-3 rounded-lg focus-visible:ring-2 disabled:opacity-60"
        >
          <StatusBadge
            status={{
              label: initial ? t('initial') : enabled ? t('on') : t('off'),
              tone: initial ? 'warning' : enabled ? 'success' : 'neutral',
            }}
          />
          <span
            className={`relative h-6 w-11 rounded-full transition-colors ${enabled ? 'bg-accent' : 'bg-neutral-500'}`}
          >
            <span
              className={`absolute top-1 left-1 size-4 rounded-full bg-white transition-transform motion-reduce:transition-none ${enabled ? 'translate-x-5' : ''}`}
            />
          </span>
        </button>
      </div>
      <div className="border-border grid border-t lg:grid-cols-[minmax(16rem,1fr)_2fr]">
        <div className="border-border border-b px-5 py-5 sm:px-6 lg:border-r lg:border-b-0">
          <h3 className="flex items-center gap-2 font-semibold">
            <Users size={18} className="text-accent" aria-hidden />
            {t('scope')}
          </h3>
          <ul className="mt-4 grid gap-3 text-sm">
            {staffRoles.map(({ label, icon: Icon }) => (
              <li key={label} className="flex items-center gap-3">
                <span className="bg-sunken text-fg-muted grid size-8 shrink-0 place-items-center rounded-lg">
                  <Icon size={17} strokeWidth={1.8} aria-hidden />
                </span>
                {t(label)}
              </li>
            ))}
          </ul>
        </div>
        <div className="divide-border divide-y px-5 sm:px-6">
          {initial ? (
            <p className="text-warning py-5">{t('limited')}</p>
          ) : (
            <>
              <div className="py-5">
                <h3 className="flex items-center gap-2 font-semibold">
                  <LogIn size={18} className="text-accent" aria-hidden />
                  {t('access')}
                </h3>
                <p className="mt-2 text-sm leading-relaxed">
                  {enabled ? t('protected') : t('unprotected')}
                </p>
              </div>
              <div className="py-5">
                <h3 className="flex items-center gap-2 font-semibold">
                  {enabled ? (
                    <ShieldCheck
                      size={18}
                      className="text-accent"
                      aria-hidden
                    />
                  ) : (
                    <TriangleAlert
                      size={18}
                      className="text-warning"
                      aria-hidden
                    />
                  )}
                  {t('sensitive')}
                </h3>
                <p className="mt-2 text-sm leading-relaxed">
                  {enabled ? t('step') : t('skip')}
                </p>
              </div>
            </>
          )}
        </div>
      </div>
      {initial && (
        <button
          type="button"
          className="btn btn-secondary mx-5 mb-5"
          disabled={saving}
          onClick={() => {
            setApplyOff(true)
            setReason('')
            setConfirming(true)
          }}
        >
          {t('applyOff')}
        </button>
      )}
      {confirming && (
        <Modal
          title={
            <span className="flex items-center gap-3 font-sans text-xl leading-tight font-semibold">
              <span className="bg-accent-soft text-accent-text grid size-11 shrink-0 place-items-center rounded-xl">
                <ActionIcon size={23} aria-hidden />
              </span>
              {target ? t('enableTitle') : t('disableTitle')}
            </span>
          }
          preventClose={saving}
          onClose={() => setConfirming(false)}
          onSubmit={() => {
            if (reason.trim() && !saving) onConfirm(target, reason.trim())
          }}
          footer={
            <div className="flex w-full items-center justify-end gap-3">
              <button
                type="button"
                className="btn btn-secondary min-w-24 max-sm:flex-1"
                disabled={saving}
                onClick={() => setConfirming(false)}
              >
                {t('cancel')}
              </button>
              <button
                type="submit"
                className="btn btn-primary disabled:bg-accent! disabled:text-on-accent! disabled:opacity-50! max-sm:flex-auto"
                disabled={saving || !reason.trim()}
                aria-busy={saving}
              >
                {saving ? (
                  <LoaderCircle
                    className="animate-spin"
                    size={17}
                    aria-hidden
                  />
                ) : (
                  <ActionIcon size={17} aria-hidden />
                )}
                {saving ? t('saving') : action}
              </button>
            </div>
          }
        >
          <ul className="border-border mt-5 grid gap-3 border-b pb-5 text-sm leading-relaxed">
            <li className="flex items-start gap-3">
              {target ? (
                <Fingerprint
                  size={18}
                  className="text-accent mt-0.5 shrink-0"
                  aria-hidden
                />
              ) : (
                <TriangleAlert
                  size={18}
                  className="text-accent mt-0.5 shrink-0"
                  aria-hidden
                />
              )}
              <span>{target ? t('notice') : t('warning')}</span>
            </li>
            <li className="flex items-start gap-3">
              <KeyRound
                size={18}
                className="text-fg-muted mt-0.5 shrink-0"
                aria-hidden
              />
              <span>{target ? t('useExisting') : t('keepKeys')}</span>
            </li>
          </ul>
          <label className="mt-5 block text-sm font-semibold">
            <span className="flex justify-between">
              <span>
                {t('reason')} <RequiredMark />
              </span>
              <span
                aria-hidden
                className="text-fg-muted text-xs font-normal tabular-nums"
              >
                {reason.length}/500
              </span>
            </span>
            <textarea
              placeholder={t('placeholder')}
              required
              maxLength={500}
              rows={3}
              value={reason}
              disabled={saving}
              onChange={(e) => setReason(e.target.value)}
              className="border-border focus:border-accent mt-2 block min-h-24 w-full resize-y rounded-xl border p-3 leading-relaxed font-normal transition-colors focus:outline-none! focus:shadow-none!"
            />
          </label>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {error}
            </p>
          )}
        </Modal>
      )}
    </section>
  )
}
