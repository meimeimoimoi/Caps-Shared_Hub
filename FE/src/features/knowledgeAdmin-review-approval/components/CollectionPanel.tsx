import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  FilterX,
  ArrowRight,
  Clock3,
  LoaderCircle,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import { Toast } from '@/components/ui/feedback/toast'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Pagination } from '@/components/ui/navigation/pagination'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { usePagination } from '@/hooks/usePagination'
import { foldVietnamese } from '@/lib/utils'
import {
  deleteCollectionDocument,
  getCollectionDocuments,
  type CollectionDocument,
} from '../api/knowledgeApi'
import { knowledgeKeys } from '../api/queryKeys'
import {
  collectionLabel,
  ORPHAN_DELETE_DESCRIPTION,
  yearOf,
  docTypeOf,
  DOC_TYPE_ORDER,
} from '../constants'
import { collectionErrorMessage } from '../utils/collectionError'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { DeleteDocumentDialog } from './DeleteDocumentDialog'

const linkCls = 'text-accent-text underline underline-offset-4'
const filterCls = 'w-full sm:w-44 [&>span:first-child]:sr-only'
const triggerCls =
  'rounded-control bg-paper border-fg-muted/30 hover:border-fg-muted/60 text-sm font-normal'

type MetaFilter = 'all' | 'linked' | 'orphan'

