import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/actions/button'
import { api, enrollStaffPasskey, verifyStaffPasskey } from '@/lib/api-client'

const root = '/api/v1/auth/staff-verification/recovery'
const uuid = /^[da-f]{8}(?:-[da-f]{4}){3}-[da-f]{12}$/i

export function StaffPasskeyPanel({ systemAdmin }: { systemAdmin: boolean }) {
  const { t } = useTranslation('admin')
  const [bootstrap, setBootstrap] = useState('')
  const [target, setTarget] = useState('')
  const [request, setRequest] = useState('')
  const [recovery, setRecovery] = useState('')
  const [status, setStatus] = useState<'done' | 'error'>()
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setStatus(undefined)
    setRecovery('')
    try {
      await action()
      setStatus('done')
    } catch {
      setStatus('error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="paper mb-4 p-4" onToggle={(event) => {
      if (!event.currentTarget.open) {
        setRecovery('')
        setBootstrap('')
      }
    }}>
      <summary className="cursor-pointer font-semibold">{t('staffVerification.title')}</summary>
      <div className="mt-3 space-y-3">
        <label className="grid gap-1">
          {t('staffVerification.invitation')}
          <input type="password" autoComplete="off" maxLength={256} value={bootstrap}
            onChange={(event) => setBootstrap(event.target.value)} className="max-w-sm rounded-control border p-2" />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !bootstrap} onClick={() => void run(async () => {
            await enrollStaffPasskey(bootstrap)
            setBootstrap('')
          })}>{t('staffVerification.enroll')}</Button>
          <Button disabled={busy} variant="outline" onClick={() => void run(async () => {
            await verifyStaffPasskey()
            window.location.reload()
          })}>{t('staffVerification.verify')}</Button>
          <Button disabled={busy} variant="outline" onClick={() => void run(() => enrollStaffPasskey(undefined, true))}>
            {t('staffVerification.addDevice')}
          </Button>
        </div>
        {systemAdmin && (
          <div className="grid gap-2 border-t pt-3">
            <h3>{t('staffVerification.recovery')}</h3>
            <label className="grid gap-1">
              {t('staffVerification.targetId')}
              <input value={target} onChange={(event) => setTarget(event.target.value.trim())}
                className="max-w-sm rounded-control border p-2" />
            </label>
            <label className="grid gap-1">
              {t('staffVerification.requestId')}
              <input value={request} onChange={(event) => setRequest(event.target.value.trim())}
                className="max-w-sm rounded-control border p-2" />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || !uuid.test(target)} variant="outline" onClick={() => void run(async () => {
                const result = await api.post<{ data: string }>(`${root}/${target}`, {})
                setRequest(result.data)
              })}>{t('staffVerification.openRecovery')}</Button>
              <Button disabled={busy || !uuid.test(target) || !uuid.test(request)} variant="outline"
                onClick={() => void run(async () => {
                  const result = await api.post<{ data: string }>(`${root}/${target}/${request}`, {})
                  setRecovery(result.data)
                })}>{t('staffVerification.approveRecovery')}</Button>
            </div>
            {recovery && <p className="break-all" role="status">{t('staffVerification.recoveryCode')} <code>{recovery}</code></p>}
          </div>
        )}
        {status && <p role={status === 'error' ? 'alert' : 'status'}>{t(`staffVerification.${status}`)}</p>}
      </div>
    </details>
  )
}
