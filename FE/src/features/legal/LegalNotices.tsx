import { nextDeadline, useDeadlineRefresh } from '@/hooks/useDeadlineRefresh'
import { usePublicationUpdates } from './usePublicationUpdates'
import { useQuery } from '@tanstack/react-query'
import { useLocation, Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/features/auth'
import { staffHomePath } from '@/features/auth/utils/permissions'
import { legalPath, notices, original } from './api/legal'
import { useState } from 'react'
import { CalendarDays, ChevronRight, CircleAlert, FileText, X } from 'lucide-react'

export default function LegalNotices() {
  const scope = useAuthStore((s) => s.sessionScope)
  const auth = useAuthStore((s) => s.isAuthenticated)
  const user = useAuthStore((s) => s.user)
  const path = useLocation().pathname
  const enabled = auth && !!user && !/^\/(admin|login|register|verify-email|reset-password)(\/|$)/i.test(path)
  const staff = user && staffHomePath(user)
  const { i18n } = useTranslation()
  const vi = i18n.language.startsWith('vi')
  const [hidden, hide] = useState('')
  const q = useQuery({
    queryKey: ['private', 'legal-notices', scope],
    queryFn: notices,
    enabled,
    retry: false,
    gcTime: 0,
  })
  usePublicationUpdates(enabled, q.refetch)
  useDeadlineRefresh(nextDeadline(enabled ? q.data?.map(n => n.effectiveAt) ?? [] : []), q.refetch)
  const items = q.data?.filter((n) =>
    legalPath(n.kind) !== path && !(staff && n.kind === 'terms')
  ) ?? []
  const key =
    scope +
    items.map((n) => n.id + (Date.parse(n.effectiveAt) <= Date.now())).join()
  if (!enabled || !items.length || hidden === key)
    return null
  return (
    <aside
      aria-label={vi ? 'Cập nhật văn bản' : 'Document updates'}
      className="animate-enter border-border-subtle bg-paper fixed right-4 bottom-4 z-50 flex max-h-[min(22rem,75dvh)] w-96 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border shadow-overlay"
    >
      <div className="border-border-subtle flex shrink-0 items-center gap-3 border-b px-4 py-3">
        <span className="bg-accent-soft text-accent-text grid size-9 place-items-center rounded-lg">
          <FileText size={19} aria-hidden />
        </span>
        <strong className="text-fg-strong flex-1 text-sm font-semibold">
          {vi ? 'Cập nhật văn bản' : 'Document updates'}
        </strong>
        <button
          type="button"
          title={vi ? 'Để sau' : 'Later'}
          aria-label={vi ? 'Để sau' : 'Later'}
          className="text-fg-muted action-hover focus-visible:outline-accent grid size-9 cursor-pointer place-items-center rounded-lg transition-colors"
          onClick={() => hide(key)}
        >
          <X size={17} aria-hidden />
        </button>
      </div>
      <div className="divide-border-subtle divide-y overflow-y-auto overscroll-contain">
        {items.map((n) => {
          const effective = new Date(n.effectiveAt)
          const due = n.required && effective.getTime() <= Date.now()
          const Icon = due ? CircleAlert : CalendarDays
          return (
            <Link
              key={n.id}
              className="group hover:bg-sunken focus-visible:outline-accent flex items-center gap-3 px-4 py-4 no-underline transition-colors focus-visible:-outline-offset-2"
              to={legalPath(n.kind) + '?revision=' + n.id}
            >
              <span className="grid min-w-0 flex-1 gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-fg-strong group-hover:text-accent-text text-sm font-semibold break-words">
                    {original(n.kind)[vi ? 'vi' : 'en'].title}
                  </span>
                  <span className="bg-accent-soft text-accent-text rounded-md px-2 py-0.5 text-xs font-medium">
                    {vi ? 'Phiên bản' : 'Version'} {n.version}
                  </span>
                </span>
                <span className={`flex items-center gap-1.5 text-xs ${due ? 'text-warning font-semibold' : 'text-fg-muted'}`}>
                  <Icon size={14} aria-hidden />
                  {due
                    ? (vi ? 'Cần đồng ý với văn bản' : 'Acceptance required')
                    : (vi ? 'Hiệu lực từ ' : 'Effective ') +
                      effective.toLocaleDateString(vi ? 'vi-VN' : 'en-US', {
                        timeZone: 'Asia/Ho_Chi_Minh',
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                      })}
                </span>
              </span>
              <ChevronRight size={17} aria-hidden className="text-fg-muted group-hover:text-accent-text shrink-0 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
            </Link>
          )
        })}
      </div>
    </aside>
  )
}
