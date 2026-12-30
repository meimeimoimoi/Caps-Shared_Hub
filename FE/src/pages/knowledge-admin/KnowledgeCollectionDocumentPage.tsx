import { ListSearchInput, ListFilter } from '@/components/ui/forms/list-toolbar'
import { ArrowLeft, ArrowUpRight, CalendarDays, ChevronDown, Info, Trash2 } from 'lucide-react'
import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { collectionErrorMessage } from '@/features/knowledgeAdmin-review-approval/utils/collectionError'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { foldVietnamese, formatDate } from '@/lib/utils'
import {
  deleteCollectionDocument,
  getCollectionChunks,
  getCollectionDocuments,
  type CollectionChunk,
} from '../../features/knowledgeAdmin-review-approval/api/knowledgeApi'
import { knowledgeKeys } from '../../features/knowledgeAdmin-review-approval/api/queryKeys'
import { DeleteDocumentDialog } from '../../features/knowledgeAdmin-review-approval/components/DeleteDocumentDialog'
import {
  collectionLabel,
  ORPHAN_DELETE_DESCRIPTION,
  STORE_STATUS,
  docTypeOf,
} from '../../features/knowledgeAdmin-review-approval/constants'

// Payload labels already carry their prefix ("Điều 5", "Khoản 1", "Điểm a")
const chunkLabel = (c: CollectionChunk) =>
  [c.article, c.clause, c.point].filter(Boolean).join(', ') ||
  'Không gắn điều khoản'

function ChunkCard({ chunk, index }: { chunk: CollectionChunk; index: number }) {
  const text = chunk.textContent || 'Đoạn này chưa có nội dung văn bản.'
  const marker = /^Nội dung:[ \t]*/m.exec(text)
  const context = marker && text.slice(0, marker.index).trim()
  const body = marker ? text.slice(marker.index + marker[0].length).trim() || text : text
  const dates = [
    chunk.effectiveFrom && `Hiệu lực từ ${formatDate(chunk.effectiveFrom)}`,
    chunk.effectiveTo && `Đến ${formatDate(chunk.effectiveTo)}`,
  ].filter(Boolean).join(' · ')

  return (
    <details className="group border-border-subtle bg-paper overflow-hidden rounded-xl border">
      <summary className="hover:bg-sunken/50 focus-visible:outline-accent cursor-pointer list-none px-4 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-3">
          <span className="text-accent-text bg-accent/10 num shrink-0 rounded px-2 py-1 text-xs font-medium">
            #{chunk.chunkIndex ?? index}
          </span>
          <span className="text-fg-strong flex-1 text-sm font-semibold">{chunkLabel(chunk)}</span>
          <ChevronDown size={17} aria-hidden="true" className="text-fg-muted shrink-0 group-open:rotate-180" />
        </span>
        <span className="text-fg-muted mt-2 line-clamp-2 text-sm leading-relaxed break-words group-open:hidden">
          {body}
        </span>
      </summary>
      <div className="border-border-subtle border-t px-4 py-4 sm:px-5">
        <p className="text-fg max-w-[80ch] text-sm leading-7 break-words whitespace-pre-wrap">{body}</p>
        {dates && (
          <p className="text-fg-muted num mt-4 flex items-center gap-2 text-xs">
            <CalendarDays size={14} aria-hidden="true" /> {dates}
          </p>
        )}
        {context && (
          <details className="text-fg-muted mt-3 text-xs">
            <summary className="hover:text-accent-text cursor-pointer py-2 font-medium">Ngữ cảnh trích dẫn</summary>
            <p className="mt-1 leading-relaxed break-words whitespace-pre-wrap">{context}</p>
          </details>
        )}
      </div>
    </details>
  )
}

