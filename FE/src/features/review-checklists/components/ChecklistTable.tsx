import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Pagination } from '@/components/ui/navigation/pagination'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { usePagination } from '@/hooks/usePagination'
import { formatDateTime } from '@/lib/utils'
import type { ReviewChecklist } from '../api/reviewChecklistApi'

export interface ChecklistRow {
  code: string
  name: string
  to: string
  /** The versions of the chosen tax year, newest first */
  versions: ReviewChecklist[]
}

/** Every template with the state of its checklist; a row opens the checklist. */
export function ChecklistTable({
  rows,
  resetKey,
}: {
  rows: ChecklistRow[]
  /** Back to page 1 when the search or the year changes */
  resetKey: string
}) {
  const { t } = useTranslation('admin')
  const navigate = useNavigate()
  const paged = usePagination(rows, resetKey, 10)
  return (
    <section className="paper mt-5 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-160 text-sm">
          <caption className="sr-only">{t('reviewChecklists.title')}</caption>
          <thead>
            <tr className="bg-sunken text-fg-muted text-left [&>th]:px-5 [&>th]:py-3 [&>th]:font-semibold">
              <th scope="col">{t('reviewChecklists.documentType')}</th>
              <th scope="col">{t('reviewChecklists.state')}</th>
              <th scope="col">{t('reviewChecklists.count')}</th>
              <th scope="col">{t('reviewChecklists.updated')}</th>
            </tr>
          </thead>
          <tbody>
            {paged.rows.map(({ code, name, to, versions }) => {
              const published = versions.find((x) => x.status === 'PUBLISHED')
              const draft = versions.find((x) => x.status === 'DRAFT')
              const current = published ?? draft
              return (
                <tr
                  key={code}
                  onClick={(event) =>
                    activateTableRow(event, () => navigate(to))
                  }
                  className="border-border-subtle hover:bg-sunken/60 focus-within:bg-sunken/60 cursor-pointer border-t transition-colors [&>td]:px-5 [&>td]:py-4"
                >
                  <td className="min-w-56">
                    <Link
                      to={to}
                      className="text-fg-strong hover:text-accent-text font-semibold break-words no-underline"
                    >
                      {name}
                    </Link>
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-2">
                      {published && (
                        <StatusBadge
                          showIndicator={false}
                          status={{
                            tone: 'success',
                            label: t('reviewChecklists.status.PUBLISHED'),
                          }}
                        />
                      )}
                      {draft && (
                        <StatusBadge
                          showIndicator={false}
                          status={{
                            tone: 'warning',
                            label: t('reviewChecklists.status.DRAFT'),
                          }}
                        />
                      )}
                      {!current && (
                        <StatusBadge
                          showIndicator={false}
                          status={{
                            tone: 'neutral',
                            label: t('reviewChecklists.none'),
                          }}
                        />
                      )}
                    </div>
                  </td>
                  <td className="num">{current?.items.length ?? '–'}</td>
                  <td className="num whitespace-nowrap">
                    {versions[0] ? formatDateTime(versions[0].updatedAt) : '–'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Pagination
        page={paged.page}
        pageSize={paged.pageSize}
        total={paged.total}
        onPageChange={paged.setPage}
        onPageSizeChange={paged.setPageSize}
      />
    </section>
  )
}
