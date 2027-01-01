import { useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  FileText,
  ShieldCheck,
  CheckCircle2,
  ChevronRight,
  Mail,
} from 'lucide-react'
import { api, ApiError } from '@/lib/api-client'
import { Modal } from '@/components/ui/feedback/modal'
import { useAuthStore } from '@/features/auth/store/authStore'
import { PrintDocument, DocumentText } from './DocumentText'

type Agreement = {
  enabled: true
  number: string
  version: string
  email: string
  signer: string
  contract: string
  nda: string
  digest: string
  signedAt?: string
  expiresAt?: string
  method?: string
}
type Result = { data: Agreement | { enabled: false } }
const base = '/api/v1/experts/me/availability/agreement'
export function useSigning(enabled: boolean) {
  const id = useAuthStore((s) => s.user?.id)
  const key = ['private', 'expert', 'signing', id] as const
  const query = useQuery({
    queryKey: key,
    enabled: enabled && !!id,
    retry: false,
    queryFn: async ({ signal }) =>
      (await api.get<Result>(base, { signal })).data,
  })
  return {
    query,
    key,
    blocked:
      enabled && (!query.data || (query.data.enabled && !query.data.signedAt)),
  }
}

export function SigningPanel({ data }: { data: Agreement }) {
  const { t, i18n } = useTranslation('expertRegistration')
  const cache = useQueryClient()
  const id = useAuthStore((s) => s.user?.id)
  const [open, setOpen] = useState<'contract' | 'nda' | null>(null)
  const [accepted, setAccepted] = useState({ contract: false, nda: false })
  const [otp, setOtp] = useState('')
  const [sent, setSent] = useState(!!data.expiresAt)
  const signed = !!data.signedAt
  const date = (value: string) => new Date(value).toLocaleString(i18n.language)
  const mutation = useMutation({
    retry: false,
    mutationFn: async (confirm: boolean) =>
      (
        await api.post<Result>(base + (confirm ? '/confirm' : '/otp'), {
          digest: data.digest,
          contractAccepted: accepted.contract,
          ndaAccepted: accepted.nda,
          code: confirm ? otp : undefined,
        })
      ).data,
    onSuccess: (result) => {
      cache.setQueryData(['private', 'expert', 'signing', id], result)
      setOtp('')
      setSent(true)
      if (result.enabled && result.signedAt)
        void cache.invalidateQueries({
          predicate: (q) =>
            q.queryKey.includes('expert-context') ||
            q.queryKey.includes('availability'),
        })
    },
  })
  const error = mutation.error instanceof ApiError ? mutation.error.code : ''
  const receipt = [
    data.number,
    data.version,
    data.signer,
    data.email,
    data.signedAt
      ? date(data.signedAt) + ' · ' + data.method
      : t('signing.unsigned'),
    'SHA-256 · ' + data.digest,
  ].join('\n')
  return (
    <section className="mt-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          {t(signed ? 'signing.complete' : 'signing.title')}
        </h3>
        <span className="bg-accent-soft text-accent-text rounded-md px-2 py-1 text-xs font-semibold">
          {data.version}
        </span>
      </div>
      <p className="text-sm">
        {signed
          ? t('signing.receipt', {
              date: date(data.signedAt!),
              name: data.signer,
            })
          : t('signing.hint')}
      </p>
      <div className="divide-border-subtle border-border-subtle divide-y overflow-hidden rounded-xl border">
        {(['contract', 'nda'] as const).map((k) => {
          const Icon = k === 'contract' ? FileText : ShieldCheck
          return (
            <button
              type="button"
              key={k}
              className="hover:bg-accent-soft flex w-full items-center gap-3 p-4 text-left"
              onClick={() => setOpen(k)}
            >
              <Icon className="text-accent-text shrink-0" size={21} />
              <span className="grow font-medium">
                {t(`signing.${k}` as const)}
              </span>
              {signed || accepted[k] ? (
                <CheckCircle2 className="text-success shrink-0" size={19} />
              ) : (
                <span className="text-accent-text text-sm">
                  {t('signing.read')}
                </span>
              )}
              <ChevronRight size={16} />
            </button>
          )
        })}
      </div>
      {!signed && (
        <>
          {/* Bottom-aligned: the code box has a label above it, the buttons do not */}
          <div className="flex flex-wrap items-end gap-3">
            {sent && (
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t('signing.code')}
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otp}
                  disabled={mutation.isPending}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  className="border-border-subtle w-44 rounded-lg border px-4 py-2 text-center text-lg tracking-[.3em]"
                />
              </label>
            )}
            <button
              type="button"
              className={sent ? 'btn btn-secondary' : 'btn btn-primary'}
              disabled={
                mutation.isPending || !accepted.contract || !accepted.nda
              }
              onClick={() => mutation.mutate(false)}
            >
              <Mail size={17} />
              {t(sent ? 'signing.resend' : 'signing.send')}
            </button>
            {sent && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={
                  mutation.isPending ||
                  otp.length !== 6 ||
                  !accepted.contract ||
                  !accepted.nda
                }
                onClick={() => mutation.mutate(true)}
              >
                {t('signing.confirm')}
              </button>
            )}
          </div>
          {sent && (
            <p role="status" className="text-sm">
              {t('signing.sent', { email: data.email })}
            </p>
          )}
          {mutation.isError && (
            <p role="alert" className="text-danger">
              {t(
                error === 'AGREEMENT_CODE'
                  ? 'signing.bad'
                  : error === 'AGREEMENT_WAIT'
                    ? 'signing.wait'
                    : error === 'AGREEMENT_CHANGED'
                      ? 'signing.changed'
                      : 'signing.failed'
              )}
            </p>
          )}
        </>
      )}
      {open && (
        <Modal
          size="lg"
          title={t(`signing.${open}` as const)}
          onClose={() => setOpen(null)}
          footer={
            <>
              <PrintDocument
                title={t(`signing.${open}` as const)}
                text={data[open] + '\n\n' + receipt}
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (!signed) setAccepted((p) => ({ ...p, [open]: true }))
                  setOpen(null)
                }}
              >
                {t(signed ? 'signing.close' : 'signing.agree')}
              </button>
            </>
          }
        >
          <DocumentText text={data[open]} />
          <div className="bg-accent-soft mt-6 rounded-lg p-4 text-sm break-all whitespace-pre-line">
            {receipt}
          </div>
        </Modal>
      )}
    </section>
  )
}
