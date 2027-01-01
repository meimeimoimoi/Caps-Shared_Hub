import { Toast } from '@/components/ui/feedback/toast'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useSortState } from '@/hooks/useTableSort'
import { sortRows } from '@/lib/table-sort'
import { RowAction } from '@/components/ui/actions/row-action'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { ListFilter, ListSearchInput, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { Pagination } from '@/components/ui/navigation/pagination'
import { DEFAULT_PAGE_SIZE, paginate } from '@/lib/pagination'
import { AdminLoadError, EmptyState } from '@/components/ui/feedback/empty-state'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { IdentityQueue } from './IdentityQueue'
import { ClosureQueue } from './ClosureQueue'
import { ErasureReview } from './ErasureReview'
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { readOperations, runSweep, readTelemetry } from '../api/policy'

const names: Record<string, string> = {
  'missing-appeal-anchor': 'Chờ xác nhận hết hạn khiếu nại',
  'secondary-review': 'Đến hạn rà soát tài liệu phụ',
  'working-review': 'Đến hạn rà soát bản làm việc',
  'official-review': 'Đến hạn rà soát hồ sơ chính thức',
  'evidence-review': 'Đến hạn rà soát chứng cứ',
  'missing-archive-anchor': 'Chưa xác nhận mốc đóng hoặc quyết toán',
  'archive-sealed': 'Đã lưu bản chính thức chỉ đọc',
  'archive-review': 'Cần kiểm tra bản lưu chính thức',
  'archive-warning': 'Sắp hết quyền tải hồ sơ',
  'working-warning': 'Sắp hết hạn bản làm việc',
  'chat-erased': 'Đã dọn hội thoại',
  'draft-erased': 'Đã dọn bản nháp',
  'draft-pending': 'Đang chờ xác nhận tệp',
  'draft-final-warning': 'Đã ghi nhắc hạn bản nháp lần cuối',
  'draft-warning': 'Đã ghi nhắc hạn bản nháp',
  'chat-warning': 'Đã ghi nhắc hạn Chatbox',
  'shared-reference': 'Tệp còn nơi sử dụng',
  'classification-required': 'Cần xác minh phân loại',
  'retention-start': 'Đã ghi ngày hiệu lực',
  'retention-start-mismatch': 'Cấu hình khác ngày hiệu lực đã ghi',
  'sweep-failed': 'Lượt dọn gặp lỗi',
  sweep: 'Đã chạy tác vụ dọn',
}
const date = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })

