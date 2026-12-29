import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { UserPlus } from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { ListFilter } from '@/components/ui/forms/list-toolbar'
import { api, ApiError } from '@/lib/api-client'

export function StaffInvite({ onSent }: { onSent: () => void }) {
  const { t } = useTranslation('admin')
  const [open, setOpen] = useState(false)
  const [fullName, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('AUTHOR_REVIEWER')
  const invite = useMutation({
    mutationFn: () =>
      api.post<void>('/api/v1/admin/users/invite', {
        fullName: fullName.trim(),
        email: email.trim(),
        role,
      }),
    retry: false,
    onSuccess: () => {
      setOpen(false)
      onSent()
    },
  })
  return (
    <>
      <button
        type="button"
        className="btn btn-primary btn-press"
        onClick={() => {
          invite.reset()
          setName('')
          setEmail('')
          setRole('AUTHOR_REVIEWER')
          setOpen(true)
        }}
      >
        <UserPlus size={17} aria-hidden />
        {t('staffVerification.invite')}
      </button>
      {open && (
        <Modal
          size="md"
          title={t('staffVerification.invite')}
          preventClose={invite.isPending}
          onClose={() => setOpen(false)}
          onSubmit={() => {
            if (fullName.trim() && !invite.isPending) invite.mutate()
          }}
          footer={
            <>
              <button
                type="button"
                disabled={invite.isPending}
                className="btn btn-secondary"
                onClick={() => setOpen(false)}
              >
                {t('staffVerification.cancelInvite')}
              </button>
              <button
                type="submit"
                disabled={!fullName.trim() || !email.trim() || invite.isPending}
                className="btn btn-primary"
              >
                {t('staffVerification.sendInvite')}
              </button>
            </>
          }
        >
          <div className="grid gap-4">
            <label className="grid gap-2 text-sm font-semibold">
              {t('staffVerification.fullName')}
              <input
                required
                maxLength={100}
                className="border-border-control focus:border-accent h-11 rounded-lg border px-3 font-normal"
                value={fullName}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="grid gap-2 text-sm font-semibold">
              {t('staffVerification.email')}
              <input
                type="email"
                required
                maxLength={254}
                className="border-border-control focus:border-accent h-11 rounded-lg border px-3 font-normal"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <ListFilter
              label={t('users.role.label')}
              value={role}
              onChange={setRole}
              options={[
                { value: 'AUTHOR_REVIEWER', label: t('users.role.REVIEWER') },
                {
                  value: 'KNOWLEDGE_ADMIN',
                  label: t('users.role.KNOWLEDGE_ADMIN'),
                },
              ]}
            />
            {invite.isError && (
              <p role="alert" className="text-danger text-sm">
                {t(
                  invite.error instanceof ApiError &&
                    invite.error.code === 'EMAIL_EXISTS'
                    ? 'staffVerification.duplicate'
                    : 'staffVerification.inviteFailed'
                )}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
