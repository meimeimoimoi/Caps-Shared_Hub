import { useEffect } from 'react'
import { ChevronRight, Fingerprint, KeyRound, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useStaffPrompt } from '@/lib/staff-prompt'
import { useStaffState } from '../hooks/useStaffState'

export function StaffVerificationDialog() {
  const prompt = useStaffPrompt((state) => state.prompt)
  const { data: state } = useStaffState(!!prompt && !prompt.action)
  const { t } = useTranslation('admin', { keyPrefix: 'staffVerification' })
  const disabled = state === 'DISABLED' || state === 'UNCONFIGURED'
  useEffect(() => {
    if (disabled && prompt) prompt.answer(false)
  }, [disabled, prompt])
  if (!prompt || disabled) return null
  const { action, answer } = prompt
  if (!action) {
    return (
      <Modal
        titleAddon={
          <HelpTip label={t('title')}>{t('verificationHelp')}</HelpTip>
        }
        title={
          <span className="flex items-center gap-3 font-sans text-xl font-semibold">
            <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-xl">
              <ShieldCheck size={22} aria-hidden />
            </span>
            {t('title')}
          </span>
        }
        onClose={() => answer(false)}
      >
        <p className="text-fg mt-4 text-base leading-relaxed">
          {t('signInPrompt')}
        </p>
        <div className="mt-5 grid gap-3">
          {state === 'CONTACT_ADMIN' && (
            <p role="status">{t('contactAdmin')}</p>
          )}
          {state !== 'ENROLL' &&
            state !== 'RECOVER' &&
            state !== 'CONTACT_ADMIN' && (
              <button
                type="button"
                className="motion-interactive border-accent/40 bg-accent-soft text-accent-text hover:border-accent focus-visible:outline-accent flex items-center gap-3 rounded-xl border p-4 text-left"
                onClick={() => answer(true)}
              >
                <Fingerprint size={23} className="shrink-0" aria-hidden />
                <span className="grid flex-1 gap-1">
                  <span className="font-semibold">{t('verifyNow')}</span>
                  <span className="text-fg text-sm">{t('verifyHint')}</span>
                </span>
                <ChevronRight size={18} aria-hidden />
              </button>
            )}
          {(state === 'ENROLL' || state === 'RECOVER') && (
            <button
              type="button"
              className="motion-interactive border-border hover:border-accent/50 action-hover focus-visible:outline-accent flex items-center gap-3 rounded-xl border p-4 text-left"
              onClick={() => {
                answer(false)
                useStaffPrompt.setState({ register: true })
              }}
            >
              <KeyRound
                size={23}
                className="text-accent-text shrink-0"
                aria-hidden
              />
              <span className="grid flex-1 gap-1">
                <span className="font-semibold">
                  {t(state === 'RECOVER' ? 'recovery' : 'firstTime')}
                </span>
                <span className="text-fg-muted text-sm">
                  {t(state === 'RECOVER' ? 'recoverHint' : 'registerHint')}
                </span>
              </span>
              <ChevronRight size={18} aria-hidden />
            </button>
          )}
        </div>
        <button
          type="button"
          className="btn btn-ghost mx-auto mt-4 flex!"
          onClick={() => answer(false)}
        >
          {t('later')}
        </button>
      </Modal>
    )
  }
  const path = action.split('?')[0]
  const addingDevice = path.endsWith('/staff-verification/add-device')
  const recovery = path.split('/staff-verification/recovery/')[1]
  const identity = path.includes('/admin/experts/identity-holds/')
  function details() {
    if (addingDevice) return t('devicePrompt')
    if (identity)
      return t(path.endsWith('/release') ? 'releasePrompt' : 'holdPrompt')
    if (recovery)
      return t(recovery.endsWith('/reject') ? 'rejectPrompt' : 'recoveryHelp')
    if (path.endsWith('/staff-verification/policy')) return t('policyPrompt')
    if (path.endsWith('/admin/audit-logs/sensitive')) return t('auditPrompt')
    if (path.endsWith('/authentication-logs/investigations'))
      return t('investigationPrompt')
    if (path.endsWith('/admin/billing/bank-accounts')) return t('bankPrompt')
    return t('keyPrompt')
  }

  return (
    <Modal
      size="sm"
      title={
        <span className="flex flex-col items-center gap-4 font-sans text-xl font-semibold">
          <span className="bg-accent-soft text-accent-text grid size-16 place-items-center rounded-full">
            <Fingerprint size={34} strokeWidth={1.7} aria-hidden />
          </span>
          {t(addingDevice ? 'confirmDevice' : 'keyConfirmation')}
        </span>
      }
      onClose={() => answer(false)}
    >
      <p className="text-fg-muted mt-3 text-center text-sm leading-relaxed text-pretty">
        {details()}
      </p>
      <div className="mt-6 grid grid-cols-2 gap-3">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => answer(false)}
        >
          {t('cancel')}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => answer(true)}
        >
          {t('verifyNow')}
        </button>
      </div>
    </Modal>
  )
}