function RequestTime({ value }: { value: string }) {
  const timestamp = new Date(value)
  const timeZone = 'Asia/Ho_Chi_Minh'
  return <time dateTime={value} className="block whitespace-nowrap tabular-nums" title="Giờ Việt Nam (UTC+7)">
    {timestamp.toLocaleDateString('vi-VN', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' })}
    <span className="text-fg-muted mt-0.5 block text-xs">{timestamp.toLocaleTimeString('vi-VN', { timeZone })}</span>
  </time>
}

export function PrivacyOperations({ queue, canOperate, actor }: {
  queue: boolean; canOperate: boolean; actor: string
}) {
  const user = useAuthStore(s => s.user)
  const session = useAuthStore(s => s.sessionScope)
  const result = useQuery({
    queryKey: ['private', 'privacy-operations', actor, session, 'document-titles'], gcTime: 0,
    queryFn: ({ signal }) => readOperations(signal), refetchInterval: queue ? false : 30000, retry: false,
  })
  const sweep = useMutation({ mutationFn: runSweep, onSettled: () => { void result.refetch() } })
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(DEFAULT_PAGE_SIZE)
  const ordering = useSortState({ key: '', direction: 'asc' })
  const onSort = (key: string) => {
    ordering.onSort(key)
    setPage(1)
  }
  if (result.isError) return <div className="bg-paper border-border-subtle rounded-2xl border py-4">
    <AdminLoadError title={queue ? 'Không tải được yêu cầu xóa' : 'Không tải được dữ liệu vận hành'} busy={result.isFetching} retry={() => void result.refetch()} />
  </div>
  if (!result.data) return <p>Đang tải…</p>
  const { requests, events, schedule } = result.data
  const selected = requests.find(item => item.id === selectedId)
  const canReview = hasAnyPermission(user, [Permission.DisputeResolve])
  const statuses = {
    processing: { label: 'Đang xử lý', tone: 'info' },
    manual: { label: 'Lỗi xử lý', tone: 'danger' },
    held: { label: 'Tạm dừng do lệnh giữ', tone: 'warning' },
    retained: { label: 'Phải lưu theo quy định', tone: 'warning' },
    waiting: { label: 'Đã xóa trong hồ sơ', tone: 'success' },
    done: { label: 'Đã hoàn tất', tone: 'success' },
  } as const
  const statusOf = (item: typeof requests[number]) => item.held ? 'held' : item.manual ? 'manual'
    : item.retained ? 'retained' : item.isFullyComplete ? 'done' : item.isComplete ? 'waiting' : 'processing'
  const filtered = requests.filter(item => (!filter || statusOf(item) === filter) &&
    (item.documentTitle?.trim() || 'Chưa có tên tài liệu').toLowerCase().includes(search.trim().toLowerCase()))
  const ordered = ordering.sort.key
    ? sortRows(filtered, (item) => {
        switch (ordering.sort.key) {
          case 'title': return item.documentTitle
          case 'received': return Date.parse(item.requestedAt)
          case 'status': return statuses[statusOf(item)].label
          case 'pending': return item.pending
          case 'retained': return item.retained
          case 'held': return item.held
          default: return !item.isComplete && item.nextAttempt ? Date.parse(item.nextAttempt) : null
        }
      }, ordering.sort.direction)
    : filtered
  const paged = paginate(ordered, page - 1, size)
  if (queue) return <>
    {import.meta.env.DEV && import.meta.env.VITE_FIX06_IDENTITY === 'true' && <IdentityQueue actor={actor} />}
    {import.meta.env.DEV && import.meta.env.VITE_FIX06_CLOSURE === 'true' && hasAnyPermission(user, [Permission.UserManage]) && <ClosureQueue actor={actor} />}
    {!!requests.length && <ListToolbar>
      <ListSearchInput placeholder="Tìm theo tên tài liệu" className="basis-64" value={search}
        onChange={e => { setSearch(e.target.value); setPage(1) }} />
      <ListFilter label="Trạng thái" className="w-full sm:w-64 [&>span:first-child]:sr-only [&_li]:min-h-[38px]! [&_li]:py-1!" value={filter}
        onChange={v => { setFilter(v); setPage(1) }}
        options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.entries(statuses).map(([value, item]) => ({ value, label: item.label }))]} />
    </ListToolbar>}
    <section className="bg-paper border-border-subtle overflow-hidden rounded-2xl border motion-safe:animate-fade">
    {!paged.total ? <EmptyState appearance="accent" title={requests.length ? 'Không có yêu cầu phù hợp' : 'Chưa có yêu cầu xóa'} /> : <>
    <div className="overflow-x-auto">
    <table className="w-full min-w-[56rem] text-left text-sm">
      <thead className="bg-sunken text-fg-muted">
        <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold">
          <SortableTh column="title" sort={ordering.sort} onSort={onSort}>Tài liệu</SortableTh>
          <SortableTh column="received" sort={ordering.sort} onSort={onSort}>Tiếp nhận</SortableTh>
          <SortableTh column="status" sort={ordering.sort} onSort={onSort}>Trạng thái</SortableTh>
          <SortableTh column="pending" sort={ordering.sort} onSort={onSort} className="text-center">Bản còn lại</SortableTh>
          <SortableTh column="retained" sort={ordering.sort} onSort={onSort} className="text-center">Giữ theo chính sách</SortableTh>
          <SortableTh column="held" sort={ordering.sort} onSort={onSort} className="text-center">Lệnh giữ</SortableTh>
          <SortableTh column="next" sort={ordering.sort} onSort={onSort}>Lần thử tiếp theo</SortableTh>
          {canReview && <th scope="col" className="text-right">Thao tác</th>}
        </tr>
      </thead>
      <tbody className="divide-border-subtle divide-y">{paged.rows.map(item => <tr key={item.id} className="data-row [&>td]:px-4 [&>td]:py-3">
        <th scope="row" className="min-w-44 max-w-64 px-4 font-semibold wrap-anywhere">{item.documentTitle?.trim() || 'Chưa có tên tài liệu'}</th>
        <td><RequestTime value={item.requestedAt} /></td>
        <td><StatusBadge status={statuses[statusOf(item)]} className="text-xs font-medium" /></td>
        {[item.pending, item.retained, item.held].map((count, index) =>
          <td key={index} className={`text-center tabular-nums ${count ? 'font-semibold' : 'text-fg-muted'}`}>{count.toLocaleString('vi-VN')}</td>)}
        <td>{item.isComplete ? '—' : item.nextAttempt ? <RequestTime value={item.nextAttempt} /> : <span className="text-fg-muted text-xs">—</span>}</td>
        {canReview && <td className="text-right"><RowAction
                            label="Xem chi tiết"
                            onClick={() => setSelectedId(item.id)}
                          /></td>}
      </tr>)}</tbody>
    </table>
    </div>
    <Pagination page={paged.pageIndex + 1} total={paged.total} pageSize={size}
          onPageChange={setPage} onPageSizeChange={value => { setSize(value); setPage(1) }} />
    </>}
  </section>
  {selected && canReview && <ErasureReview key={selected.id} item={selected} status={statuses[statusOf(selected)].label}
    onClose={() => setSelectedId('')} />}
  </>
  return <section className="space-y-4">
    {schedule && <section className="space-y-3 rounded-2xl border p-4">
      <h2 className="font-semibold">Lịch lưu nháp và Chatbox · {schedule.demo ? 'Mô phỏng' : 'Dữ liệu thử nghiệm'} (UTC+7)</h2>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[
          ['Công bố dự kiến', schedule.publishedAt ? date(schedule.publishedAt) : 'Chưa khai báo'],
          ['Hiệu lực áp dụng', schedule.effectiveAt ? date(schedule.effectiveAt) : 'Chưa có ngày hiệu lực'],
          ['Đủ 90 ngày chuyển tiếp', schedule.transitionUntil ? date(schedule.transitionUntil) : 'Chưa xác định'],
          ['Thời gian báo trước tối thiểu', schedule.noticeDays + ' ngày'],
          ['Chính sách', !schedule.effectiveAt ? 'Chưa kích hoạt' : !schedule.active ? 'Chờ hiệu lực' : schedule.recordedAt ? 'Đã ghi nhận' : 'Đến hạn, chờ ghi nhận'],
          ['Tác vụ bảo trì', schedule.automatic ? 'Tự động mỗi phút' : 'Thủ công'],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>
      {schedule.mismatch && <p role="alert" className="text-danger">Cấu hình mới ({schedule.configuredAt ? date(schedule.configuredAt) : 'chưa đặt'}) khác ngày đã ghi. Hệ thống vẫn dùng ngày hiệu lực đã ghi.</p>}
      {!schedule.active && <p role="status">Chưa tự dọn nháp và chat thường theo lịch mới. Các tác vụ khác có lịch riêng.</p>}
    </section>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold">Nhật ký tác vụ gần nhất</h2>
      {canOperate && <button className="btn btn-secondary" disabled={sweep.isPending} type="button"
        onClick={() => {
          if (window.confirm('Dọn các bản ghi thử nghiệm đã hết hạn? Thao tác này không có thùng rác.')) sweep.mutate()
        }}>{sweep.isPending ? 'Đang dọn…' : 'Dọn dữ liệu mẫu hết hạn'}</button>}
    </div>
    {sweep.isError && <Toast message={{ tone: 'error', text: 'Lượt dọn chưa hoàn tất. Kiểm tra kho lưu trữ và bản ghi lỗi.' }} onDone={() => sweep.reset()} />}
    <ul className="divide-y rounded-xl border">{events.map(row =>
      <li key={row.id + row.kind} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
        <span className={row.kind === 'sweep-failed' || row.kind === 'archive-review' ? 'text-danger' : ''}>{names[row.kind] ?? row.kind}</span>
        <span className="font-mono">{row.id.slice(0, 12)}</span>
        <time>{date(row.at)}</time>
      </li>)}</ul>
    {canOperate && <RequestLog actor={actor} />}
    {!events.length && <EmptyState appearance="accent" title="Chưa có lần chạy nào" />}
  </section>
}

function RequestLog({ actor }: { actor: string }) {
  const [service, setService] = useState('')
  const [trace, setTrace] = useState('')
  const [errors, setErrors] = useState(false)
  const [day, setDay] = useState('')
  const result = useQuery({
    queryKey: ['private', 'privacy-log', actor],
    queryFn: ({signal}) => readTelemetry(signal), refetchInterval: 30_000, retry: false, gcTime: 0,
  })
  if (result.isError) return <p role="alert">Không đọc được nhật ký local.</p>
  if (!result.data) return null
  const { rows, warning, dropped, backup } = result.data
  const filtered = rows.filter(row => (!service || row.service === service)
    && (!errors || row.status >= 400) && (!trace || row.trace.includes(trace.trim()))
    && (!day || new Date(row.at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) === day))
  return <section className="space-y-3">
    <section className="space-y-2 rounded-2xl border p-4">
      <h2 className="font-semibold">Diễn tập sao lưu và phục hồi local</h2>
      {!backup ? <EmptyState appearance="accent" title="Chưa có kết quả diễn tập" /> : !backup.verified
        ? <p role="alert">Chưa xác minh được lần diễn tập gần nhất.</p>
        : <>
          <p>Đã kiểm tra phục hồi lúc {date(backup.at)} · {backup.bytes.toLocaleString('vi-VN')} byte dữ liệu mẫu</p>
          <p>Lịch sao lưu tiếp theo {date(backup.next)} · Hạn diễn tập {date(backup.nextDrill)}</p>
          <p>Hạn lưu theo cấu hình {date(backup.expires)}. Bản thử và khóa tạm đã được dọn.</p>
          {backup.warning && <p role="alert">Dữ liệu mẫu đã đạt ngưỡng cảnh báo.</p>}
          {(Date.parse(backup.next) < result.dataUpdatedAt || Date.parse(backup.nextDrill) < result.dataUpdatedAt) &&
            <p role="alert">Quá lịch kiểm tra. Chưa có xác nhận mới.</p>}
        </>}
    </section>
    <h2 className="font-semibold">Yêu cầu gần nhất · {filtered.length} lượt · {filtered.filter(r => r.status >= 400).length} lỗi</h2>
    {result.data.policyUnavailable && <p role="alert">Không đọc được cấu hình đã duyệt. Đã tạm dừng dọn minh chứng chuyên gia theo thời hạn.</p>}
    {warning && <p role="alert">Nhật ký sắp đầy. Bản ghi cũ nhất sẽ được xoay vòng.</p>}
    {dropped > 0 && <p role="alert">{dropped} lượt chưa ghi được.</p>}
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <select className="rounded border p-2" aria-label="Dịch vụ" value={service} onChange={e => setService(e.target.value)}>
        <option value="">Tất cả dịch vụ</option>
        {Array.from(new Set(rows.map(r => r.service))).map(s => <option key={s}>{s}</option>)}
      </select>
      <input aria-label="Ngày Việt Nam" type="date" value={day} onChange={e => setDay(e.target.value)} />
      <input className="rounded border p-2" aria-label="Mã truy vết" placeholder="Mã truy vết" value={trace} onChange={e => setTrace(e.target.value)} />
      <label><input type="checkbox" checked={errors} onChange={e => setErrors(e.target.checked)} /> Chỉ lỗi</label>
    </div>
    <ul className="max-h-80 divide-y overflow-auto rounded-xl border">
      {filtered.map(r => <li className="flex flex-wrap gap-3 p-3 text-sm" key={r.trace + r.at + r.service}>
        <time>{date(r.at)}</time><b>{r.service} · {r.status}</b><span>{r.elapsedMs} ms</span>
        <span className="break-all">{r.operation}</span><code>{r.trace}</code>
      </li>)}
    </ul>
  </section>
}
