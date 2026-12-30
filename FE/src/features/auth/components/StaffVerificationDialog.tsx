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
  if (!prompt) return null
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
              className="motion-interactive border-border hover:border-accent/50 hover:bg-accent-soft focus-visible:outline-accent flex items-center gap-3 rounded-xl border p-4 text-left"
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
  const identity = action?.includes('/admin/experts/identity-holds/')
  const addingDevice = action.endsWith('/staff-verification/add-device')
  const recovery = action?.split('/staff-verification/recovery/')[1]
  return (
    <Modal
      title={
        <span className="font-sans text-xl font-semibold">
          {t(addingDevice ? 'confirmDevice' : 'confirmAction')}
        </span>
      }
      onClose={() => answer(false)}
      footer={
        <>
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
            <Fingerprint size={18} aria-hidden />
            {t(addingDevice ? 'confirmDevice' : 'verifyNow')}
          </button>
        </>
      }
    >
      <div className="mt-4 flex items-start gap-3">
        <span className="bg-accent-soft text-accent-text grid size-11 shrink-0 place-items-center rounded-xl">
          <ShieldCheck size={23} aria-hidden />
        </span>
        <div className="min-w-0 self-center">
          <p className="text-fg leading-relaxed">
            {addingDevice
              ? t('devicePrompt')
              : identity
                ? t(
                    action?.endsWith('/release')
                      ? 'releasePrompt'
                      : 'holdPrompt'
                  )
                : recovery
                  ? t(
                      recovery.endsWith('/reject')
                        ? 'rejectPrompt'
                        : 'recoveryHelp'
                    )
                  : t('actionPrompt')}
          </p>
        </div>
      </div>
    </Modal>
  )
}
