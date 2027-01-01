import { Toast } from '@/components/ui/feedback/toast'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Search,
  Clock,
  X,
  Inbox,
  ShieldCheck,
  Check,
  LoaderCircle,
  Send,
  Smartphone,
  RefreshCw,
  KeyRound,
} from 'lucide-react'
import { api } from '@/lib/api-client'
import { useAuthStore } from '../store/authStore'
import { PRIMARY_BUTTON_CLASS } from '@/components/auth/EmailLoginForm'

const root = '/api/v1/auth/staff-verification'
const reasons = ['LOST', 'REPLACED', 'UNAVAILABLE'] as const
const reasonIcons = {
  LOST: Smartphone,
  REPLACED: RefreshCw,
  UNAVAILABLE: KeyRound,
}
type Candidate = {
  id: string
  name: string
  email: string
  requestId: string
  role: 'KNOWLEDGE_ADMIN' | 'AUTHOR_REVIEWER'
  reason: (typeof reasons)[number]
  requestedAt: string
}

export function StaffRequest({ disabled }: { disabled: boolean }) {
  const { t } = useTranslation('admin', { keyPrefix: 'staffVerification' })
  const id = useAuthStore((s) => s.user?.id)
  const [open, setOpen] = useState(false)
  const [reason, choose] = useState('')
  const status = useQuery({
    queryKey: ['private', 'my-recovery', id],
    gcTime: 0,
    retry: false,
    refetchInterval: (q) => (q.state.data === 'PENDING' ? 10000 : false),
    queryFn: async ({ signal }) =>
      (await api.get<{ data: string }>(root + '/my-recovery', { signal })).data,
  })
  const send = useMutation({
    mutationFn: () => api.post(root + '/my-recovery', { reason }),
    retry: false,
    onSuccess: async () => {
      await status.refetch()
      setOpen(false)
      choose('')
    },
  })
  if (status.data === 'PENDING' || status.data === 'APPROVED')
    return (
      <div
        role="status"
        className="mt-4 flex items-start gap-3 rounded-xl border border-white/15 bg-white/5 p-4 text-sm text-white"
      >
        <Clock size={18} className="mt-0.5 shrink-0 text-orange-300" />
        <span>
          {t(status.data === 'PENDING' ? 'waitingReview' : 'approvedHint')}
        </span>
      </div>
    )
  return (
    <div className="mt-4 grid gap-3 text-left text-sm text-white">
      {status.data === 'REJECTED' && <p role="status">{t('rejectedHint')}</p>}
      <button
        type="button"
        aria-expanded={open}
        disabled={disabled || send.isPending}
        className={`font-semibold text-orange-300 hover:underline focus-visible:outline-orange-300 ${open ? 'order-last mx-auto py-1' : 'mx-auto'}`}
        onClick={() => setOpen(!open)}
      >
        {t(open ? 'cancel' : 'lostLink')}
      </button>
      {open && (
        <fieldset
          disabled={disabled || send.isPending}
          className="grid min-w-0 gap-2 border-t border-white/10 pt-4"
        >
          <legend className="sr-only">{t('reasonTitle')}</legend>
          <span aria-hidden="true" className="mb-1 font-semibold">
            {t('reasonTitle')}
          </span>
          {reasons.map((r) => {
            const Icon = reasonIcons[r]
            return (
              <label
                key={r}
                className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-white/90 transition-colors hover:border-white/25 has-checked:border-orange-400/70 has-checked:bg-orange-500/10 has-checked:text-orange-200 has-focus-visible:ring-2 has-focus-visible:ring-orange-300"
              >
                <Icon size={18} aria-hidden="true" className="shrink-0" />
                <span className="flex-1">{t(r)}</span>
                <input
                  type="radio"
                  className="size-4 shrink-0 accent-orange-500"
                  name="reason"
                  checked={reason === r}
                  onChange={() => choose(r)}
                />
              </label>
            )
          })}
          {send.isError && (
            <p role="alert" className="text-red-300">
              {t('actionFailed')}
            </p>
          )}
          <button
            type="button"
            disabled={!reason || send.isPending}
            className={
              reason
                ? `mt-2 ${PRIMARY_BUTTON_CLASS}`
                : 'mt-2 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white/10 px-3 py-2 font-semibold text-white/60'
            }
            onClick={() => send.mutate()}
          >
            {send.isPending ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <Send size={16} />
            )}
            {t('sendRequest')}
          </button>
        </fieldset>
      )}
    </div>
  )
}

export function useRecoveryQueue(enabled: boolean) {
  const id = useAuthStore((s) => s.user?.id)
  return useQuery({
    queryKey: ['private', 'staff-recovery', id],
    enabled,
    gcTime: 0,
    retry: false,
    refetchInterval: 15000,
    queryFn: async ({ signal }) =>
      (await api.get<{ data: Candidate[] }>(root + '/recovery', { signal }))
        .data,
  })
}

