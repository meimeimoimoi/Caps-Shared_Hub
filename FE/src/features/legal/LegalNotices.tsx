import { useQuery } from '@tanstack/react-query'
import { useLocation, Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/features/auth'
import { legalPath, notices, original } from './api/legal'
import { useState } from 'react'
export default function LegalNotices() {
  const scope = useAuthStore((s) => s.sessionScope)
  const auth = useAuthStore((s) => s.isAuthenticated)
  const path = useLocation().pathname
  const { i18n } = useTranslation()
  const vi = i18n.language.startsWith('vi')
  const [hidden, hide] = useState('')
  const q = useQuery({
    queryKey: ['private', 'legal-notices', scope],
    queryFn: notices,
    enabled: auth,
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  })
  const items = q.data?.filter((n) => legalPath(n.kind) !== path) ?? []
  const key =
    scope +
    items.map((n) => n.id + (Date.parse(n.effectiveAt) <= Date.now())).join()
  if (!auth || !items.length || hidden === key || path.startsWith('/admin'))
    return null
  return (
    <aside className="border-border bg-surface fixed right-4 bottom-4 z-50 max-h-72 w-96 max-w-[90vw] overflow-auto rounded-xl border p-4 shadow-lg">
      <div className="flex items-center justify-between">
        <strong>{vi ? 'Cập nhật văn bản' : 'Document updates'}</strong>
        <button className="btn btn-secondary" onClick={() => hide(key)}>
          {vi ? 'Để sau' : 'Later'}
        </button>
      </div>
      {items.map((n) => (
        <Link
          key={n.id}
          className="border-border text-accent-text block border-t py-3 text-sm"
          to={legalPath(n.kind) + '?revision=' + n.id}
        >
          {original(n.kind)[vi ? 'vi' : 'en'].title} · v{n.version}
          <br />
          {Date.parse(n.effectiveAt) <= Date.now()
            ? vi
              ? 'Cần xác nhận lại'
              : 'Confirmation required'
            : (vi ? 'Hiệu lực từ ' : 'Effective ') +
              new Date(n.effectiveAt).toLocaleDateString(
                vi ? 'vi-VN' : 'en-US',
                { timeZone: 'Asia/Ho_Chi_Minh' }
              )}
        </Link>
      ))}
    </aside>
  )
}
