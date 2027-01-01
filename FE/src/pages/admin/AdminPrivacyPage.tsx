import { Toast } from '@/components/ui/feedback/toast'
import { RequiredMark } from '@/components/ui/forms/required-mark'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { RowAction } from '@/components/ui/actions/row-action'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { ListFilter, ListSearchInput, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { Pagination } from '@/components/ui/navigation/pagination'
import { DEFAULT_PAGE_SIZE, paginate } from '@/lib/pagination'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { Button } from '@/components/ui/actions/button'
import { ArrowRight, Eye, Send, RotateCcw, History, Pencil, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { PageHeader } from '@/components/ui/layout/page-header'
import { nextDeadline, useDeadlineRefresh } from '@/hooks/useDeadlineRefresh'
import { isMissingEndpoint } from '@/lib/api-client'
import { AdminLoadError, EmptyState } from '@/components/ui/feedback/empty-state'
import { PrivacyOperations } from '@/features/privacy/components/PrivacyOperations'
import { ClosureQueue } from '@/features/privacy/components/ClosureQueue'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { useQuery, useMutation } from '@tanstack/react-query'
import { AdminLayout, policyViews } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import {
  previewPolicy, proposePolicy, readPolicy, reviewPolicy, type Entry,
} from '@/features/privacy/api/policy'

const input = 'bg-paper border-border-control focus:border-accent focus:ring-accent/15 w-full rounded-lg border px-3 py-2 text-sm focus:ring-2 focus:outline-none! motion-safe:transition-shadow'
const title = 'Chính sách bảo vệ dữ liệu'
const calendarDate = (value: string) => new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' })
const date = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
const show = (entry: Entry, value: number) => entry.rule.unit === 'bật'
  ? value ? 'Bật' : 'Tắt'
  : value + ' ' + entry.rule.unit

function Editor({ entry, version, initial, close, saved }: {
  entry: Entry; version: number; initial: number; close: () => void; saved: () => void
}) {
  const { rule } = entry
  const [value, setValue] = useState(String(initial))
  const [reason, setReason] = useState('')
  const [retroactive, setRetroactive] = useState(false)
  const [effective, setEffective] = useState('')
  const preview = useMutation({ mutationFn: previewPolicy })
  const submit = useMutation({ mutationFn: proposePolicy, onSuccess: saved })
  const proposal = { version, key: rule.key, value: Number(value), reason: reason.trim(),
    retroactive, effectiveAt: effective ? new Date(effective + 'T00:00:00+07:00').toISOString() : '' }
  const impact = JSON.stringify(preview.variables) === JSON.stringify(proposal) && preview.data
  const busy = preview.isPending || submit.isPending
  const earliest = new Date(Date.now() + (8 * 24 + 7) * 3600000).toISOString().slice(0, 10)
  const results = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (impact) results.current?.scrollIntoView({ block: 'nearest' })
  }, [impact])
  const inRange = value !== '' && Number.isInteger(Number(value)) &&
    Number(value) >= rule.minimum && Number(value) <= rule.maximum
  const valid = inRange &&
    Number(value) !== entry.current && effective >= earliest && !!proposal.reason
  const checkImpact = () => {
    if (!valid || busy) return
    submit.reset()
    preview.mutate(proposal)
  }
  return (
    <Modal
      title="Chỉnh sửa chính sách"
      size="lg"
      titleAddon={<HelpTip label="Quy trình thay đổi">Xem tác động trước khi tiếp tục. Chính sách chỉ áp dụng từ ngày hiệu lực sau khi được xác nhận.</HelpTip>}
      onClose={close}
      preventClose={busy}
      onSubmit={checkImpact}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button type="button" className="mr-auto" variant="outline" disabled={busy} onClick={close}>Hủy</Button>
          <Button type="submit" className="focus:not-focus-visible:outline-none!" variant={impact ? 'outline' : 'default'} disabled={busy || !valid}>
            <Eye size={16} aria-hidden />{preview.isPending ? 'Đang kiểm tra…' : impact ? 'Kiểm tra lại' : 'Xem tác động'}
          </Button>
          {impact && (
            <Button type="button" disabled={busy || !valid} onClick={() => submit.mutate(proposal)}>
              <Send size={16} aria-hidden />{submit.isPending ? 'Đang gửi…' : 'Xác nhận thay đổi'}
            </Button>
          )}
        </div>
      }
    >
      <fieldset disabled={busy} className="mt-5 min-w-0 space-y-5 text-sm">
        <legend className="sr-only">{rule.label}</legend>
        <div className="bg-sunken flex flex-wrap items-center gap-3 rounded-xl p-3">
          <span className="bg-accent-soft text-accent-text grid size-10 place-items-center rounded-lg">
            <SlidersHorizontal size={19} aria-hidden />
          </span>
          <strong className="min-w-0 flex-1 text-base font-semibold">{rule.label}</strong>
          <div className="flex items-center gap-2 tabular-nums max-sm:w-full">
            <span className="text-fg-muted">Hiện tại · {show(entry, entry.current)}</span>
            {inRange && Number(value) !== entry.current && <>
              <ArrowRight size={16} aria-hidden />
              <strong className="text-accent-text"><span className="sr-only">Đề xuất </span>{show(entry, Number(value))}</strong>
            </>}
          </div>
        </div>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <div>
            <div className="mb-2 flex items-center gap-1">
              <label htmlFor="policy-value" className="font-semibold">Giá trị mới <RequiredMark /></label>
              <HelpTip label="Giới hạn giá trị">Giá trị cho phép từ {rule.minimum} đến {rule.maximum} {rule.unit}.</HelpTip>
            </div>
            <div className="relative">
              <input id="policy-value" type="number" required className={input + ' h-11 pr-16'} value={value}
                min={rule.minimum} max={rule.maximum} onChange={e => setValue(e.target.value)} />
              <span className="text-fg-muted pointer-events-none absolute inset-y-0 right-3 flex items-center">{rule.unit}</span>
            </div>
            <button type="button" className="text-accent-text mt-2 inline-flex items-center gap-1.5 text-xs font-medium action-compact disabled:text-fg-muted disabled:no-underline"
              disabled={value === String(rule.defaultValue)} onClick={() => setValue(String(rule.defaultValue))}>
              <RotateCcw size={13} aria-hidden />Mặc định · {show(entry, rule.defaultValue)}
            </button>
            {value && !inRange &&
              <p className="text-danger mt-1 text-xs" role="alert">Nhập số nguyên từ {rule.minimum} đến {rule.maximum}.</p>}
          </div>
          <div className="min-w-0">
            <div className="mb-2 flex items-center gap-1">
              <label htmlFor="policy-effective" className="font-semibold">Ngày hiệu lực <RequiredMark /></label>
              <HelpTip label="Ngày hiệu lực">Tính theo giờ Việt Nam (UTC+7), ít nhất 7 ngày sau khi xác nhận.</HelpTip>
            </div>
            <DatePicker id="policy-effective" name="effectiveAt" errorId="policy-date-error"
              min={earliest} initialDate={earliest} max={null} floating value={effective} onChange={setEffective}
              triggerClassName="rounded-lg! text-sm! focus:outline-none!" />
          </div>
        </div>
        <label className="block">
          <span className="mb-2 flex justify-between gap-2">
            <span className="font-semibold">Lý do thay đổi <RequiredMark /></span>
            <span className="text-fg-muted text-xs tabular-nums">{reason.length}/300</span>
          </span>
          <textarea required maxLength={300} rows={3} className={input + ' block resize-y'} value={reason}
            placeholder="Nêu lý do cần điều chỉnh chính sách" onChange={e => setReason(e.target.value)} />
        </label>
        {['draft','history','working','official','evidence'].includes(rule.key) && (
          <div className="border-border-subtle flex items-center gap-2 rounded-lg border px-3 has-checked:bg-accent-soft">
            <label className="flex flex-1 cursor-pointer items-center gap-3 py-3 font-medium">
            <input type="checkbox" className="app-custom-checkbox shrink-0" checked={retroactive}
              onChange={e => setRetroactive(e.target.checked)} />
              Áp dụng cả cho dữ liệu cũ
            </label>
            <HelpTip label="Phạm vi áp dụng">Chọn để tính lại thời hạn lưu trữ cho cả dữ liệu đã có trước ngày hiệu lực.</HelpTip>
          </div>
        )}
        {impact && (
          <div ref={results} role="status" className="bg-sunken scroll-mb-4 space-y-3 rounded-xl p-4">
            <h3 className="flex items-center gap-2 font-semibold">Tác động dự kiến
              <HelpTip label="Cách tính tác động">Dự báo dựa trên dữ liệu hiện có. Xem tác động không xóa dữ liệu.</HelpTip>
            </h3>
            <dl className="grid grid-cols-2 gap-y-3 sm:grid-cols-4">
              {Object.entries({
                'Người dùng': impact.users, 'Bản ghi': impact.records, 'Tệp': impact.files,
                'Đang giữ': impact.protected,
              }).map(([label, count]) => (
                <div key={label} className="border-border-subtle sm:not-first:border-l sm:not-first:pl-4">
                  <dt className="text-fg-muted text-xs">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums">{count.toLocaleString('vi-VN')}</dd>
                </div>
              ))}
            </dl>
            <dl className="border-border-subtle space-y-2 border-t pt-3">
              <div className="flex justify-between gap-3">
                <dt>Bản ghi mới đủ hạn hôm nay</dt><dd className="font-semibold tabular-nums">{impact.due.toLocaleString('vi-VN')}</dd>
              </div>
              {retroactive && <div className="flex justify-between gap-3">
                <dt>Dự kiến mới đủ hạn ngày {effective.split('-').reverse().join('/')}</dt>
                <dd className="font-semibold tabular-nums">{impact.dueAtEffective.toLocaleString('vi-VN')}</dd>
              </div>}
            </dl>
          </div>
        )}
        {(preview.isError || submit.isError) && <Toast
          message={{ tone: 'error', text: 'Hãy kiểm tra giới hạn, ngày hiệu lực và đề xuất đang chờ. Xem lại tác động nếu số liệu đã đổi hoặc đã quá 15 phút.' }}
          onDone={() => {
            if (preview.isError) preview.reset()
            if (submit.isError) submit.reset()
          }}
        />}
      </fieldset>
    </Modal>
  )
}