export function StaffRecovery() {
  const { t, i18n } = useTranslation('admin', {
    keyPrefix: 'staffVerification',
  })
  const [text, setText] = useState('')
  const list = useRecoveryQueue(true)
  const review = useMutation({
    retry: false,
    mutationFn: ({
      person,
      approve,
    }: {
      person: Candidate
      approve: boolean
    }) =>
      api.post(
        root +
          '/recovery/' +
          person.requestId +
          '/' +
          (approve ? 'approve' : 'reject'),
        {}
      ),
    onSettled: async () => {
      await list.refetch()
    },
  })
  const term = text.toLowerCase().trim()
  const rows = list.data?.filter((p) =>
    (p.name + ' ' + p.email).toLowerCase().includes(term)
  )
  return (
    <section className="border-border-subtle @container grid min-w-0 gap-3 border-t pt-4 text-sm">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{t('pendingStaff')}</h3>
        <label className="border-border bg-paper compound-field focus-within:border-accent focus-within:ring-accent/15 flex w-full items-center gap-2 rounded-lg border px-3 focus-within:ring-2 @2xl:w-80">
          <Search size={17} className="text-fg-muted" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={t('searchStaff')}
            placeholder={t('searchStaff')}
            className="min-h-10 min-w-0 flex-1 outline-none"
          />
        </label>
      </header>
      {review.isSuccess && (
        <div
          role="status"
          className="bg-accent-soft flex items-center gap-2 rounded-xl p-3"
        >
          <Check size={17} />
          {t(review.variables.approve ? 'submitted' : 'declined')}
        </div>
      )}
      {review.isError && <Toast message={{ tone: 'error', text: t('actionFailed') }} onDone={() => review.reset()} />}
      {list.isError ? (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void list.refetch()}
        >
          {t('fetchFailed')}
        </button>
      ) : list.isPending ? (
        <LoaderCircle className="mx-auto animate-spin" />
      ) : !rows?.length ? (
        <div className="bg-sunken text-fg-muted flex items-center justify-center gap-3 rounded-xl p-6">
          <Inbox size={22} />
          {t(term ? 'noMatch' : 'noPending')}
        </div>
      ) : (
        <div className="border-border-subtle divide-border-subtle min-w-0 divide-y overflow-hidden rounded-2xl border">
          <div className="bg-sunken text-fg-muted hidden grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_17rem] gap-5 px-4 py-2.5 font-medium @4xl:grid">
            <span>{t('requester')}</span>
            <span>{t('reasonTitle')}</span>
            <span className="text-right">{t('queueActions')}</span>
          </div>
          {rows.map((person) => (
            <article
              key={person.requestId}
              className="data-row grid min-w-0 items-center gap-4 p-4 @2xl:grid-cols-2 @4xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_17rem] @4xl:gap-5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden
                  className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-full font-semibold"
                >
                  {person.name
                    .trim()
                    .split(/\s+/)
                    .slice(-2)
                    .map((part) => part[0])
                    .join('')
                    .toUpperCase()}
                </span>
                <div className="min-w-0 wrap-anywhere">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <strong className="text-base font-semibold">
                      {person.name}
                    </strong>
                    <span className="bg-sunken text-fg-muted rounded-md px-2 py-0.5 text-xs font-medium">
                      {t(person.role)}
                    </span>
                  </div>
                  <p className="text-fg-muted mt-1">{person.email}</p>
                </div>
              </div>
              <div className="grid gap-1">
                <span className="text-fg-muted text-xs @4xl:hidden">
                  {t('reasonTitle')}
                </span>
                <span className="font-medium">{t(person.reason)}</span>
                <time
                  dateTime={person.requestedAt}
                  className="text-fg-muted flex items-center gap-1.5 text-xs tabular-nums"
                >
                  <Clock size={14} />
                  {new Date(person.requestedAt).toLocaleString(i18n.language, {
                    hour: '2-digit',
                    minute: '2-digit',
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                  })}
                </time>
              </div>
              <div className="flex flex-wrap gap-2 @2xl:col-span-2 @2xl:justify-end @4xl:col-span-1">
                {[false, true].map((approve) => (
                  <button
                    type="button"
                    key={String(approve)}
                    disabled={review.isPending}
                    onClick={() => review.mutate({ person, approve })}
                    className={
                      approve
                        ? 'btn btn-primary btn-press min-h-10 flex-auto px-3 text-sm @2xl:flex-none'
                        : 'btn btn-ghost btn-press min-h-10 flex-auto px-3 text-sm hover:bg-red-50 hover:text-red-700 @2xl:flex-none'
                    }
                  >
                    {approve ? <ShieldCheck size={16} /> : <X size={16} />}
                    {t(approve ? 'approveRecovery' : 'reject')}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
