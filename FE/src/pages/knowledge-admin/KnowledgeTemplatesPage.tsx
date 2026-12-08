import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Search, Upload } from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { cn, formatDayMonth } from '@/lib/utils'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import {
  TEMPLATE_CATEGORY,
  TEMPLATE_STATUS,
} from '../../features/knowledgeAdmin-templates/constants'
import { useTemplates } from '../../features/knowledgeAdmin-templates/hooks/useTemplates'

// Filter selects sit in the search row, so their visible label is hidden (the label stays for screen readers)
const filterCls = 'w-48 [&>span:first-child]:sr-only'
const triggerCls =
  'rounded-control bg-paper border-fg-muted/30 hover:border-fg-muted/60 text-sm font-normal'
const rowCls = 'border-border-subtle border-t [&>td]:px-4 [&>td]:py-3'
const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold'

/* Danh sách mẫu soạn nháp: mỗi dòng là một mẫu với phiên bản đang phát hành */
export default function KnowledgeTemplatesPage() {
  const nav = useKnowledgeNav()
  const { data = [], isLoading, error } = useTemplates()
  const [query, setQuery] = useState('')
  // '' in a select means no filter on that column
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const needle = query.trim().toLowerCase()
  const rows = data.filter(
    (tpl) =>
      (!category || tpl.category === category) &&
      (!status || tpl.status === status) &&
      (!needle ||
        tpl.title.toLowerCase().includes(needle) ||
        (tpl.code ?? '').toLowerCase().includes(needle))
  )

  const sorting = useTableSort(rows, {
    name: (template) => template.title,
    version: (template) => template.versions[0]?.version,
    status: (template) => TEMPLATE_STATUS[template.status].label,
    published: (template) => template.versions[0]?.publishedAt,
  })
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
          <Upload size={16} aria-hidden="true" />
          Tạo mẫu
        </Link>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <label className="relative min-w-60 flex-1">
          <span className="sr-only">Tìm mẫu</span>
          <Search
            size={16}
            aria-hidden="true"
            className="text-fg-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm theo tên hoặc mã mẫu"
            className="ui-search-input ui-list-search border-fg-muted/30 hover:border-fg-muted/60 focus:border-accent rounded-control bg-paper h-11 w-full border pr-3 pl-9 text-sm transition-colors focus-visible:outline-none"
          />
        </label>
        <CustomSelect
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
          triggerClassName={triggerCls}
        />
        <CustomSelect
          label="Trạng thái"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'Tất cả trạng thái' },
            ...Object.entries(TEMPLATE_STATUS).map(([value, { label }]) => ({
              value,
              label,
            })),
          ]}
          className={filterCls}
          triggerClassName={triggerCls}
        />
      </div>

      <section className="paper mt-4 overflow-x-auto">
        <table className="w-full min-w-200 text-sm">
          <thead>
            <tr className={headCls}>
              <SortableTh column="name" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Mẫu</SortableTh>
              <SortableTh column="version" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Phiên bản</SortableTh>
              <SortableTh column="status" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Trạng thái</SortableTh>
              <th className="text-right">Bản nháp đang dùng</th>
              <SortableTh column="published" sort={sorting.sort} onSort={sorting.onSort} className="text-right">Phát hành</SortableTh>
              <th className="w-12">
                <span className="sr-only">Mở</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sorting.rows.map((tpl) => {
              const cur = tpl.versions[0]
              return (
                // The whole row opens the template: the title link stretches over it
                <tr
                  key={tpl.id}
                  className={cn(
                    rowCls,
                    'hover:bg-sunken/60 relative transition-colors'
                  )}
                >
                  <td>
                    <Link
                      to={`/knowledge/templates/${tpl.id}`}
                      className="text-fg-strong after:focus-visible:outline-accent font-semibold no-underline after:absolute after:inset-0 focus-visible:outline-none after:focus-visible:outline-2 after:focus-visible:-outline-offset-2"
                    >
                      {tpl.title}
                    </Link>
                    <p className="text-fg-muted text-caption">
                      {TEMPLATE_CATEGORY[tpl.category] ?? tpl.category}
                    </p>
                  </td>
                  <td className="num">{cur.version}</td>
                  <td>
                    <StatusBadge status={TEMPLATE_STATUS[tpl.status]} />
                  </td>
                  <td className="num text-right">
                    {tpl.versions.reduce((s, v) => s + v.workspaces, 0)}
                  </td>
                  <td className="num text-fg-muted text-right">
                    {formatDayMonth(cur.publishedAt)}
                  </td>
                  <td className="text-fg-muted text-right">
                    <ChevronRight
                      size={18}
                      aria-hidden="true"
                      className="inline-block"
                    />
                  </td>
                </tr>
              )
            })}
            {rows.length === 0 && (
              <tr className="border-border-subtle border-t">
                <td
                  colSpan={6}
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
      </section>
    </KnowledgeLayout>
  )
}