export default function AdminPrivacyPage() {
  const nav = useAdminNav()
  const session = useAuthStore(s => s.sessionScope)
  const [params] = useSearchParams()
  const query = usePolicy(String(session))
  const canMonitor = !query.isError && !!query.data?.canOperate
  const activeView = policyViews.find(view => view.id === params.get('view')
    && (view.id !== 'monitoring' || canMonitor))?.id ?? 'policy'
  return <AdminLayout {...nav} section="dataPolicy" breadcrumb={title}
    canMonitor={canMonitor} activeView={activeView}>
    <PolicyPanel key={JSON.stringify([session, activeView])} query={query} reviewer={false} />
  </AdminLayout>
}

/** FIX-06.17 reviewer side: an assigned Author/Reviewer approves policy and closure proposals. */
export function ReviewerPrivacyPage() {
  const session = useAuthStore(s => s.sessionScope)
  const query = usePolicy(String(session))
  return <PolicyPanel key={session} query={query} reviewer />
}

function usePolicy(session: string) {
  const policy = useQuery({ queryKey: ['private', 'local-privacy', session], gcTime: 0, queryFn: ({ signal }) => readPolicy(signal), retry: false })
  useDeadlineRefresh(nextDeadline(policy.data?.changes.map(change => change.input.effectiveAt) ?? []), policy.refetch)
  return policy
}