/** Documents that actually have vectors in Qdrant; ai-service may be offline, so the error stays inside this panel */
export function CollectionPanel({
  query,
  onQueryChange,
}: {
  query: string
  onQueryChange: (value: string) => void
}) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<MetaFilter>('all')
  // 'all', 'none' (number without a year) or a year
  const [year, setYear] = useState('all')
  const [kind, setKind] = useState('all')
  const [deleting, setDeleting] = useState<CollectionDocument | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const collection = useQuery({
    queryKey: knowledgeKeys.collection(),
    queryFn: ({ signal }) => getCollectionDocuments(signal),
    retry: false,
  })
  const docs = collection.data
  const orphans = docs?.filter((d) => d.status === null).length
  const chunks = docs?.reduce((sum, d) => sum + d.chunkCount, 0)

  const years = [...new Set((docs ?? []).map(yearOf).filter(Boolean))]
    .sort()
    .reverse()
  const kinds = DOC_TYPE_ORDER.filter((k) =>
    (docs ?? []).some((d) => docTypeOf(d) === k)
  )
  const q = foldVietnamese(query.trim())
  const rows = (docs ?? []).filter(
    (d) =>
      (filter === 'all' || (filter === 'orphan') === (d.status === null)) &&
      (year === 'all' || yearOf(d) === (year === 'none' ? '' : year)) &&
      (kind === 'all' || docTypeOf(d) === kind) &&
      (!q ||
        foldVietnamese(d.title ?? '').includes(q) ||
        foldVietnamese(collectionLabel(d)).includes(q))
  )

  const sorting = useTableSort(rows, {
    title: (document) => document.title,
    chunks: (document) => document.chunkCount,
    status: (document) => document.status,
  })
  const paged = usePagination(
    sorting.rows,
    JSON.stringify([query.trim(), filter, year, kind, sorting.sort])
  )
  const hasFilters = Boolean(
    query.trim() || filter !== 'all' || year !== 'all' || kind !== 'all'
  )
  const clearFilters = () => {
    onQueryChange('')
    setFilter('all')
    setYear('all')
    setKind('all')
  }

  return (
    <>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p
          role="status"
          aria-live="polite"
          className="text-fg-muted flex items-center gap-2 text-sm"
        >
          {collection.isFetching ? (
            <LoaderCircle
              size={15}
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <Clock3 size={15} aria-hidden="true" />
          )}
          {collection.fetchStatus === 'paused'
            ? 'Đang chờ kết nối mạng…'
            : collection.isFetching
              ? docs
                ? 'Đang cập nhật dữ liệu AI…'
                : 'Đang tải dữ liệu AI từ máy chủ…'
              : collection.error && !docs
                ? docs
                  ? 'Chưa cập nhật được · đang hiển thị dữ liệu đã tải'
                  : 'Dữ liệu AI tạm thời chưa khả dụng'
                : collection.dataUpdatedAt
                  ? `Cập nhật lúc ${new Date(collection.dataUpdatedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}`
                  : ''}
        </p>
        <button
          type="button"
          onClick={() => collection.refetch()}
          disabled={
            collection.isFetching || collection.fetchStatus === 'paused'
          }
          className="btn btn-secondary"
        >
          <RefreshCw
            size={16}
            aria-hidden="true"
            className={
              collection.isFetching
                ? 'animate-spin motion-reduce:animate-none'
                : undefined
            }
          />
          {collection.isFetching ? 'Đang tải…' : 'Làm mới'}
        </button>
      </div>
      {docs && collection.error && (
        <p
          role="alert"
          className="bg-warning-soft text-warning rounded-control mt-3 px-4 py-3 text-sm"
        >
          Không thể lấy dữ liệu mới. Danh sách bên dưới thuộc lần tải thành công
          trước đó.
        </p>
      )}
      <dl className="paper divide-border-subtle mt-6 grid divide-y shadow-none sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {[
          {
            label: 'Văn bản',
            value: docs?.length,
            help: 'Số văn bản có dữ liệu trong kho tra cứu AI.',
          },
          {
            label: 'Đoạn nội dung',
            value: chunks,
            help: 'Tổng số đoạn nội dung AI có thể truy xuất từ các văn bản.',
          },
          {
            label: 'Chưa liên kết với kho',
            value: orphans,
            help: 'Dữ liệu tra cứu chưa có bản ghi phiên bản tương ứng trong kho văn bản.',
          },
        ].map((stat) => (
          <div key={stat.label} className="p-4 md:p-5">
            <dt className="text-fg-muted flex items-center gap-1 text-sm">
              {stat.label}
              <HelpTip label={`Về ${stat.label.toLowerCase()}`}>
                {stat.help}
              </HelpTip>
            </dt>
            <dd
              className="text-fg-strong num mt-2 text-2xl font-semibold"
              aria-busy={collection.isFetching}
            >
              {collection.isLoading ? (
                <span
                  className="bg-sunken block h-7 w-16 animate-pulse rounded motion-reduce:animate-none"
                  aria-label="Đang tải số liệu"
                />
              ) : collection.error && !docs ? (
                '—'
              ) : (
                stat.value?.toLocaleString('vi-VN')
              )}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="relative min-w-60 flex-1">
          <span className="sr-only">Tìm văn bản trong dữ liệu AI</span>
          <Search
            size={18}
            aria-hidden="true"
            className="text-fg-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Tìm theo tên hoặc số hiệu văn bản"
            className="border-fg-muted/30 hover:border-fg-muted/60 focus:border-accent rounded-control bg-paper focus-visible:ring-accent/20 h-11 w-full border pr-3 pl-10 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
          />
        </label>
        <CustomSelect
          label="Liên kết với kho"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Tất cả liên kết' },
            { value: 'linked', label: 'Đã liên kết với kho' },
            { value: 'orphan', label: 'Chưa liên kết với kho' },
          ]}
          className="w-full sm:w-52 [&>span:first-child]:sr-only"
          triggerClassName={triggerCls}
        />
        <CustomSelect
          label="Năm văn bản"
          value={year}
          onChange={setYear}
          options={[
            { value: 'all', label: 'Tất cả năm' },
            ...years.map((value) => ({ value, label: value })),
            { value: 'none', label: 'Không rõ năm' },
          ]}
          className={filterCls}
          triggerClassName={triggerCls}
        />
        <CustomSelect
          label="Loại văn bản"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'all', label: 'Tất cả loại' },
            ...kinds.map((value) => ({ value, label: value })),
          ]}
          className={filterCls}
          triggerClassName={triggerCls}
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            aria-label="Xóa bộ lọc"
            title="Xóa bộ lọc"
            className="text-fg-muted hover:text-accent-text hover:bg-accent-soft focus-visible:outline-accent rounded-control inline-flex size-11 shrink-0 items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <FilterX size={19} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="mt-5 flex items-center gap-2">
        <h2 className="text-h2">Văn bản trong dữ liệu AI</h2>
        <HelpTip label="Về danh sách dữ liệu AI">
          {docs
            ? `${rows.length} văn bản phù hợp.`
            : 'Số lượng văn bản chỉ hiển thị khi tải dữ liệu thành công.'}{' '}
          Tìm kiếm và bộ lọc áp dụng cho toàn bộ danh sách trước khi phân trang.
          Văn bản chưa liên kết với kho có thể được xóa khỏi dữ liệu tra cứu;
          văn bản đã liên kết được quản lý tại phiên bản trong kho.
        </HelpTip>
      </div>
      <section
        className="paper mt-4 overflow-x-auto shadow-none"
        aria-busy={collection.isFetching}
      >
        {collection.error && !docs ? (
          <div className="p-5 [&>[role=alert]]:max-w-none">
            <EmptyState
              appearance="accent"
              tone="error"
              title="Chưa thể tải dữ liệu tra cứu AI"
              actions={
                <button
                  type="button"
                  onClick={() => collection.refetch()}
                  disabled={
                    collection.isFetching || collection.fetchStatus === 'paused'
                  }
                  className="btn btn-primary"
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  Thử lại
                </button>
              }
            >
              {collectionErrorMessage(collection.error)}
            </EmptyState>
          </div>
        ) : !collection.isLoading && rows.length === 0 ? (
          <div className="p-5">
            <EmptyState
              appearance="accent"
              title={
                hasFilters
                  ? 'Không có văn bản phù hợp'
                  : 'Chưa có dữ liệu văn bản cho AI'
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
                ) : (
                  <Link
                    to="/knowledge/documents"
                    className="btn btn-secondary no-underline"
                  >
                    Về phiên bản trong kho
                  </Link>
                )
              }
            />
          </div>
        ) : (
          <table className="w-full min-w-200 table-fixed text-sm">
            <colgroup>
              <col />
              <col className="w-28" />
              <col className="w-48" />
              <col className="w-56" />
            </colgroup>
            <thead className="bg-sunken text-fg-muted">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                <SortableTh column="title" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Văn bản</SortableTh>
                <SortableTh column="chunks" sort={sorting.sort} onSort={sorting.onSort} className="text-right">Số đoạn</SortableTh>
                <SortableTh column="status" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Liên kết với kho</SortableTh>
                <th className="bg-sunken sticky right-0 z-10 text-right">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody>
              {collection.isLoading && <SkeletonRows cols={4} />}
              {paged.rows.map((d) => (
                <tr
                  key={d.knowledgeDocumentId}
                  onClick={(event) =>
                    activateTableRow(event, () =>
                      navigate(`/knowledge/collection/${d.knowledgeDocumentId}`)
                    )
                  }
                  className="group border-border-subtle hover:bg-sunken/60 focus-within:bg-sunken/60 cursor-pointer border-t transition-colors [&>td]:px-4 [&>td]:py-4"
                >
                  <td className="break-words">
                    <div className="text-fg-strong leading-relaxed font-semibold">
                      {d.title || 'Văn bản chưa có tên'}
                    </div>
                    <Link
                      to={`/knowledge/collection/${d.knowledgeDocumentId}`}
                      className={`${linkCls} mt-1 inline-block`}
                    >
                      {collectionLabel(d)}
                    </Link>
                  </td>
                  <td className="num text-right">
                    {d.chunkCount.toLocaleString('vi-VN')}
                  </td>
                  <td>
                    <StatusBadge
                      status={
                        d.status === null
                          ? { label: 'Chưa liên kết', tone: 'warning' }
                          : { label: 'Đã liên kết', tone: 'success' }
                      }
                      className="text-xs"
                    />
                  </td>
                  <td className="bg-paper sticky right-0 z-10 text-right whitespace-nowrap transition-colors group-focus-within:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))] group-hover:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))]">
                    <Link
                      to={`/knowledge/collection/${d.knowledgeDocumentId}`}
                      aria-label={`Xem chi tiết ${collectionLabel(d)}`}
                      className="text-accent-text hover:bg-accent/10 focus-visible:outline-accent rounded-control inline-flex min-h-11 items-center gap-2 px-3 font-semibold no-underline focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      Xem chi tiết <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                    {!d.status && (
                      <button
                        type="button"
                        onClick={() => setDeleting(d)}
                        aria-label={`Xóa ${collectionLabel(d)}`}
                        className="text-fg-muted hover:text-danger hover:bg-danger/10 focus-visible:outline-accent rounded-control inline-flex size-11 items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {!collection.isLoading && docs && rows.length > 0 && (
        <Pagination
          page={paged.page}
          pageSize={paged.pageSize}
          total={paged.total}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          label="Phân trang dữ liệu AI"
        />
      )}

      {deleting && (
        <DeleteDocumentDialog
          number={collectionLabel(deleting)}
          description={ORPHAN_DELETE_DESCRIPTION}
          onClose={() => setDeleting(null)}
          onConfirm={(reason) =>
            deleteCollectionDocument(deleting.knowledgeDocumentId, reason).then(
              async (vectors) => {
                setDeleting(null)
                setToast(
                  `Đã xoá ${collectionLabel(deleting)} (${vectors} mục dữ liệu)`
                )
                await qc.invalidateQueries({
                  queryKey: knowledgeKeys.collection(),
                })
              }
            )
          }
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </>
  )
}
