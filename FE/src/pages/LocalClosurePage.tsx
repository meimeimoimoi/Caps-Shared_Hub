import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@/features/auth/store/authStore'
import {
  checkObligations,
  submitClosure,
  trackClosure,
  type ClosureProgress,
} from '@/features/privacy/api/closure'

const labels: Record<string, string> = {
  InventoryVerified:
    'Hai người đã đối chiếu biên nhận kiểm kê và xác minh kho tệp',
  RestoreVerified: 'Hai người đã xác minh đối soát bản phục hồi',
  ComplexReview: 'Hồ sơ cần rà soát thêm',
  MultipleSources: 'Cần đối chiếu nhiều nguồn',
  Completed: 'Đã hoàn tất',
  AwaitingObligations: 'Chờ xử lý nghĩa vụ',
  Partial: 'Đã xử lý một phần',
  Received: 'Đã tiếp nhận',
  AuthProfile: 'Tài khoản',
  Expert: 'Chuyên gia',
  Workflow: 'Hồ sơ và hội thoại',
  Billing: 'Thanh toán',
  Notification: 'Thông báo',
  Storage: 'Kho tệp',
  Recovery: 'Bản phục hồi',
  Confirmed: 'Đã xác nhận',
  Review: 'Cần rà soát',
  Held: 'Đang giữ',
  ProfileClearedAccountRestricted: 'Đã dọn thông tin hồ sơ và khóa đăng nhập',
  WalletBalance: 'Ví còn số dư hoặc credit đang giữ',
  Reconciliation: 'Còn giao dịch chờ đối soát',
  FinancialRetention: 'Cần kiểm tra thời hạn lưu chứng từ',
  NoFinancialRecords: 'Không còn dữ liệu tài chính cần giữ',
  InboxClearedAuditSeparate:
    'Đã dọn hộp thư, nhật ký kiểm toán được xử lý riêng',
  ActiveReview: 'Hồ sơ chưa kết thúc hoặc đang tranh chấp',
  CheckDocumentsAndReports: 'Cần rà soát hồ sơ hoặc báo cáo',
  ChatAndTaxProfileCleared: 'Đã dọn hội thoại và thông tin thuế',
  NoExpertProfile: 'Không có hồ sơ chuyên gia',
  ExpertEvidenceAndObligations:
    'Cần kiểm tra minh chứng và nghĩa vụ chuyên gia',
}
const date = (value: string) =>
  new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
const field = 'w-full rounded-lg border p-3 font-mono text-sm'
const button =
  'rounded-lg bg-slate-900 px-4 py-3 font-semibold text-white disabled:opacity-50'
const card = 'space-y-4 rounded-xl border bg-white p-5 shadow-sm'

function Request({ scope }: { scope: string }) {
  const [key] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const check = useQuery({
    queryKey: ['private', 'closure', scope],
    queryFn: ({ signal }) => checkObligations(signal),
    retry: false,
    gcTime: 0,
  })
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !check.isSuccess || check.isFetching) return
    const password = e.currentTarget.elements.namedItem(
      'password'
    ) as HTMLInputElement
    const value = password.value
    password.value = ''
    setBusy(true)
    setError(false)
    try {
      await submitClosure(value, key)
      if (useAuthStore.getState().sessionScope === scope)
        useAuthStore.getState().clearSession()
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className={card} onSubmit={submit}>
      <h2 className="text-xl font-semibold">Gửi yêu cầu</h2>
      {check.isPending && <p role="status">Đang kiểm tra ví và hồ sơ…</p>}
      {check.isError && (
        <p role="alert">
          Chưa kiểm tra được ví hoặc hồ sơ.{' '}
          <button
            type="button"
            className="underline"
            onClick={() => void check.refetch()}
          >
            Thử lại
          </button>
        </p>
      )}
      {check.isSuccess && (
        <div className="rounded-lg bg-slate-50 p-3 tabular-nums">
          <p>
            Số dư {check.data.balance.toLocaleString('vi-VN')} credit · Đang giữ{' '}
            {check.data.held.toLocaleString('vi-VN')} credit
          </p>
          <p>
            Thanh toán đang chờ trong danh sách hiện tại{' '}
            {check.data.pending.toLocaleString('vi-VN')} ₫
          </p>
          <p>
            {check.data.active} hồ sơ đang mở, gồm {check.data.disputes} tranh
            chấp
          </p>
        </div>
      )}
      <p>
        Bạn sẽ bị đăng xuất trên mọi thiết bị và mất quyền truy cập. Hệ thống sẽ
        dọn thông tin cá nhân, hội thoại và tệp đủ điều kiện. Số dư được giữ
        nguyên. Hồ sơ đang xử lý, bằng chứng, chứng từ và bản sao có thể cần lưu
        tiếp.
      </p>
      <label className="block">
        Mã tra cứu riêng tư
        <input
          className={field}
          readOnly
          value={key}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <label className="block">
        Mật khẩu hiện tại
        <input
          className={field}
          type="password"
          name="password"
          autoComplete="current-password"
          required
          maxLength={256}
        />
      </label>
      <label className="block">
        <input type="checkbox" required /> Tôi đã lưu mã ở nơi riêng tư và đồng
        ý đóng tài khoản thử nghiệm ngay.
      </label>
      <button
        type="submit"
        className={button}
        disabled={!check.isSuccess || check.isFetching || busy}
      >
        {busy ? 'Đang gửi…' : 'Đóng tài khoản thử nghiệm'}
      </button>
      {error && (
        <p role="alert">
          Chưa xác nhận được kết quả. Hãy tra cứu bằng mã đã lưu trước khi gửi
          lại.
        </p>
      )}
    </form>
  )
}