// The BE decides who may propose, approve or operate; the tabs only hide what would be refused.
function PolicyPanel({ query, reviewer }: { query: ReturnType<typeof usePolicy>; reviewer: boolean }) {
  const user = useAuthStore(s => s.user)
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'requests' ? 'Yêu cầu xóa'
    : params.get('view') === 'monitoring' && query.data?.canOperate && !query.isError ? 'Giám sát' : 'Chính sách'
  const [history, setHistory] = useState(false)
  const [editing, setEditing] = useState<{ entry: Entry; initial: number; version: number }>()
  const data = query.isError ? undefined : query.data
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(DEFAULT_PAGE_SIZE)
  const rules = useTableSort((data?.rules ?? []).filter(({ rule }) =>
    (!filter || (filter === 'fixed' ? rule.minimum === rule.maximum : rule.minimum < rule.maximum)) &&
    [rule.label, rule.anchor].join(' ').toLowerCase().includes(search.trim().toLowerCase())
  ), {
    'Tham số': (entry) => entry.rule.label,
    'Mốc tính': (entry) => entry.rule.anchor,
    'Hiệu lực từ': (entry) => entry.effectiveAt ? Date.parse(entry.effectiveAt) : null,
  })
  const paged = paginate(rules.rows, page - 1, size)
  const unavailable = query.isError && isMissingEndpoint(query.error)
  const [detailKey, setDetailKey] = useState<string | null>(null)
  const policyDetail = data?.rules.find(entry => entry.rule.key === detailKey)
  const [selected, setSelected] = useState<number | null>(null)
  const [historyPage, setHistoryPage] = useState(1)
  const [historySize, setHistorySize] = useState(DEFAULT_PAGE_SIZE)
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState('')
  const saved = () => {
    setEditing(undefined)
    setSelected(null)
    setHistory(true)
    setHistoryPage(1)
    setKeyword('')
    setStatus('')
    void query.refetch()
  }
  const review = useMutation({ mutationFn: reviewPolicy, onSuccess: saved })
  const nameOf = (id: string) => id === data?.actor ? user?.name || 'Bạn' : 'Quản trị viên khác'
  const statuses = {
    pending: { label: 'Chờ duyệt', tone: 'warning' },
    approved: { label: 'Đã xác nhận', tone: 'success' },
    rejected: { label: 'Đã từ chối', tone: 'danger' },
  } as const
  const changes = (data?.changes ?? []).map(change => ({
    change,
    entry: data?.rules.find(row => row.rule.key === change.input.key),
    state: !change.reviewer ? 'pending' as const : change.rejected ? 'rejected' as const : 'approved' as const,
  })).sort((a, b) => Date.parse(b.change.createdAt) - Date.parse(a.change.createdAt))
  const historyTable = useTableSort(changes.filter(({ change, entry, state }) =>
    (!status || status === state) && [entry?.rule.label ?? change.input.key, change.input.reason, nameOf(change.author)]
      .join(' ').toLowerCase().includes(keyword.trim().toLowerCase())
  ), {
    'Tham số': (item) => item.entry?.rule.label ?? item.change.input.key,
    'Người đề xuất': (item) => nameOf(item.change.author),
    'Ngày đề xuất': (item) => Date.parse(item.change.createdAt),
    'Hiệu lực dự kiến': (item) => Date.parse(item.change.input.effectiveAt),
    'Trạng thái': (item) => statuses[item.state].label,
  })
  const log = paginate(historyTable.rows, historyPage - 1, historySize)
  const detail = changes.find(({ change }) => change.input.version === selected)
  const dismiss = () => { review.reset(); setSelected(null) }
  const closure = import.meta.env.VITE_FIX06_CLOSURE === 'true'
    && hasAnyPermission(user, [Permission.AccountClosureApprove])
  const tabs = ['Chính sách', ...(!reviewer || closure ? ['Yêu cầu xóa'] : []),
    ...(data?.canOperate ? ['Giám sát'] : [])]
  return <div className="space-y-5">
      <PageHeader
        title={reviewer || view === 'Chính sách' ? title : view}
        actions={view === 'Chính sách' && data && <>
          <button className="btn btn-press btn-secondary" disabled={query.isFetching}
            onClick={() => { setEditing(undefined); void query.refetch() }}>
            <RefreshCw size={16} aria-hidden className={query.isFetching ? 'motion-safe:animate-spin' : ''} /> Làm mới
          </button>
          <button className="btn btn-press btn-primary" onClick={() => { setHistory(!history); setEditing(undefined) }}>
            {history ? <SlidersHorizontal size={16} aria-hidden /> : <History size={16} aria-hidden />}
            {history ? 'Xem cấu hình' : 'Lịch sử thay đổi'}
          </button>
        </>}
      />
      {reviewer && <nav className="flex flex-wrap gap-4 border-b" aria-label="Quản lý dữ liệu">
        {tabs.map(name => <button key={name}
          type="button" className={'border-b-2 px-1 py-3 ' + (view === name ? 'border-primary font-semibold' : 'border-transparent')}
          aria-pressed={view === name} onClick={() => { setEditing(undefined)
            setParams(name === 'Yêu cầu xóa' ? { view: 'requests' }
              : name === 'Giám sát' ? { view: 'monitoring' } : {}) }}>{name}</button>)}
      </nav>}
      {view === 'Yêu cầu xóa' && data && (reviewer ? closure && <ClosureQueue actor={data.actor} />
        : <PrivacyOperations actor={data.actor} canOperate={data.canOperate} queue />)}
      {view === 'Giám sát' && data?.canOperate && <PrivacyOperations actor={data.actor} canOperate queue={false} />}
      {data?.warnings?.map(w => {
        const label = data.rules.find(row => row.rule.key === w.key)?.rule.label ?? w.key
        return <p key={w.version} role="alert" className="rounded-md bg-warning-soft p-3 text-sm text-warning">
          Đề xuất · {label}: {w.noApprover ? 'chưa có người duyệt nào khác người đề xuất. ' : ''}
          {w.late ? 'Đã quá hạn duyệt (' + date(w.reviewBy) + '). Hệ thống không tự duyệt; hãy từ chối và lập đề xuất mới.'
            : 'Cần duyệt trước ' + date(w.reviewBy) + ' để đủ 7 ngày báo trước. Hệ thống không tự duyệt.'}
        </p>
      })}
      {query.isLoading && <p>Đang tải chính sách…</p>}
      {query.isError && (
        <div className="bg-paper border-border-subtle rounded-2xl border py-4 motion-safe:animate-fade">
          <AdminLoadError
            title={unavailable
              ? `${view} hiện chưa khả dụng`
              : view === 'Yêu cầu xóa' ? 'Không tải được yêu cầu xóa' : 'Không tải được chính sách'}
            busy={query.isFetching}
            retry={() => void query.refetch()}
          />
        </div>
      )}
      {editing && view === 'Chính sách' && data?.canEdit && editing.version !== data.version &&
        <p role="alert">Chính sách đã thay đổi. Tải lại trước khi sửa.</p>}
      {editing && view === 'Chính sách' && data?.canEdit && editing.version === data.version && <Editor key={editing.entry.rule.key + editing.version + editing.initial}
        {...editing} close={() => setEditing(undefined)} saved={saved} />}
      {view === 'Chính sách' && data && (history ? <section className="space-y-5 motion-safe:animate-fade">
        {!!changes.length && <ListToolbar>
          <ListSearchInput className="basis-64" placeholder="Tìm theo tham số, lý do hoặc người đề xuất"
            value={keyword} onChange={e => { setKeyword(e.target.value); setHistoryPage(1) }} />
          <ListFilter label="Trạng thái" className="w-full sm:w-56 [&>span:first-child]:sr-only"
            value={status} onChange={v => { setStatus(v); setHistoryPage(1) }}
            options={[{ value: '', label: 'Tất cả trạng thái' }, ...Object.entries(statuses).map(([value, item]) => ({ value, label: item.label }))]} />
        </ListToolbar>}
        <div className="bg-paper border-border-subtle overflow-hidden rounded-2xl border">
          {!log.total ? <EmptyState appearance="accent" title={changes.length ? 'Không có đề xuất phù hợp' : 'Chưa có thay đổi nào'} /> : <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-left text-sm">
                <thead className="bg-sunken text-fg-muted">
                  <tr>{['Tham số', 'Thay đổi', 'Người đề xuất', 'Ngày đề xuất', 'Hiệu lực dự kiến', 'Trạng thái', 'Thao tác'].map(label =>
                      label === 'Thao tác' || label === 'Thay đổi' ? (
                        <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-semibold last:text-right">{label}</th>
                      ) : (
                        <SortableTh key={label} column={label} sort={historyTable.sort} className="whitespace-nowrap px-4 py-3 font-semibold"
                          onSort={(key) => { historyTable.onSort(key); setHistoryPage(1) }}>{label}</SortableTh>
                      ))}</tr>
                </thead>
                <tbody className="divide-border-subtle divide-y">
                  {log.rows.map(({ change, entry, state }) => (
                    <tr key={change.input.version} className="data-row [&>td]:px-4 [&>td]:py-4">
                      <th scope="row" className="text-fg-strong px-4 py-4 font-semibold">{entry?.rule.label ?? change.input.key}</th>
                      <td><span className="inline-flex items-center gap-2 whitespace-nowrap tabular-nums">
                        <span className="text-fg-muted">{entry ? show(entry, change.previous) : change.previous}</span>
                        <ArrowRight size={15} aria-label="thành" />
                        <strong className="text-accent-text font-semibold">{entry ? show(entry, change.input.value) : change.input.value}</strong>
                      </span></td>
                      <td>{nameOf(change.author)}</td>
                      <td className="tabular-nums">{calendarDate(change.createdAt)}</td>
                      <td className="tabular-nums">{calendarDate(change.input.effectiveAt)}</td>
                      <td><StatusBadge status={statuses[state]} className="text-xs font-medium" /></td>
                      <td className="text-right">
                        <RowAction
                          label="Xem chi tiết"
                          onClick={() => setSelected(change.input.version)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={log.pageIndex + 1} pageSize={historySize} total={log.total} onPageChange={setHistoryPage}
              onPageSizeChange={v => { setHistorySize(v); setHistoryPage(1) }} />
          </>}
        </div>
        {detail && (() => {
          const { change, entry, state } = detail
          const { input: proposal, inventory } = change
          const canReview = entry && !change.reviewer && data.canApprove && change.author !== data.actor
          return <Modal size="lg" title="Chi tiết đề xuất"
            titleAddon={<StatusBadge status={statuses[state]} className="text-xs" />} preventClose={review.isPending} onClose={dismiss}
            footer={<>
              <Button variant="outline" disabled={review.isPending} onClick={dismiss}>Đóng</Button>
              {canReview && [false, true].map(approve => (
                <Button key={String(approve)} variant={approve ? 'default' : 'destructive'} disabled={review.isPending}
                  onClick={() => review.mutate({ id: proposal.version, version: data.version, approve })}>
                  {approve ? 'Phê duyệt' : 'Từ chối'}
                </Button>
              ))}
              {entry && data.canEdit && change.reviewer && !change.rejected && entry.current !== change.previous &&
                <Button onClick={() => { dismiss(); setEditing({ entry, initial: change.previous, version: data.version }) }}>
                  <RotateCcw size={16} aria-hidden />Đề xuất giá trị cũ
                </Button>}
            </>}>
            <div className="mt-4 space-y-4 text-sm">
              <section className="bg-sunken grid items-center gap-3 rounded-xl px-4 py-3 sm:grid-cols-[1fr_auto]">
                <div>
                  <h3 className="font-semibold">{entry?.rule.label ?? proposal.key}</h3>
                </div>
                <div className="flex items-center gap-3 text-lg font-semibold tabular-nums">
                  <span className="text-fg-muted">{entry ? show(entry, change.previous) : change.previous}</span>
                  <ArrowRight size={18} aria-label="thành" />
                  <strong className="text-accent-text">{entry ? show(entry, proposal.value) : proposal.value}</strong>
                </div>
              </section>
              <dl className="grid gap-3 sm:grid-cols-2 [&_dt]:text-fg-muted [&_dt]:mb-1 [&_dt]:text-xs [&_dd]:font-medium">
                <div><dt>Phạm vi áp dụng</dt><dd>{proposal.retroactive ? 'Dữ liệu cũ và mới' : 'Chỉ dữ liệu mới'}</dd></div>
                <div><dt>Hiệu lực dự kiến (UTC+7)</dt><dd>{date(proposal.effectiveAt)}</dd></div>
                <div className="sm:col-span-2"><dt>Lý do thay đổi</dt>
                  <dd className="whitespace-pre-wrap wrap-anywhere">{proposal.reason}</dd>
                </div>
              </dl>
              <dl className="border-border-subtle space-y-3 border-y py-3 [&>div]:grid [&>div]:gap-1 sm:[&>div]:grid-cols-[9rem_1fr_auto] [&_dt]:text-fg-muted [&_time]:text-fg-muted [&_time]:text-xs [&_time]:tabular-nums [&>div]:items-center">
                <div>
                  <dt>Người đề xuất</dt>
                  <dd className="font-medium wrap-anywhere">{nameOf(change.author)}</dd>
                  <dd><time dateTime={change.createdAt}>{date(change.createdAt)}</time></dd>
                </div>
                {(change.reviewer || change.reviewedAt) && <div>
                  <dt>{change.author === change.reviewer ? 'Người xác nhận' : 'Người xét duyệt'}</dt>
                  <dd className="font-medium wrap-anywhere">{change.reviewer ? nameOf(change.reviewer) : '—'}</dd>
                  {change.reviewedAt && <dd><time dateTime={change.reviewedAt}>{date(change.reviewedAt)}</time></dd>}
                </div>}
              </dl>
              {inventory && <section>
                <div className="mb-2 flex items-center gap-2">
                  <h3 className="font-semibold">Tác động dự kiến</h3>
                  <HelpTip label="Thời điểm kiểm kê">Số liệu được ghi nhận khi gửi đề xuất và có thể thay đổi trước ngày hiệu lực.</HelpTip>
                </div>
                <dl className="bg-sunken grid grid-cols-2 gap-y-3 rounded-xl py-3 sm:grid-cols-4">
                  {Object.entries({ 'Người dùng': inventory.users, 'Bản ghi': inventory.records, 'Tệp': inventory.files, 'Đang giữ': inventory.protected }).map(([label, count]) =>
                    <div key={label} className="border-border-subtle text-center even:border-l sm:not-first:border-l">
                      <dt className="text-fg-muted text-xs">{label}</dt>
                      <dd className="text-base font-semibold tabular-nums">{count.toLocaleString('vi-VN')}</dd>
                    </div>)}
                </dl>
                <p className="mt-2 text-sm"><strong className="text-accent-text">{inventory.dueAtEffective.toLocaleString('vi-VN')}</strong> bản ghi mới đủ hạn vào ngày hiệu lực.</p>
              </section>}
              {!change.reviewer && change.author === data.actor && <p className="bg-warning-soft text-warning rounded-lg p-3">Đề xuất của bạn cần người khác phê duyệt.</p>}
              {review.isError && <Toast message={{ tone: 'error', text: 'Không thể xét duyệt. Hãy kiểm tra quyền, phiên bản và thời gian báo trước. Nếu số liệu đã đổi, hãy từ chối đề xuất và kiểm kê lại.' }} onDone={() => review.reset()} />}
            </div>
          </Modal>
        })()}
      </section> : <>
        {policyDetail && <Modal title={policyDetail.rule.label} onClose={() => setDetailKey(null)}>
          <dl className="divide-border-subtle mt-4 divide-y text-sm [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&>div]:py-3 [&_dt]:shrink-0 [&_dt]:text-fg-muted [&_dd]:text-right [&_dd]:font-medium">
            <div><dt>Đang áp dụng</dt><dd className="text-accent-text">{show(policyDetail, policyDetail.current)}</dd></div>
            <div><dt>Mốc tính</dt><dd>{policyDetail.rule.anchor}</dd></div>
            <div><dt>Mặc định</dt><dd>{show(policyDetail, policyDetail.rule.defaultValue)}</dd></div>
            <div><dt>Giới hạn</dt><dd>{policyDetail.rule.minimum === policyDetail.rule.maximum ? 'Cố định' : policyDetail.rule.unit === 'bật' ? 'Tắt / Bật' : policyDetail.rule.minimum + '–' + show(policyDetail, policyDetail.rule.maximum)}</dd></div>
            <div><dt>Hiệu lực từ</dt><dd>{policyDetail.effectiveAt ? date(policyDetail.effectiveAt) : 'Từ đầu'}</dd></div>
            {policyDetail.updatedBy && <div><dt>Người thực hiện</dt><dd>{nameOf(policyDetail.updatedBy)}</dd></div>}
            {policyDetail.approvedBy && policyDetail.approvedBy !== policyDetail.updatedBy &&
              <div><dt>Người xác nhận</dt><dd>{nameOf(policyDetail.approvedBy)}</dd></div>}
          </dl>
        </Modal>}
        {!!data.rules.length && <ListToolbar>
          <ListSearchInput className="basis-64" placeholder="Tìm theo tham số hoặc mốc tính" value={search}
            onChange={e => { setSearch(e.target.value); setPage(1) }} />
          <ListFilter label="Giới hạn" className="w-full sm:w-56 [&>span:first-child]:sr-only"
            value={filter} onChange={v => { setFilter(v); setPage(1) }}
            options={[{ value: '', label: 'Tất cả tham số' }, { value: 'fixed', label: 'Cố định' }, { value: 'range', label: 'Có thể điều chỉnh' }]} />
        </ListToolbar>}
        <div className="bg-paper border-border-subtle overflow-hidden rounded-2xl border motion-safe:animate-fade">
          {!paged.total ? <EmptyState appearance="accent" title={data.rules.length ? 'Không có tham số phù hợp' : 'Chưa có quy tắc bảo vệ dữ liệu'} /> : <>
          <div className="overflow-x-auto">
          <table className="w-full min-w-[50rem] text-left text-sm">
            <thead className="bg-sunken text-fg-muted"><tr className="[&>th:last-child]:w-px [&>th:last-child]:pl-6">{['Tham số', 'Mốc tính', 'Đang áp dụng', 'Hiệu lực từ', 'Thao tác'].map(label =>
                label === 'Thao tác' || label === 'Đang áp dụng' ? (
                  <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold last:text-right" key={label}>{label}</th>
                ) : (
                  <SortableTh key={label} column={label} sort={rules.sort} className="whitespace-nowrap px-4 py-3 font-semibold"
                    onSort={(key) => { rules.onSort(key); setPage(1) }}>{label}</SortableTh>
                ))}</tr></thead>
            <tbody className="divide-border-subtle divide-y">{paged.rows.map(entry => {
              const { rule } = entry
              return <tr key={rule.key} className="data-row [&>td]:px-4 [&>td]:py-4">
                <th scope="row" className="text-fg-strong px-4 py-4 font-semibold">{rule.label}</th>
                <td className="max-w-72 leading-relaxed">{rule.anchor}</td>
                <td><StatusBadge showIndicator={false} status={{ tone: entry.current === rule.defaultValue ? 'info' : 'accent', label: show(entry, entry.current) }} className="text-xs font-semibold" /></td>
                <td className="whitespace-nowrap">{entry.effectiveAt ? calendarDate(entry.effectiveAt) : 'Từ đầu'}</td>
                <td><div className="flex items-center justify-end gap-1">
                  <RowAction
                    label="Xem chi tiết"
                    aria-label={'Xem chi tiết ' + rule.label}
                    onClick={() => setDetailKey(rule.key)}
                  />
                  {data.canEdit && rule.minimum < rule.maximum && <>
                    <span aria-hidden className="bg-border h-4 w-px" />
                    <RowAction
                      label="Sửa"
                      icon={Pencil}
                      aria-label={'Sửa ' + rule.label}
                      onClick={() => {
                        setEditing({ entry, initial: entry.current, version: data.version })
                      }}
                    />
                  </>}
                </div></td>
              </tr>
            })}</tbody>
          </table>
          </div>
          <Pagination page={paged.pageIndex + 1} total={paged.total} pageSize={size}
          onPageChange={setPage} onPageSizeChange={value => { setSize(value); setPage(1) }} />
          </>}
        </div>
      </>)}
    </div>
}
