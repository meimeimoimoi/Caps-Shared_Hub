import {
  queryOptions,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  ArrowUpRight,
  Download,
  ListChecks,
  LoaderCircle,
  Search,
} from 'lucide-react'
import { useState } from 'react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Modal } from '@/components/ui/feedback/modal'
import { Pagination } from '@/components/ui/navigation/pagination'
import { sourcesKeys } from '../api/queryKeys'
import { crawlVbplSelection, searchVbpl } from '../api/sourcesApi'
import type { VbplTitle } from '../types'

const scopeBadge = {
  DIRECT: { label: 'Đúng chủ đề TNDN', tone: 'success' },
  RELATED: { label: 'Có liên quan', tone: 'warning' },
  OUT_OF_SCOPE: { label: 'Ngoài phạm vi', tone: 'neutral' },
} as const

const selectionLimit = 50
const cacheTime = 15 * 60_000

function isSelectable(item: VbplTitle) {
  return item.scope === 'DIRECT' || item.scope === 'RELATED'
}

function vbplPage(keyword: string, page: number) {
  return queryOptions({
    queryKey: sourcesKeys.search(keyword, page),
    queryFn: ({ signal }) => searchVbpl(keyword, page, signal),
    enabled: !!keyword,
    retry: false,
    staleTime: cacheTime,
    gcTime: cacheTime,
    refetchOnWindowFocus: false,
  })
}

