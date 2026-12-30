import { AdminLoadError, EmptyState } from '@/components/ui/feedback/empty-state'
import { PrivacyOperations } from '@/features/privacy/components/PrivacyOperations'
import { ClosureQueue } from '@/features/privacy/components/ClosureQueue'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { useQuery, useMutation } from '@tanstack/react-query'
import { AdminLayout, policyViews } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import {
  previewPolicy, proposePolicy, readPolicy, reviewPolicy, type Entry,
} from '@/features/privacy/api/policy'

const button = 'rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50'
const input = 'mt-1 w-full rounded-md border bg-background px-3 py-2'
const title = 'Chính sách bảo vệ dữ liệu'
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
  return <form className="space-y-4 rounded-xl border bg-card p-5"
    onSubmit={e => { e.preventDefault(); preview.mutate(proposal) }}>
    <h2 className="font-semibold">{rule.label} · {show(entry, entry.current)}</h2>
    <div className="grid gap-4 md:grid-cols-2">
      <label>Giá trị mới ({rule.minimum}–{rule.maximum} {rule.unit})
        <input type="number" required className={input} value={value} min={rule.minimum}
          max={rule.maximum} onChange={e => setValue(e.target.value)} />
      </label>
      <label>Ngày hiệu lực theo giờ Việt Nam
        <input className={input} required type="date" value={effective}
          onChange={e => setEffective(e.target.value)} />
      </label>
    </div>
    <label className="block">Lý do thay đổi
      <textarea required maxLength={300} className={input} value={reason}
        onChange={e => setReason(e.target.value)} />
    </label>
    {['draft','history','working','official','evidence'].includes(rule.key) && <label className="flex gap-2"><input type="checkbox" checked={retroactive}
      onChange={e => setRetroactive(e.target.checked)} />Áp dụng cả cho dữ liệu cũ</label>}
    <p>Ngày hiệu lực phải cách ngày duyệt ít nhất 7 ngày. Lưu chính sách không xóa dữ liệu.</p>
    {impact && <p role="status" className="rounded-md bg-muted p-3">Kiểm kê local · {impact.users} người,
      {' '}{impact.records} bản ghi, {impact.files} tệp, {impact.due} mới đủ hạn hôm nay, {impact.protected} đang giữ.
      {retroactive && <> Dự kiến {impact.dueAtEffective} bản ghi mới đủ hạn vào ngày hiệu lực nếu dữ liệu không thay đổi.</>}</p>}
    {(preview.isError || submit.isError) && <p role="alert">Hãy kiểm tra giới hạn, ngày hiệu lực và đề xuất đang chờ. Xem lại tác động nếu số liệu đã đổi hoặc đã quá 15 phút.</p>}
    <div className="flex flex-wrap gap-2">
      <button className={button} type="button" onClick={close}>Hủy</button>
      <button className={button} type="button" onClick={() => setValue(String(rule.defaultValue))}>Dùng mặc định</button>
      <button className={button} disabled={preview.isPending || Number(value) === entry.current}>Xem tác động</button>
      {impact && <button type="button" className={button + ' bg-primary text-primary-foreground'}
        disabled={submit.isPending} onClick={() => submit.mutate(proposal)}>Gửi duyệt</button>}
    </div>
  </form>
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
  return useQuery({ queryKey: ['private', 'local-privacy', session], gcTime: 0, refetchInterval: 60000, queryFn: ({ signal }) => readPolicy(signal), retry: false })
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
  const saved = () => { setEditing(undefined); setHistory(true); void query.refetch() }
  const review = useMutation({ mutationFn: reviewPolicy, onSuccess: saved })
  const closure = import.meta.env.VITE_FIX06_CLOSURE === 'true'
    && hasAnyPermission(user, [Permission.AccountClosureApprove])
  const tabs = ['Chính sách', ...(!reviewer || closure ? ['Yêu cầu xóa'] : []),
    ...(data?.canOperate ? ['Giám sát'] : [])]
  return <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{reviewer || view === 'Chính sách' ? title : view}</h1>
        <span className="rounded-md bg-muted px-3 py-1 text-sm">Local · Dữ liệu giả · v{data?.version ?? '—'}</span>
      </header>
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
      {view === 'Chính sách' && <div className="flex flex-wrap gap-2">
        <button className={button} onClick={() => { setHistory(!history); setEditing(undefined) }}>
          {history ? 'Xem cấu hình' : 'Lịch sử và phê duyệt'}</button>
        <button className={button} onClick={() => { setEditing(undefined); void query.refetch() }}>Tải lại</button>
      </div>}
      {data?.warnings?.map(w => {
        const label = data.rules.find(row => row.rule.key === w.key)?.rule.label ?? w.key
        return <p key={w.version} role="alert" className="rounded-md bg-warning-soft p-3 text-sm text-warning">
          Đề xuất v{w.version} · {label}: {w.noApprover ? 'chưa có người duyệt nào khác người đề xuất. ' : ''}
          {w.late ? 'Đã quá hạn duyệt (' + date(w.reviewBy) + '). Hệ thống không tự duyệt; hãy từ chối và lập đề xuất mới.'
            : 'Cần duyệt trước ' + date(w.reviewBy) + ' để đủ 7 ngày báo trước. Hệ thống không tự duyệt.'}
        </p>
      })}
      {query.isLoading && <p>Đang tải chính sách…</p>}
      {query.isError && <AdminLoadError title="Không tải được chính sách" busy={query.isFetching} retry={() => void query.refetch()} />}
      {editing && view === 'Chính sách' && data?.canEdit && editing.version !== data.version &&
        <p role="alert">Chính sách đã thay đổi. Tải lại trước khi sửa.</p>}
      {editing && view === 'Chính sách' && data?.canEdit && editing.version === data.version && <Editor key={editing.entry.rule.key + editing.version + editing.initial}
        {...editing} close={() => setEditing(undefined)} saved={saved} />}
      {review.isError && <p role="alert">Không thể duyệt. Kiểm tra quyền, phiên bản và thời gian báo trước. Nếu số liệu đã đổi, từ chối đề xuất và lập lại bản kiểm kê.</p>}
      {view === 'Chính sách' && data && (history ? <section className="space-y-3">
        {!data.changes.length && <EmptyState appearance="accent" title="Chưa có thay đổi nào" />}
        {data.changes.map(change => {
          const entry = data.rules.find(row => row.rule.key === change.input.key)
          if (!entry) return null
          const id = change.input.version
          return <article key={id} className="space-y-2 rounded-xl border p-4 text-sm">
            <h2 className="font-semibold">{entry.rule.label} · {show(entry, change.previous)} → {show(entry, change.input.value)}</h2>
            <p>{change.input.reason}</p>
            {change.inventory && <p>Kiểm kê khi đề xuất · {change.inventory.users} người, {change.inventory.records} bản ghi,
              {' '}{change.inventory.files} tệp, {change.inventory.protected} đang giữ. Dự kiến {change.inventory.dueAtEffective} bản ghi mới đủ hạn vào ngày hiệu lực.</p>}
            <p>{change.input.retroactive ? 'Cả dữ liệu cũ' : 'Chỉ dữ liệu mới'} · Hiệu lực dự kiến {date(change.input.effectiveAt)}</p>
            <p className="break-all">Đề xuất từ v{id} · {change.author} · {date(change.createdAt)}</p>
            <p className="break-all">{change.reviewer ? (change.rejected ? 'Từ chối' : 'Đã duyệt') + ' · ' + change.reviewer + ' · ' + date(change.reviewedAt!) : 'Chờ người khác duyệt'}</p>
            {!change.reviewer && data.canApprove && change.author !== data.actor &&
              [true, false].map(approve => <button key={String(approve)} className={button}
                disabled={review.isPending} onClick={() => review.mutate({ id, version: data.version, approve })}>
                {approve ? 'Phê duyệt' : 'Từ chối'}</button>)}
            {data.canEdit && change.reviewer && !change.rejected && entry.current !== change.previous &&
              <button className={button} onClick={() => setEditing({ entry, initial: change.previous, version: data.version })}>
                Đề xuất giá trị cũ</button>}
          </article>
        })}
      </section> : !data.rules.length ? <EmptyState appearance="accent" title="Chưa có quy tắc bảo vệ dữ liệu" /> : <>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted"><tr>{['Tham số', 'Mốc tính', 'Áp dụng', 'Phiên bản tham số', 'Hiệu lực', 'Mặc định', 'Giới hạn', ''].map(label =>
              <th scope="col" className="p-3" key={label}>{label}</th>)}</tr></thead>
            <tbody>{data.rules.map(entry => {
              const { rule } = entry
              return <tr key={rule.key} className="border-t">
                <th scope="row" className="p-3 font-medium">{rule.label}</th>
                <td className="p-3">{rule.anchor}</td><td className="whitespace-nowrap p-3">{show(entry, entry.current)}</td>
                <td className="p-3">
                  {entry.publishedVersion > 0 ? <details>
                    <summary className="cursor-pointer">v{entry.publishedVersion}</summary>
                    <p className="break-all">Người sửa · {entry.updatedBy}</p>
                    <p className="break-all">Người duyệt · {entry.approvedBy}</p>
                  </details> : 'v0 · Mặc định'}
                </td>
                <td className="whitespace-nowrap p-3">{entry.effectiveAt ? date(entry.effectiveAt) : 'Từ đầu'}</td>
                <td className="p-3">{show(entry, rule.defaultValue)}</td><td className="p-3">{rule.minimum}–{rule.maximum}</td>
                <td className="p-3">{data.canEdit && rule.minimum < rule.maximum && <button className={button} onClick={() => {
                  setEditing({ entry, initial: entry.current, version: data.version }); window.scrollTo(0, 0)
                }}>Sửa</button>}</td>
              </tr>
            })}</tbody>
          </table>
        </div>
      </>)}
    </div>
}
