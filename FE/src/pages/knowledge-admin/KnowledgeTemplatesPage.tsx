import { useTranslation } from 'react-i18next'
import { ListSearchInput, ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Plus } from 'lucide-react'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { formatDate } from '@/lib/utils'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import {
  TEMPLATE_CATEGORY,
  TEMPLATE_STATUS,
} from '../../features/knowledgeAdmin-templates/constants'
import { useTemplates } from '../../features/knowledgeAdmin-templates/hooks/useTemplates'
import type { ManagedTemplate } from '../../features/knowledgeAdmin-templates/types'

// Filter selects sit in the search row, so their visible label is hidden (the label stays for screen readers)
const filterCls = 'w-48 [&>span:first-child]:sr-only'
const rowCls = 'border-border-subtle hover:bg-sunken/60 cursor-pointer border-t transition-colors [&>td]:px-4 [&>td]:py-3'
const headCls = 'bg-sunken text-fg-muted whitespace-nowrap [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold'



const listStatus = {
  ...TEMPLATE_STATUS,
  INACTIVE: { label: 'Tạm ngưng', tone: 'warning' },
  DRAFT: { label: 'Bản nháp', tone: 'info' },
} as const

const statusOf = (template: ManagedTemplate) =>
  template.status === 'INACTIVE' && template.versions[0]?.status === 'DRAFT' && !template.draftPending
    ? 'DRAFT'
    : template.status

/* Danh sách mẫu soạn nháp: mỗi dòng là một mẫu với phiên bản đang phát hành */
export default function KnowledgeTemplatesPage() {
  const { t } = useTranslation('admin')
  const nav = useKnowledgeNav()
  const navigate = useNavigate()
  const { data = [], isLoading, error } = useTemplates()
  const [query, setQuery] = useState('')
  // '' in a select means no filter on that column
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const needle = query.trim().toLowerCase()
  const rows = data.filter(
    (tpl) =>
      (!category || tpl.category === category) &&
      (!status || statusOf(tpl) === status) &&
      (!needle ||
        tpl.title.toLowerCase().includes(needle) ||
        (tpl.code ?? '').toLowerCase().includes(needle))
  )

  const sorting = useTableSort(rows, {
    code: (template) => template.code,
    name: (template) => template.title,
    version: (template) => template.versions[0]?.version,
    status: (template) => listStatus[statusOf(template)].label,
    published: (template) => template.versions[0]?.publishedAt,
  })
  const paged = usePagination(
    sorting.rows,
    JSON.stringify([needle, category, status, sorting.sort]),
  )
  return (
    <KnowledgeLayout {...nav} section="templates" breadcrumb="Mẫu văn bản">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="text-h1">Mẫu văn bản</h1>
          <HelpTip label="Về mẫu văn bản">
            Mẫu văn bản người dùng chọn khi soạn nháp. Mỗi bản nháp giữ nguyên
            phiên bản mẫu lúc tạo, nên tạm ngưng hay phát hành phiên bản mới
            không làm đổi bản nháp đang có.
          </HelpTip>
        </div>
        <Link
          to="/knowledge/templates/new"
          className="btn btn-press btn-primary no-underline"
        >
          <Plus size={16} aria-hidden="true" />
          Tạo mẫu
        </Link>
      </div>

      <ListToolbar className="mt-8">
        <ListSearchInput label="Tìm mẫu" className="min-w-60 flex-1"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo tên hoặc mã mẫu"
           />
        <ListFilter
          label="Nhóm"
          value={category}
          onChange={setCategory}
          options={[
            { value: '', label: 'Tất cả nhóm' },
            ...Object.entries(TEMPLATE_CATEGORY).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
          className={filterCls}
        />
        <ListFilter
          label="Trạng thái"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'Tất cả trạng thái' },
            ...Object.entries(listStatus).map(([value, { label }]) => ({
              value,
              label,
            })),
          ]}
          className={filterCls}
        />
      </ListToolbar>

      <section className="paper mt-4 overflow-hidden" aria-label="Danh sách mẫu văn bản">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[68rem] table-fixed text-sm">
            <colgroup>
              <col className="w-36" />
              <col />
              <col className="w-28" />
              <col className="w-32" />
              <col className="w-40" />
              <col className="w-32" />
              <col className="w-36" />
            </colgroup>
            <thead>
              <tr className={headCls}>
                <SortableTh column="code" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Mã mẫu</SortableTh>
                <SortableTh column="name" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Tên mẫu</SortableTh>
                <SortableTh column="version" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Phiên bản</SortableTh>
                <SortableTh column="status" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Trạng thái</SortableTh>
                <th className="text-right">Bản nháp đang dùng</th>
                <SortableTh column="published" sort={sorting.sort} onSort={sorting.onSort} className="text-right">Phát hành</SortableTh>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {paged.rows.map((tpl) => {
                const cur = tpl.versions[0]
                const path = `/knowledge/templates/${tpl.id}`
                return (
                  <tr
                    key={tpl.id}
                    onClick={(event) => activateTableRow(event, () => navigate(path))}
                    className={rowCls}
                  >
                    <td title={tpl.code ?? undefined} className="num text-fg-muted truncate">
                      {tpl.code || '—'}
                    </td>
                    <td title={tpl.title} className="text-fg-strong truncate font-semibold">
                      {tpl.title}
                    </td>
                    <td className="num">
                      {cur ? (
                        <StatusBadge status={{ label: `v${cur.version}`, tone: 'accent' }} showIndicator={false} className="text-xs" />
                      ) : '—'}
                    </td>
                    <td>
                      <StatusBadge
                        status={
                          // A version waiting for or refused approval shows that instead of the template's state
                          cur?.status === 'PENDING_APPROVAL' || cur?.status === 'REJECTED'
                            ? { label: t(`templateApproval.status.${cur.status}`), tone: 'warning' }
                            : listStatus[statusOf(tpl)]
                        }
                        className="rounded px-2.5 py-1.5 text-xs font-medium"
                      />
                    </td>
                    <td className="num text-right">
                      {tpl.versions.reduce((s, v) => s + v.workspaces, 0)}
                    </td>
                    <td className="num text-fg-muted text-right whitespace-nowrap">
                      {cur?.publishedAt ? formatDate(cur.publishedAt) : '—'}
                    </td>
                    <td className="text-right">
                      <Link
                        to={path}
                        aria-label={`Xem chi tiết mẫu ${tpl.title}`}
                        className="text-accent-text focus-visible:outline-accent inline-flex min-h-11 items-center gap-2 rounded font-semibold whitespace-nowrap hover:underline"
                      >
                        Xem chi tiết <ArrowRight size={16} aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                )
              })}
              {rows.length === 0 && (
                <tr className="border-border-subtle border-t">
                  <td
                    colSpan={7}
                    className="text-fg-muted px-4 py-10 text-center"
                  >
                    {isLoading
                      ? 'Đang tải…'
                      : (error?.message ?? 'Không có mẫu nào khớp bộ lọc.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {paged.total > 0 && (
          <Pagination
            page={paged.page}
            pageSize={paged.pageSize}
            total={paged.total}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
            label="Phân trang danh sách mẫu văn bản"
          />
        )}
      </section>
    </KnowledgeLayout>
  )
}
