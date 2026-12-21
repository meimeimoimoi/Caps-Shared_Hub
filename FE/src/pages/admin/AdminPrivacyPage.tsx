import { PrivacyOperations } from '@/features/privacy/components/PrivacyOperations'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuthStore } from '@/features/auth'
import { useQuery, useMutation } from '@tanstack/react-query'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import {
  previewPolicy, proposePolicy, readPolicy, reviewPolicy, type Entry,
} from '@/features/privacy/api/policy'

const groups = ['Tất cả', 'Bản nháp', 'Thẩm định', 'Tranh chấp', 'Định danh', 'Chatbox',
  'Tệp tạm', 'PayOS', 'Log', 'Sao lưu', 'Ứng tuyển', 'Billing']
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
  const session = useAuthStore(s => s.sessionScope)
  return <PolicyPanel key={session} session={String(session)} />
}

function PolicyPanel({ session }: { session: string }) {
  const nav = useAdminNav()
  const [params, setParams] = useSearchParams()
  const [group, setGroup] = useState(0)
  const view = params.get('view') === 'requests' ? 'Yêu cầu xóa'
    : params.get('view') === 'monitoring' ? 'Giám sát' : 'Chính sách'
  const [history, setHistory] = useState(false)
  const [editing, setEditing] = useState<{ entry: Entry; initial: number; version: number }>()
  const query = useQuery({ queryKey: ['private', 'local-privacy', session], gcTime: 0, refetchInterval: 60000, queryFn: ({ signal }) => readPolicy(signal), retry: false })
  const data = query.isError ? undefined : query.data
  const saved = () => { setEditing(undefined); setHistory(true); void query.refetch() }
  const review = useMutation({ mutationFn: reviewPolicy, onSuccess: saved })
  return <AdminLayout {...nav} section="dataPolicy" breadcrumb={title}>
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <span className="rounded-md bg-muted px-3 py-1 text-sm">Local · Dữ liệu giả · v{data?.version ?? '—'}</span>
      </header>
      <nav className="flex flex-wrap gap-4 border-b" aria-label="Quản lý dữ liệu">
        {['Chính sách', 'Yêu cầu xóa', 'Giám sát'].map(name => <button key={name}
          type="button" className={'border-b-2 px-1 py-3 ' + (view === name ? 'border-primary font-semibold' : 'border-transparent')}
          aria-pressed={view === name} onClick={() => { setEditing(undefined)
            setParams(name === 'Yêu cầu xóa' ? { view: 'requests' }
              : name === 'Giám sát' ? { view: 'monitoring' } : {}) }}>{name}</button>)}
      </nav>
      {view !== 'Chính sách' && data && <PrivacyOperations actor={data.actor} canOperate={data.canOperate} queue={view === 'Yêu cầu xóa'} />}
      {view === 'Chính sách' && <div className="flex flex-wrap gap-2">
        <button className={button} onClick={() => { setHistory(!history); setEditing(undefined) }}>
          {history ? 'Xem cấu hình' : 'Lịch sử và phê duyệt'}</button>
        <button className={button} onClick={() => { setEditing(undefined); void query.refetch() }}>Tải lại</button>
      </div>}
      {query.isLoading && <p>Đang tải chính sách…</p>}
      {query.isError && <p role="alert">Không tải được chính sách. Kiểm tra quyền và cấu hình FIX-06 local.</p>}
      {editing && view === 'Chính sách' && data?.canEdit && editing.version !== data.version &&
        <p role="alert">Chính sách đã thay đổi. Tải lại trước khi sửa.</p>}
      {editing && view === 'Chính sách' && data?.canEdit && editing.version === data.version && <Editor key={editing.entry.rule.key + editing.version + editing.initial}
        {...editing} close={() => setEditing(undefined)} saved={saved} />}
      {review.isError && <p role="alert">Không thể duyệt. Kiểm tra quyền, phiên bản và thời gian báo trước. Nếu số liệu đã đổi, từ chối đề xuất và lập lại bản kiểm kê.</p>}
      {view === 'Chính sách' && data && (history ? <section className="space-y-3">
        {!data.changes.length && <p>Chưa có thay đổi.</p>}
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
      </section> : <>
        <label className="block max-w-xs">Nhóm dữ liệu
          <select className={input} value={group} onChange={e => setGroup(Number(e.target.value))}>
            {groups.map((name, index) => <option key={name} value={index}>{name}</option>)}
          </select>
        </label>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted"><tr>{['Tham số', 'Mốc tính', 'Áp dụng', 'Phiên bản tham số', 'Hiệu lực', 'Mặc định', 'Giới hạn', ''].map(label =>
              <th scope="col" className="p-3" key={label}>{label}</th>)}</tr></thead>
            <tbody>{data.rules.filter(row => !group || row.rule.group === group).map(entry => {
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
                <td className="p-3">{data.canEdit && <button className={button} onClick={() => {
                  setEditing({ entry, initial: entry.current, version: data.version }); window.scrollTo(0, 0)
                }}>Sửa</button>}</td>
              </tr>
            })}</tbody>
          </table>
        </div>
      </>)}
    </div>
  </AdminLayout>
}
