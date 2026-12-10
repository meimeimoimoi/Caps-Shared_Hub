import {
  ListSearchInput,
  ListFilter,
  ListToolbar,
} from '@/components/ui/forms/list-toolbar'
import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FilterX, ArrowRight } from 'lucide-react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import type { StatusMeta } from '@/lib/constants'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { PageHeader } from '@/components/ui/layout/page-header'
import { formatDate } from '@/lib/utils'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { Pagination } from '@/components/ui/navigation/pagination'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import {
  DOC_TYPES,
  KNOWLEDGE_WORKSPACE_CLASS,
} from '../../features/knowledgeAdmin-review-approval/constants'
import {
  AMENDED_BY_LABEL,
  RELATION_LABEL,
} from '../../features/legal-sources/constants'
import { useLegalSources } from '../../features/legal-sources/hooks/useLegalSources'
import type { LegalSource } from '../../features/legal-sources/types'

const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap'
const rowCls =
  'border-border-subtle hover:bg-sunken/60 border-t transition-colors [&>td]:px-4 [&>td]:py-4'

const validity = (s: LegalSource) =>
  s.latestEffectiveFrom
    ? `${formatDate(s.latestEffectiveFrom)}${s.latestEffectiveTo ? ` – ${formatDate(s.latestEffectiveTo)}` : ''}`
    : 'Chưa có bản đã duyệt'

/** Compare ISO calendar dates using the reporting timezone, without UTC day shifts. */
const validityStatus = (source: LegalSource, today: string): StatusMeta => {
  if (!source.latestEffectiveFrom)
    return { label: 'Chưa có bản đã duyệt', tone: 'warning' }
  if (source.latestEffectiveFrom.slice(0, 10) > today)
    return { label: 'Chưa có hiệu lực', tone: 'info' }
  if (source.latestEffectiveTo && source.latestEffectiveTo.slice(0, 10) < today)
    return { label: 'Hết hiệu lực', tone: 'neutral' }
  return { label: 'Đang có hiệu lực', tone: 'success' }
}

const relations = (s: LegalSource) => [
  ...s.amends.map(
    (l) =>
      `${RELATION_LABEL[l.relationType] ?? l.relationType} ${l.documentNumber}`
  ),
  ...s.amendedBy.map(
    (l) =>
      `${AMENDED_BY_LABEL[l.relationType] ?? l.relationType} ${l.documentNumber}`
  ),
]