export function VbplSearchDialog({
  selected,
  onSelect,
  onStarted,
  onClose,
}: {
  selected: VbplTitle[]
  onSelect: (items: VbplTitle[]) => void
  onStarted: (id: string) => void
  onClose: () => void
}) {
  const client = useQueryClient()
  const crawl = useMutation({
    mutationFn: crawlVbplSelection,
    retry: false,
    onSuccess: (job) => {
      client.setQueryData(sourcesKeys.run(job.id), job)
      void client.invalidateQueries({ queryKey: sourcesKeys.overview })
      onStarted(job.id)
    },
  })
  const [input, setInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [ahead, setAhead] = useState(1)
  const [selectableOnly, setSelectableOnly] = useState(false)
  const [review, setReview] = useState(selected.length > 0)
  const search = useQuery(vbplPage(keyword, page))
  const lastPage = search.isSuccess
    ? Math.ceil(search.data.total / search.data.pageSize)
    : 0
  // Observe only the pages ahead so obsolete requests abort on navigation.
  useQueries({
    queries: Array.from(
      { length: Math.max(0, Math.min(ahead, lastPage - page)) },
      (_, index) => vbplPage(keyword, page + index + 1)
    ),
  })
  const changePage = (target: number) => {
    const step = target - page
    setAhead(step > 0 ? Math.min(lastPage - target, Math.max(ahead, step)) : 1)
    setPage(target)
  }
  const submit = () => {
    const term = input.trim()
    if (!term || crawl.isPending) return
    setReview(false)
    setPage(1)
    setAhead(1)
    setKeyword(term)
    if (term === keyword && page === 1 && search.isStale && !search.isFetching)
      void search.refetch()
  }
  const results = search.data?.items ?? []
  const items = review
    ? selected
    : selectableOnly
      ? results.filter(isSelectable)
      : results
  const selectedIds = new Set(selected.map((item) => item.id))

  return (
    <Modal
      size="xl"
      title="Tìm kiếm và nạp từ VBPL"
      onSubmit={submit}
      onClose={onClose}
      preventClose={crawl.isPending}
      footer={
        <>
          {crawl.isError && (
            <p role="alert" className="text-danger w-full text-sm">
              {crawl.error.message}
            </p>
          )}
          {selected.some((item) => item.scope === 'RELATED') && (
            <p role="status" className="text-warning w-full text-sm">
              Có văn bản liên quan gián tiếp. Hệ thống sẽ kiểm tra toàn văn và
              bỏ qua văn bản ngoài phạm vi thuế TNDN.
            </p>
          )}
          {selected.length >= selectionLimit && (
            <p role="status" className="text-fg-muted w-full text-sm">
              Đã chọn tối đa {selectionLimit} văn bản cho một lượt thu thập.
            </p>
          )}
          <button
            type="button"
            className="btn btn-secondary text-sm"
            aria-pressed={review}
            disabled={!review && !selected.length}
            onClick={() => setReview(!review)}
          >
            <ListChecks size={16} aria-hidden="true" />
            {review
              ? 'Quay lại tìm kiếm'
              : 'Xem đã chọn (' + selected.length + ')'}
          </button>
          <button
            type="button"
            className="btn btn-primary text-sm"
            disabled={!selected.length || crawl.isPending}
            onClick={() => crawl.mutate([...selectedIds])}
          >
            {crawl.isPending ? (
              <LoaderCircle
                className="animate-spin"
                size={16}
                aria-hidden="true"
              />
            ) : (
              <Download size={16} aria-hidden="true" />
            )}
            {crawl.isPending ? 'Đang gửi yêu cầu…' : 'Cào và đưa vào hàng chờ'}
          </button>
        </>
      }
    >
      <div className="mt-4 flex gap-2">
        <input
          type="search"
          aria-label="Từ khóa hoặc số hiệu văn bản"
          placeholder="Nhập từ khóa hoặc số hiệu văn bản"
          autoFocus
          disabled={crawl.isPending}
          maxLength={200}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          className="border-border-control rounded-control shadow-control bg-paper h-control min-w-0 flex-1 border px-3 text-base"
        />
        <button
          type="submit"
          className="btn btn-primary shrink-0"
          aria-label="Tìm kiếm"
          disabled={
            crawl.isPending ||
            !input.trim() ||
            (input.trim() === keyword && search.isFetching)
          }
        >
          <Search size={16} aria-hidden="true" />
          <span className="hidden sm:inline">Tìm kiếm</span>
        </button>
      </div>
      <div className="mt-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {review ? (
            <p role="status" className="font-semibold">
              Đã chọn {selected.length} văn bản
            </p>
          ) : search.isFetching ? (
            <p
              role="status"
              className="text-fg-muted flex items-center gap-2 py-6"
            >
              <LoaderCircle
                className="animate-spin"
                size={16}
                aria-hidden="true"
              />
              Đang tìm trên VBPL…
            </p>
          ) : search.isError ? (
            <p role="alert" className="text-danger py-4">
              {search.error.message}
            </p>
          ) : search.data ? (
            <p role="status" className="text-fg-muted">
              {search.data.total
                ? search.data.total.toLocaleString('vi-VN') + ' kết quả cho'
                : 'Không tìm thấy văn bản cho'}{' '}
              “{keyword}”
            </p>
          ) : null}
          {!review &&
            search.isSuccess &&
            !search.isFetching &&
            search.data.total > 0 && (
              <div
                role="group"
                aria-label="Lọc kết quả trên trang này"
                className="flex flex-wrap items-center gap-2"
              >
                <span className="text-fg-muted text-xs">Lọc trang này</span>
                <div className="border-border-subtle bg-sunken inline-flex rounded-lg border p-0.5">
                  {[false, true].map((onlySelectable) => (
                    <button
                      type="button"
                      key={String(onlySelectable)}
                      aria-pressed={selectableOnly === onlySelectable}
                      onClick={() => setSelectableOnly(onlySelectable)}
                      className="text-fg-muted hover:text-fg-strong aria-pressed:bg-paper aria-pressed:text-fg-strong aria-pressed:shadow-control min-h-8 rounded-md px-3 text-xs font-semibold"
                    >
                      {onlySelectable ? 'Có thể chọn' : 'Tất cả'}
                    </button>
                  ))}
                </div>
              </div>
            )}
        </div>
        {!review &&
          search.isSuccess &&
          !search.isFetching &&
          selectableOnly &&
          results.length > 0 &&
          items.length === 0 && (
            <p
              role="status"
              className="bg-sunken text-fg-muted mt-3 rounded-lg px-4 py-6 text-center"
            >
              Trang này không có văn bản có thể chọn.
            </p>
          )}
        {items.length > 0 &&
          (review || (search.isSuccess && !search.isFetching)) && (
            <ul
              className="divide-border-subtle border-border-subtle mt-3 max-h-[48dvh] divide-y overflow-y-auto overscroll-contain rounded-lg border"
              key={review ? 'selected' : keyword + ':' + page}
            >
              {items.map((item) => (
                <li
                  key={item.id}
                  data-selected={selectedIds.has(item.id)}
                  className="hover:bg-sunken data-[selected=true]:bg-accent-soft/50 grid grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-x-1 px-2 py-1.5 sm:grid-cols-[2.75rem_minmax(0,1fr)_9rem] sm:gap-x-3 sm:pr-4"
                >
                  <label className="flex size-11 items-center justify-center">
                    <input
                      type="checkbox"
                      className="accent-accent size-4 cursor-pointer disabled:cursor-not-allowed"
                      aria-label={'Chọn ' + item.title}
                      aria-describedby={'vbpl-scope-' + item.id}
                      checked={selectedIds.has(item.id)}
                      disabled={
                        crawl.isPending ||
                        !isSelectable(item) ||
                        (selected.length >= selectionLimit &&
                          !selectedIds.has(item.id))
                      }
                      onChange={(event) =>
                        onSelect(
                          event.target.checked
                            ? [...selected, item]
                            : selected.filter((row) => row.id !== item.id)
                        )
                      }
                    />
                  </label>
                  <a
                    href={
                      'https://vbpl.vn/van-ban/chi-tiet/' +
                      encodeURIComponent(item.id)
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`hover:text-accent flex min-w-0 items-start justify-between gap-2 py-2.5 leading-6 hover:underline ${isSelectable(item) ? 'text-fg-strong' : 'text-fg-muted'}`}
                  >
                    <span className="min-w-0 break-words">{item.title}</span>
                    <ArrowUpRight
                      size={16}
                      className="text-fg-muted mt-1 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="sr-only">
                      Mở bản gốc trên VBPL trong thẻ mới
                    </span>
                  </a>
                  <span
                    id={'vbpl-scope-' + item.id}
                    className="col-start-2 mb-1 sm:col-start-3 sm:mt-2.5 sm:mb-0"
                  >
                    <StatusBadge
                      status={
                        scopeBadge[item.scope] ?? {
                          label: 'Chưa phân loại',
                          tone: 'neutral',
                        }
                      }
                      className="text-xs"
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
        {!review &&
          search.isSuccess &&
          !search.isFetching &&
          search.data.total > search.data.pageSize && (
            <Pagination
              page={page}
              pageSize={search.data.pageSize}
              total={search.data.total}
              onPageChange={changePage}
              siblingCount={2}
            />
          )}
      </div>
    </Modal>
  )
}
