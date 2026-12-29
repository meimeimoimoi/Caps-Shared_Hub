import { EmptyState } from '@/components/ui/feedback/empty-state'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { IdentityQueue } from './IdentityQueue'
import { ClosureQueue } from './ClosureQueue'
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

export function PrivacyOperations({ queue, canOperate, actor }: {
  queue: boolean; canOperate: boolean; actor: string
}) {
  const user = useAuthStore(s => s.user)
  const session = useAuthStore(s => s.sessionScope)
  const result = useQuery({
    queryKey: ['private', 'privacy-operations', actor, session], gcTime: 0,
    queryFn: ({ signal }) => readOperations(signal), refetchInterval: 30000, retry: false,
  })
  const sweep = useMutation({ mutationFn: runSweep, onSettled: () => { void result.refetch() } })
  if (result.isError) return <p role="alert">Không đọc được dữ liệu vận hành. Kiểm tra môi trường D03.</p>
  if (!result.data) return <p>Đang tải…</p>
  const { requests, events, schedule } = result.data
  if (queue) return <>
    {import.meta.env.DEV && import.meta.env.VITE_FIX06_IDENTITY === 'true' && <IdentityQueue actor={actor} />}
    {import.meta.env.DEV && import.meta.env.VITE_FIX06_CLOSURE === 'true' && hasAnyPermission(user, [Permission.UserManage]) && <ClosureQueue actor={actor} />}
    <section className="overflow-x-auto rounded-xl border">
    <table className="w-full text-left text-sm">
      <thead className="bg-muted"><tr>{['Mã yêu cầu', 'Tiếp nhận', 'Xử lý', 'Lệnh giữ', 'Bản còn lại', 'Thử lại'].map(h =>
        <th key={h} className="p-3">{h}</th>)}</tr></thead>
      <tbody>{requests.map(item => <tr key={item.id} className="border-t">
        <td className="p-3 font-mono" title={item.id}>{item.id.slice(0, 12)}</td>
        <td className="p-3">{date(item.requestedAt)}</td>
        <td className="p-3">{item.held ? 'Đang giữ' : item.manual ? 'Cần can thiệp' : item.retained ? 'Giữ theo chính sách (' + item.retained + ')' : item.isFullyComplete
          ? 'Hoàn tất' : item.isComplete ? 'Chờ bản sao ngoài Workflow' : 'Đang xử lý'}</td>
        <td className="p-3">{item.held}</td><td className="p-3">{item.pending}</td>
        <td className="p-3">{item.nextAttempt ? date(item.nextAttempt) : '—'}</td>
      </tr>)}</tbody>
    </table>
    {!requests.length && <p className="p-4">Chưa ghi nhận yêu cầu xóa.</p>}
  </section></>
  return <section className="space-y-4">
    {schedule && <section className="space-y-3 rounded-xl border p-4">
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
    {sweep.isError && <p role="alert">Lượt dọn chưa hoàn tất. Kiểm tra kho lưu trữ và bản ghi lỗi.</p>}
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
    <section className="space-y-2 rounded-xl border p-4">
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
