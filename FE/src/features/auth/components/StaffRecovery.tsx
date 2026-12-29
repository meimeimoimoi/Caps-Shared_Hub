import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Search, ChevronRight, Clock, UserRound, Inbox } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { api } from '@/lib/api-client'
import { useAuthStore } from '../store/authStore'

type Candidate = {
  id: string
  name: string
  email: string
  requestId: string | null
  waiting: boolean
}
const root = '/api/v1/auth/staff-verification/recovery'

export function StaffRecovery() {
  const { t } = useTranslation('admin', { keyPrefix: 'staffVerification' })
  const id = useAuthStore((s) => s.user?.id)
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')
  const [selected, select] = useState<Candidate>()
  const [result, setResult] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 300)
    return () => clearTimeout(timer)
  }, [text])
  const list = useQuery({
    queryKey: ['private', 'staff-recovery', id, term],
    gcTime: 0,
    staleTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      (
        await api.get<{ data: Candidate[] }>(root, {
          params: { search: term || undefined },
          signal,
        })
      ).data,
  })
  async function submit(person: Candidate) {
    if (busy || person.waiting) return
    setBusy(true)
    setFailed(false)
    try {
      const response = await api.post<{ data: string }>(
        root +
          '/' +
          person.id +
          (person.requestId ? '/' + person.requestId : ''),
        {}
      )
      setResult(person.requestId ? response.data : t('submitted'))
      void list.refetch()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="border-border-subtle border-t pt-4 text-sm">
      {selected ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="break-all">
              <strong>{selected.name}</strong> · {selected.email}
            </div>
            <button
              type="button"
              disabled={busy}
              className="btn btn-secondary"
              onClick={() => {
                select(undefined)
                setResult('')
                setFailed(false)
                void list.refetch()
              }}
            >
              {t('chooseAnother')}
            </button>
          </div>
          {result ? (
            <div
              role="status"
              className="bg-success-soft text-success rounded-xl p-4"
            >
              {selected.requestId ? (
                <>
                  {t('recoveryCode')}{' '}
                  <code className="break-all select-all">{result}</code>
                </>
              ) : (
                result
              )}
            </div>
          ) : (
            <>
              <p className="bg-accent-soft rounded-xl p-3">
                {t(selected.requestId ? 'confirmApproval' : 'recoveryHelp')}
              </p>
              {failed ? (
                <p className="text-danger" role="alert">
                  {t('actionFailed')}
                </p>
              ) : (
                <button
                  className="btn btn-primary"
                  type="button"
                  disabled={busy}
                  onClick={() => void submit(selected)}
                >
                  {t(selected.requestId ? 'approveRecovery' : 'openRecovery')}
                </button>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              {t(term ? 'helpOthers' : 'pendingStaff')}
              <HelpTip label={t('helpOthers')}>{t('recoveryHelp')}</HelpTip>
            </div>
            <label className="border-border-control focus-within:border-accent focus-within:ring-accent/15 flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 focus-within:ring-2 sm:max-w-sm">
              <Search size={17} aria-hidden className="text-fg-muted" />
              <input
                type="search"
                maxLength={254}
                aria-label={t('searchStaff')}
                placeholder={t('searchStaff')}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="min-w-0 flex-1 bg-transparent outline-none"
              />
            </label>
          </div>
          <div
            className="divide-border-subtle mt-3 max-h-72 divide-y overflow-auto"
            aria-live="polite"
          >
            {list.isFetching || text.trim() !== term ? (
              <div className="bg-sunken h-16 animate-pulse rounded-lg motion-reduce:animate-none" />
            ) : list.isError ? (
              <button
                className="btn text-accent-text"
                type="button"
                onClick={() => void list.refetch()}
              >
                {t('fetchFailed')}
              </button>
            ) : list.data?.length ? (
              list.data.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={p.waiting}
                  className="enabled:hover:bg-accent-soft focus-visible:ring-accent flex w-full flex-wrap items-center gap-3 rounded-lg p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset"
                  onClick={() => select(p)}
                >
                  <UserRound
                    size={18}
                    className="text-accent-text"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 basis-44 break-all">
                    <strong>{p.name}</strong>
                    <span className="text-fg-muted block">{p.email}</span>
                  </span>
                  <span className="text-accent-text flex items-center gap-2 font-semibold">
                    {t(
                      p.waiting
                        ? 'waitingOther'
                        : p.requestId
                          ? 'approveRecovery'
                          : 'openRecovery'
                    )}
                    {p.waiting ? (
                      <Clock size={16} />
                    ) : (
                      <ChevronRight size={16} />
                    )}
                  </span>
                </button>
              ))
            ) : (
              <div className="bg-sunken text-fg-muted flex items-center justify-center gap-3 rounded-xl px-4 py-6">
                <Inbox size={20} aria-hidden className="shrink-0" />
                {t(term ? 'noMatch' : 'noPending')}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
