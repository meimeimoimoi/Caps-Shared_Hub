import { ListSearchInput, ListFilter } from '@/components/ui/forms/list-toolbar'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  FilterX,
  ArrowRight,
  Clock3,
  LoaderCircle,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { Toast } from '@/components/ui/feedback/toast'
import { EmptyState } from '@/components/ui/feedback/empty-state'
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
const filterCls = 'w-full sm:w-40 [&>span:first-child]:sr-only'


type MetaFilter = 'all' | 'linked' | 'orphan'

/** Documents that actually have vectors in Qdrant; ai-service may be offline, so the error stays inside this panel */
export function CollectionPanel({
  query,
  onQueryChange,
}: {
  query: string
  onQueryChange: (value: string) => void
}) {
  const [previewDocs, setPreviewDocs] = useState<CollectionDocument[] | null>(
    null
  )
  const [params, setParams] = useSearchParams()
  const previewRequested = params.get('preview') === '1'
  const preview = previewRequested || previewDocs !== null
  useEffect(() => {
    if (!previewRequested) return
    let active = true
    import('../api/fixtures').then((fixtures) => {
      if (active) setPreviewDocs(fixtures.mockCollectionDocuments)
    })
    return () => {
      active = false
    }
  }, [previewRequested])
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
    enabled: !preview,
  })
  const docs = preview ? (previewDocs ?? undefined) : collection.data
  const isLoading = preview ? !previewDocs : collection.isLoading
  const isFetching = !preview && collection.isFetching
  const error = preview ? null : collection.error
  const autoOpen = params.get('autoOpen') === '1'
  const urlQuery = params.get('q')?.trim() ?? ''

  useEffect(() => {
    if (!autoOpen || !docs) return
    const target = urlQuery.toLowerCase()
    const matches = target
      ? docs.filter(
          (d) => (d.documentNumber ?? '').trim().toLowerCase() === target
        )
      : []
    if (matches.length === 1) {
      const forward = new URLSearchParams()
      if (preview) forward.set('preview', '1')
      const article = params.get('article')
      if (article) forward.set('article', article)
      const fromReport = params.get('fromReport')
      if (fromReport) forward.set('fromReport', fromReport)
      const qs = forward.toString()
      navigate(
        `/knowledge/collection/${matches[0].knowledgeDocumentId}${qs ? `?${qs}` : ''}`,
        { replace: true }
      )
    } else {
      const next = new URLSearchParams(params)
      next.delete('autoOpen')
      setParams(next, { replace: true })
    }
  }, [autoOpen, docs, urlQuery, preview, params, setParams, navigate])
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
    number: (document) => collectionLabel(document),
    kind: (document) => docTypeOf(document),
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
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p
          role="status"
          aria-live="polite"
          className="text-fg-muted flex items-center gap-2 text-sm"
        >
          {isFetching ? (
            <LoaderCircle
              size={15}
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <Clock3 size={15} aria-hidden="true" />
          )}
          {preview
            ? 'Dữ liệu mẫu · Chỉ dùng để xem giao diện'
            : collection.fetchStatus === 'paused'
              ? 'Đang chờ kết nối mạng…'
              : isFetching
                ? docs
                  ? 'Đang cập nhật dữ liệu AI…'
                  : 'Đang tải dữ liệu AI từ máy chủ…'
                : error && !docs
                  ? docs
                    ? 'Chưa cập nhật được · đang hiển thị dữ liệu đã tải'
                    : 'Dữ liệu AI tạm thời chưa khả dụng'
                  : collection.dataUpdatedAt
                    ? `Cập nhật lúc ${new Date(collection.dataUpdatedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}`
                    : ''}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-secondary h-10! rounded-lg text-sm shadow-none"
            onClick={async () => {
              clearFilters()
              const next = new URLSearchParams(params)
              if (preview) {
                setPreviewDocs(null)
                next.delete('preview')
              } else {
                next.set('preview', '1')
                setPreviewDocs(
                  (await import('../api/fixtures')).mockCollectionDocuments
                )
              }
              setParams(next, { replace: true })
            }}
          >
            {preview ? 'Về dữ liệu thật' : 'Xem dữ liệu mẫu'}
          </button>
          {!preview && (
            <button
              type="button"
              onClick={() => collection.refetch()}
              disabled={isFetching || collection.fetchStatus === 'paused'}
              className="btn btn-secondary h-10! rounded-lg text-sm shadow-none"
            >
              <RefreshCw
                size={16}
                aria-hidden="true"
                className={
                  isFetching
                    ? 'animate-spin motion-reduce:animate-none'
                    : undefined
                }
              />
              {isFetching ? 'Đang tải…' : 'Làm mới'}
            </button>
          )}
        </div>
      </div>
      {docs && error && (
        <p
          role="alert"
          className="bg-warning-soft text-warning rounded-control mt-3 px-4 py-3 text-sm"
        >
          Không thể lấy dữ liệu mới. Danh sách bên dưới thuộc lần tải thành công
          trước đó.
        </p>
      )}
      <dl className="mt-5 grid gap-4 sm:grid-cols-3">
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
          <div key={stat.label} className="paper p-4 shadow-none md:p-5">
            <dt className="text-fg-muted flex items-center justify-between gap-2 text-xs font-medium">
              {stat.label}
              <HelpTip label={`Về ${stat.label.toLowerCase()}`}>
                {stat.help}
              </HelpTip>
            </dt>
            <dd
              className={`num mt-3 text-2xl leading-none font-semibold ${stat.label === 'Chưa liên kết với kho' && (orphans ?? 0) > 0 ? 'text-warning' : 'text-fg-strong'}`}
              aria-busy={isFetching}
            >
              {isLoading ? (
                <span
                  className="bg-sunken block h-7 w-16 animate-pulse rounded motion-reduce:animate-none"
                  aria-label="Đang tải số liệu"
                />
              ) : error && !docs ? (
                '—'
              ) : (
                stat.value?.toLocaleString('vi-VN')
              )}
            </dd>
          </div>
        ))}
      </dl>
      <div
        role="search"
        aria-label="Tìm và lọc văn bản AI"
        className="mt-5 flex flex-wrap items-center gap-3"
      >
        <ListSearchInput label="Tìm văn bản trong dữ liệu AI" className="min-w-0 basis-full sm:flex-1 sm:basis-64"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Tìm theo tên hoặc số hiệu văn bản"
           />
        <ListFilter
          label="Liên kết với kho"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'Tất cả liên kết' },
            { value: 'linked', label: 'Đã liên kết với kho' },
            { value: 'orphan', label: 'Chưa liên kết với kho' },
          ]}
          className="w-full sm:w-52 [&>span:first-child]:sr-only"
        />
        <ListFilter
          label="Năm văn bản"
          value={year}
          onChange={setYear}
          options={[
            { value: 'all', label: 'Tất cả năm' },
            ...years.map((value) => ({ value, label: value })),
            { value: 'none', label: 'Không rõ năm' },
          ]}
          className={filterCls}
        />
        <ListFilter
          label="Loại văn bản"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'all', label: 'Tất cả loại' },
            ...kinds.map((value) => ({ value, label: value })),
          ]}
          className={filterCls}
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
      </div>
      <div className="mt-5 flex items-center gap-2">
        <h2 className="text-fg-strong font-sans text-lg font-semibold">
          Văn bản trong dữ liệu AI
        </h2>
        {docs && (
          <span
            className="bg-sunken text-fg-muted num rounded px-2 py-1 text-xs font-medium"
            aria-live="polite"
          >
            {rows.length} văn bản
          </span>
        )}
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
        aria-busy={isFetching}
      >
        {error && !docs ? (
          <div className="p-5 [&>[role=alert]]:max-w-none">
            <EmptyState
              appearance="accent"
              tone="error"
              title="Chưa thể tải dữ liệu tra cứu AI"
              actions={
                <button
                  type="button"
                  onClick={() => collection.refetch()}
                  disabled={isFetching || collection.fetchStatus === 'paused'}
                  className="btn btn-primary"
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  Thử lại
                </button>
              }
            >
              {collectionErrorMessage(error)}
            </EmptyState>
          </div>
        ) : !isLoading && rows.length === 0 ? (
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
          <table className="w-full min-w-[68rem] table-fixed text-sm">
            <colgroup>
              <col className="w-[28%]" />
              <col className="w-[18%]" />
              <col className="w-[12%]" />
              <col className="w-[8%]" />
              <col className="w-[14%]" />
              <col className="w-[20%]" />
            </colgroup>
            <thead className="bg-sunken text-fg-muted">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                <SortableTh
                  column="title"
                  sort={sorting.sort}
                  onSort={sorting.onSort}
                  className="text-left"
                >
                  Văn bản
                </SortableTh>
                <SortableTh
                  column="number"
                  sort={sorting.sort}
                  onSort={sorting.onSort}
                  className="text-left"
                >
                  Số hiệu
                </SortableTh>
                <SortableTh
                  column="kind"
                  sort={sorting.sort}
                  onSort={sorting.onSort}
                  className="text-left"
                >
                  Loại văn bản
                </SortableTh>
                <SortableTh
                  column="chunks"
                  sort={sorting.sort}
                  onSort={sorting.onSort}
                  className="text-right"
                >
                  Số đoạn
                </SortableTh>
                <SortableTh
                  column="status"
                  sort={sorting.sort}
                  onSort={sorting.onSort}
                  className="text-left"
                >
                  Liên kết với kho
                </SortableTh>
                <th className="bg-sunken sticky right-0 z-10 text-right">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <SkeletonRows cols={6} />}
              {paged.rows.map((d) => (
                <tr
                  key={d.knowledgeDocumentId}
                  onClick={(event) =>
                    activateTableRow(event, () =>
                      navigate(
                        `/knowledge/collection/${d.knowledgeDocumentId}${preview ? '?preview=1' : ''}`
                      )
                    )
                  }
                  className="group border-border-subtle hover:bg-sunken/60 focus-within:bg-sunken/60 cursor-pointer border-t transition-colors [&>td]:px-4 [&>td]:py-4"
                >
                  <td className="min-w-0">
                    <div
                      title={d.title || 'Văn bản chưa có tên'}
                      className="text-fg-strong truncate leading-relaxed font-semibold"
                    >
                      {d.title || 'Văn bản chưa có tên'}
                    </div>
                  </td>
                  <td className="min-w-0">
                    <Link
                      to={`/knowledge/collection/${d.knowledgeDocumentId}${preview ? '?preview=1' : ''}`}
                      className={`${linkCls} block truncate`}
                      title={collectionLabel(d)}
                    >
                      {collectionLabel(d)}
                    </Link>
                  </td>
                  <td className="text-fg-muted truncate" title={docTypeOf(d)}>
                    {docTypeOf(d) || 'Chưa xác định'}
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
                      to={`/knowledge/collection/${d.knowledgeDocumentId}${preview ? '?preview=1' : ''}`}
                      aria-label={`Xem chi tiết ${collectionLabel(d)}`}
                      className="text-accent-text hover:bg-accent/10 focus-visible:outline-accent rounded-control inline-flex min-h-11 items-center gap-2 px-3 font-semibold no-underline focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      Xem chi tiết <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                    {!preview && !d.status && (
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
      {!isLoading && docs && rows.length > 0 && (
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