function Track() {
  const [progress, setProgress] = useState<ClosureProgress>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function lookup(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const input = e.currentTarget.elements.namedItem('key') as HTMLInputElement
    const key = input.value.trim()
    input.value = ''
    setBusy(true)
    setError(false)
    setProgress(undefined)
    try {
      setProgress(await trackClosure(key))
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className={card} onSubmit={lookup}>
      <h2 className="text-xl font-semibold">Tra cứu sau khi đăng xuất</h2>
      <label className="block">
        Mã tra cứu riêng tư
        <input
          type="password"
          name="key"
          className={field}
          required
          autoComplete="off"
          minLength={36}
          maxLength={36}
        />
      </label>
      <button type="submit" className={button} disabled={busy}>
        {busy ? 'Đang kiểm tra…' : 'Xem tiến độ'}
      </button>
      {error && (
        <p role="alert">Không tra cứu được. Hãy kiểm tra mã và kết nối.</p>
      )}
      {progress && (
        <section aria-live="polite" className="space-y-3">
          <h3 className="font-bold">{labels[progress.status]}</h3>
          <p className="break-all">Mã yêu cầu {progress.ticket}</p>
          <p>
            Hạn phản hồi {date(progress.acknowledgeBy)}
            <br />
            Hạn xử lý {date(progress.completeBy)}
          </p>
          {progress.extendedDays > 0 && (
            <p>
              Đã gia hạn {progress.extendedDays} ngày ·{' '}
              {labels[progress.extensionReason ?? '']}
            </p>
          )}
          {progress.receipts.map((r) => (
            <div key={r.service} className="border-t pt-2">
              <strong>
                {labels[r.service]} · {labels[r.state]}
              </strong>
              <p>{labels[r.reason] ?? 'Đang kiểm tra'}</p>
              {r.recheck && <p>Xét lại từ {date(r.recheck)}</p>}
            </div>
          ))}
          {progress.pending.length > 0 && (
            <p>
              Còn chờ {progress.pending.map((s) => labels[s] ?? s).join(', ')}.
            </p>
          )}
          <p>
            Khi liên hệ quản trị viên, chỉ cung cấp mã yêu cầu. Giữ kín mã tra
            cứu.
          </p>
          <button
            type="button"
            className="underline"
            onClick={() => setProgress(undefined)}
          >
            Ẩn kết quả
          </button>
        </section>
      )}
    </form>
  )
}

export default function LocalClosurePage() {
  const scope = useAuthStore((s) => s.sessionScope)
  const signedIn = useAuthStore((s) => s.isAuthenticated)
  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-10 text-slate-900">
      <h1 className="text-2xl font-bold">Đóng tài khoản thử nghiệm</h1>
      {signedIn && <Request key={scope} scope={scope} />}
      <Track key={'track-' + scope} />
    </main>
  )
}