/* Legal sources in the knowledge base: search by number or title, open a source to see its amendment tree */
export default function KnowledgeLegalSourcesPage() {
  const nav = useKnowledgeNav()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [docType, setDocType] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const search = useDebouncedValue(q)
  const sources = useLegalSources({ q: search, docType, page, pageSize })
  const items = sources.data?.items ?? []
  const total = sources.data?.total ?? 0
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

  const hasFilters = Boolean(q.trim() || docType)
  const clearFilters = () => {
    setQ('')
    setDocType('')
    setPage(1)
  }

  return (
    <KnowledgeLayout
      {...nav}
      className={KNOWLEDGE_WORKSPACE_CLASS}
      section="legalSources"
      breadcrumb="Văn bản pháp luật"
    >
      <div className="tabular-nums">
        <PageHeader
          className="border-border-subtle border-b pb-5 [&_h1]:font-sans [&_h1]:text-2xl [&_h1]:leading-tight [&_h1]:font-semibold sm:[&_h1]:text-[28px]"
          title="Văn bản pháp luật"
          badge={
            sources.data ? (
              <span className="bg-sunken text-fg-muted num rounded-lg px-2.5 py-1 text-xs font-medium">
                {total} văn bản
              </span>
            ) : undefined
          }
          help={`${total} văn bản phù hợp. Tra cứu theo tên, số hiệu và loại văn bản trên toàn bộ danh sách. Hiệu lực hiển thị theo phiên bản được duyệt gần nhất. Mở chi tiết để xem quan hệ sửa đổi, bổ sung và thay thế.`}
        />
        <ListToolbar className="paper [&_.list-filter-trigger]:bg-sunken! [&_.list-filter-trigger]:focus-visible:ring-fg-muted/20 mt-5 mb-5 p-3 shadow-none sm:p-4 [&_.list-filter-trigger]:rounded-lg [&_.list-filter-trigger]:border-0! [&_.list-filter-trigger]:shadow-none! [&_.list-filter-trigger]:focus-visible:ring-2">
          <ListSearchInput
            label="Tìm văn bản pháp luật"
            className="min-w-0 basis-full sm:flex-1 sm:basis-64"
            inputClassName="bg-sunken! border-0! rounded-lg! shadow-none! focus-visible:ring-2! focus-visible:ring-fg-muted/20!"
            value={q}
            onChange={(event) => {
              setQ(event.target.value)
              setPage(1)
            }}
            placeholder="Tìm theo tên hoặc số hiệu văn bản"
          />
          <ListFilter
            label="Loại văn bản"
            value={docType}
            onChange={(value) => {
              setDocType(value)
              setPage(1)
            }}
            options={[
              { value: '', label: 'Tất cả loại văn bản' },
              ...DOC_TYPES.map((value) => ({ value, label: value })),
            ]}
            className="w-full sm:w-56 [&>span:first-child]:sr-only"
          />
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              aria-label="Xóa bộ lọc"
              title="Xóa bộ lọc"
              className="text-fg-muted hover:text-accent-text hover:bg-accent-soft focus-visible:outline-accent inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <FilterX size={16} aria-hidden="true" /> Xóa bộ lọc
            </button>
          )}
        </ListToolbar>
        {sources.isFetching && !sources.isLoading && (
          <p role="status" className="sr-only">
            Đang cập nhật danh sách văn bản.
          </p>
        )}
        <section
          className="paper mt-5 overflow-x-auto shadow-none"
          aria-busy={sources.isFetching}
        >
          {sources.error ? (
            <div className="p-5">
              <EmptyState
                title="Không tải được danh sách văn bản"
                actions={
                  <button
                    type="button"
                    onClick={() => sources.refetch()}
                    className="btn btn-secondary"
                  >
                    Thử lại
                  </button>
                }
              >
                <p role="alert">{sources.error.message}</p>
              </EmptyState>
            </div>
          ) : !sources.isLoading && items.length === 0 ? (
            <div className="p-5">
              <EmptyState
                appearance="accent"
                title={
                  hasFilters
                    ? 'Không có văn bản phù hợp'
                    : 'Chưa có văn bản pháp luật'
                }
                actions={
                  hasFilters ? (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="btn btn-secondary"
                    >
                      Xóa bộ lọc
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <table className="w-full min-w-[64rem] table-fixed text-sm">
              <caption className="sr-only">
                Danh sách văn bản pháp luật, hiệu lực và quan hệ sửa đổi
              </caption>
              <colgroup>
                <col />
                <col className="w-40" />
                <col className="w-52" />
                <col className="w-48" />
                <col className="w-44" />
              </colgroup>
              <thead>
                <tr className={headCls}>
                  <th className="text-left">Văn bản</th>
                  <th className="text-left">Cơ quan ban hành</th>
                  <th className="text-left">
                    <span className="inline-flex items-center gap-1">
                      Hiệu lực{' '}
                      <HelpTip label="Về ngày hiệu lực">
                        Khoảng hiệu lực của phiên bản đã được duyệt gần nhất.
                        Khi chưa có phiên bản được duyệt, ngày hiệu lực chưa
                        được xác nhận. Màu vàng: chưa có bản đã duyệt; xanh
                        dương: chưa đến ngày hiệu lực; xanh lá: trong khoảng
                        hiệu lực; xám: đã qua ngày hết hiệu lực. Trạng thái được
                        tính theo ngày tại Việt Nam.
                      </HelpTip>
                    </span>
                  </th>
                  <th className="text-left">Quan hệ sửa đổi</th>
                  <th className="bg-sunken text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody
                className={sources.isPlaceholderData ? 'opacity-60' : undefined}
              >
                {sources.isLoading && <SkeletonRows cols={5} />}
                {items.map((source) => {
                  const links = relations(source)
                  return (
                    <tr
                      key={source.id}
                      onClick={(event) =>
                        activateTableRow(event, () =>
                          navigate(`/knowledge/legal-sources/${source.id}`)
                        )
                      }
                      className={`group ${rowCls} focus-within:bg-sunken/60 cursor-pointer`}
                    >
                      <td className="min-w-0">
                        <p
                          title={source.title}
                          className="text-fg-strong truncate leading-relaxed font-semibold"
                        >
                          {source.title}
                        </p>
                        <Link
                          to={`/knowledge/legal-sources/${source.id}`}
                          title={source.documentNumber}
                          className="text-accent-text num mt-1 block truncate underline underline-offset-4"
                        >
                          {source.documentNumber}
                        </Link>
                      </td>
                      <td
                        title={source.issuingAuthority ?? undefined}
                        className="text-fg-muted truncate"
                      >
                        {source.issuingAuthority || 'Chưa có thông tin'}
                      </td>
                      <td className="num whitespace-nowrap">
                        <StatusBadge
                          showIndicator={false}
                          status={validityStatus(source, today)}
                          className="text-xs whitespace-nowrap"
                        />
                        {source.latestEffectiveFrom && (
                          <p className="text-fg-muted mt-1.5 text-xs whitespace-nowrap">
                            {validity(source)}
                          </p>
                        )}
                      </td>
                      <td className="text-fg-muted break-words">
                        {links.length ? (
                          <div className="bg-sunken inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium">
                            <span>{links.length} quan hệ</span>
                            <HelpTip
                              label={`Quan hệ sửa đổi của ${source.documentNumber}`}
                            >
                              <ul className="space-y-2">
                                {links.map((text, index) => (
                                  <li key={`${index}-${text}`}>{text}</li>
                                ))}
                              </ul>
                            </HelpTip>
                          </div>
                        ) : (
                          'Chưa ghi nhận'
                        )}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <Link
                          to={`/knowledge/legal-sources/${source.id}`}
                          aria-label={`Xem chi tiết ${source.documentNumber}`}
                          className="text-accent-text hover:bg-accent/10 focus-visible:outline-accent rounded-control inline-flex min-h-11 items-center gap-2 px-3 font-semibold no-underline focus-visible:outline-2 focus-visible:outline-offset-2"
                        >
                          Xem chi tiết{' '}
                          <ArrowRight size={16} aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </section>
        {!sources.isLoading && !sources.error && total > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPage(1)
            }}
            label="Phân trang văn bản pháp luật"
          />
        )}
      </div>
    </KnowledgeLayout>
  )
}