export default function KnowledgeCollectionDocumentPage() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const preview = params.get('preview') === '1'
  const backTo = `/knowledge/collection${preview ? '?preview=1' : ''}`
  const nav = useKnowledgeNav()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  const [search, setSearch] = useState('')
  const [article, setArticle] = useState('all')
  // Same cached list as the collection page, so the header needs no extra call
  const collection = useQuery({
    queryKey: preview
      ? [...knowledgeKeys.collection(), 'preview']
      : knowledgeKeys.collection(),
    queryFn: async ({ signal }) =>
      preview
        ? (
            await import('../../features/knowledgeAdmin-review-approval/api/fixtures')
          ).mockCollectionDocuments
        : getCollectionDocuments(signal),
    retry: false,
  })
  const chunks = useQuery({
    queryKey: preview
      ? [...knowledgeKeys.collectionChunks(id), 'preview']
      : knowledgeKeys.collectionChunks(id),
    queryFn: async ({ signal }) =>
      preview
        ? (
            await import('../../features/knowledgeAdmin-review-approval/api/fixtures')
          ).mockCollectionChunks(id)
        : getCollectionChunks(id, signal),
    retry: false,
  })
  const doc = collection.data?.find((d) => d.knowledgeDocumentId === id)
  const label = doc ? collectionLabel(doc) : id
  const articles = [
    ...new Set(
      (chunks.data ?? [])
        .map((chunk) => chunk.article)
        .filter((value): value is string => !!value)
    ),
  ]
  const query = foldVietnamese(search.trim())
  const filtered = (chunks.data ?? []).filter(
    (chunk) =>
      (article === 'all' || chunk.article === article) &&
      (!query ||
        foldVietnamese(
          `${chunkLabel(chunk)} ${chunk.textContent ?? ''}`
        ).includes(query))
  )
  const paged = usePagination(
    filtered,
    JSON.stringify([id, search, article]),
    10
  )
  const hasFilters = search.trim() !== '' || article !== 'all'
  const clearFilters = () => {
    setSearch('')
    setArticle('all')
  }

  return (
    <KnowledgeLayout
      {...nav}
      className={KNOWLEDGE_WORKSPACE_CLASS}
      section="collection"
      breadcrumb={
        <>
          <Link to={backTo}>Thu thập bằng AI</Link>{' '}
          <span aria-hidden="true">/</span>{' '}
          <span className="text-fg-strong num" aria-current="page">
            {label}
          </span>
        </>
      }
    >
      <Link
        to={backTo}
        className="text-fg-muted hover:text-fg-strong mb-3 inline-flex min-h-11 items-center gap-2 text-sm no-underline"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Về thu thập bằng AI
      </Link>
      <header className="border-border-subtle flex flex-wrap items-start justify-between gap-4 border-b pb-6">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <h1 className="text-fg-strong max-w-4xl font-sans text-2xl leading-tight font-semibold break-words sm:text-[28px]">
            {doc?.title || label}
          </h1>
          <p className="text-fg-muted num mt-2 text-sm font-medium break-words">
            {label}
          </p>
        </div>
        {doc && (
          <StatusBadge
            status={{
              label: doc.status
                ? 'Đã liên kết với kho'
                : 'Chưa liên kết với kho',
              tone: doc.status ? 'success' : 'warning',
            }}
            showIndicator={false}
          />
        )}
      </header>
      {preview && (
        <div
          role="status"
          className="text-fg-muted mt-4 flex items-start gap-2 text-sm"
        >
          <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          <p>Dữ liệu mẫu · Các đoạn nội dung chỉ minh họa giao diện.</p>
        </div>
      )}
      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section
          className="paper min-w-0 overflow-hidden shadow-none xl:flex xl:h-[38rem] xl:flex-col"
          aria-labelledby="ai-chunks-heading"
          aria-busy={chunks.isFetching}
        >
          <div className="border-border-subtle shrink-0 border-b p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="ai-chunks-heading"
                className="text-fg-strong text-lg font-semibold"
              >
                Đoạn nội dung
              </h2>
              {chunks.data && (
                <span
                  aria-live="polite"
                  className="bg-sunken text-fg-muted num rounded px-2 py-1 text-xs"
                >
                  {hasFilters ? `${filtered.length}/${chunks.data.length}` : chunks.data.length} đoạn
                  {preview ? ' minh họa' : ''}
                </span>
              )}
              <HelpTip label="Về các đoạn nội dung">
                Nội dung được chia theo vị trí trong văn bản để AI tra cứu. Tìm
                từ khóa hoặc chọn điều để thu hẹp danh sách.{' '}
                {preview && 'Dữ liệu mẫu không phải căn cứ pháp luật.'}
              </HelpTip>
            </div>
            <div
              role="search"
              aria-label="Tra cứu đoạn nội dung"
              className="mt-4 flex flex-wrap items-center gap-3"
            >
              <ListSearchInput
                label="Tìm trong nội dung văn bản"
                className="min-w-0 basis-full sm:flex-1 sm:basis-56"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm trong nội dung văn bản"
              />
              <ListFilter
                label="Chọn điều"
                value={article}
                onChange={setArticle}
                options={[
                  { value: 'all', label: 'Tất cả điều' },
                  ...articles.map((value) => ({ value, label: value })),
                ]}
                className="w-full sm:w-44 [&>span:first-child]:sr-only"
              />
              {hasFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-fg-muted hover:text-accent-text min-h-11 rounded-lg px-2 text-sm"
                >
                  Xóa bộ lọc
                </button>
              )}
            </div>
          </div>
          {chunks.isLoading ? (
            <p role="status" className="text-fg-muted p-6 text-sm">
              Đang tải đoạn nội dung…
            </p>
          ) : chunks.error ? (
            <EmptyState
              title="Không tải được đoạn nội dung"
              actions={
                <button
                  type="button"
                  onClick={() => chunks.refetch()}
                  className="btn btn-secondary"
                >
                  Thử lại
                </button>
              }
            >
              <p role="alert">{collectionErrorMessage(chunks.error)}</p>
            </EmptyState>
          ) : filtered.length === 0 ? (
            <EmptyState
              title={
                hasFilters
                  ? 'Không có đoạn nội dung phù hợp'
                  : 'Chưa có đoạn nội dung'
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
          ) : (
            <>
              <div
                key={`${id}-${search}-${article}-${paged.page}-${paged.pageSize}`}
                role="region"
                aria-label="Danh sách đoạn nội dung"
                tabIndex={0}
                className="focus-visible:outline-fg-muted min-h-0 [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:-outline-offset-2 xl:flex-1 xl:overflow-y-auto xl:overscroll-y-auto"
              >
                <ol className="bg-sunken/50 space-y-3 p-3 sm:p-4">
                  {paged.rows.map((chunk, index) => (
                    <li key={`${chunk.chunkIndex ?? 'chunk'}-${index}`}>
                      <ChunkCard chunk={chunk} index={chunks.data?.indexOf(chunk) ?? index} />
                    </li>
                  ))}
                </ol>
              </div>
              <div className="shrink-0">
                <Pagination
                  page={paged.page}
                  pageSize={paged.pageSize}
                  total={paged.total}
                  onPageChange={paged.setPage}
                  onPageSizeChange={paged.setPageSize}
                  label="Phân trang đoạn nội dung"
                />
              </div>
            </>
          )}
        </section>
        <aside className="min-w-0 space-y-5" aria-label="Thông tin dữ liệu AI">
          <section className="paper p-5 shadow-none">
            <h2 className="text-fg-strong text-lg font-semibold">
              Thông tin văn bản
            </h2>
            <dl className="border-border-subtle mt-4 grid gap-4 border-t pt-4 text-sm sm:grid-cols-2 xl:grid-cols-1">
              {[
                ['Số hiệu', label],
                [
                  'Loại văn bản',
                  doc ? docTypeOf(doc) || 'Chưa xác định' : 'Đang tải…',
                ],
                [
                  preview
                    ? 'Số đoạn thống kê (mẫu)'
                    : 'Số đoạn trong dữ liệu AI',
                  doc?.chunkCount.toLocaleString('vi-VN') ?? '—',
                ],
                [
                  preview ? 'Đoạn minh họa' : 'Đoạn đã tải',
                  chunks.data?.length.toLocaleString('vi-VN') ?? '—',
                ],
              ].map(([name, value]) => (
                <div key={name} className="min-w-0">
                  <dt className="text-fg-muted text-xs">{name}</dt>
                  <dd className="text-fg-strong num mt-1 font-medium break-words">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            {!preview && doc?.status && (
              <Link
                to={`/knowledge/documents/${id}`}
                className="text-accent-text border-border-subtle mt-4 flex min-h-11 items-center justify-between gap-2 border-t pt-3 text-sm font-medium no-underline"
              >
                {STORE_STATUS[doc.status] ?? 'Phiên bản trong kho'}
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            )}
          </section>
          {!preview && doc && !doc.status && (
            <section className="paper p-5 shadow-none">
              <h2 className="text-fg-strong text-base font-semibold">
                Quản lý dữ liệu
              </h2>
              <button
                type="button"
                onClick={() => setDeleting(true)}
                className="text-danger hover:bg-danger-soft mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium"
              >
                <Trash2 size={16} aria-hidden="true" /> Xóa khỏi dữ liệu AI
              </button>
            </section>
          )}
        </aside>
      </div>

      {deleting && !preview && (
        <DeleteDocumentDialog
          number={label}
          description={ORPHAN_DELETE_DESCRIPTION}
          onClose={() => setDeleting(false)}
          onConfirm={(reason) =>
            deleteCollectionDocument(id, reason).then(async (vectors) => {
              await qc.invalidateQueries({
                queryKey: knowledgeKeys.collection(),
              })
              navigate('/knowledge/collection', {
                state: { toast: `Đã xoá ${label} (${vectors} mục dữ liệu)` },
              })
            })
          }
        />
      )}
    </KnowledgeLayout>
  )
}
