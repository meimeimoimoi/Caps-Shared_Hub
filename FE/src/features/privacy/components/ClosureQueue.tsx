import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useAuthStore } from '@/features/auth'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { closureQueue, decideClosure } from '../api/closure'

const labels: Record<string, string> = {
  Storage: 'Kho tệp',
  Recovery: 'Phục hồi',
  Extension: 'Gia hạn',
  ComplexReview: 'Hồ sơ cần rà soát thêm',
  MultipleSources: 'Đối chiếu nhiều nguồn',
  InventoryVerified: 'Đã đối chiếu tất cả bản gốc và bản dẫn xuất trong kho',
  RestoreVerified: 'Đã kiểm tra bản phục hồi và xác nhận hết bản sao cần xóa',
}
const button = 'rounded-md border px-3 py-2 disabled:opacity-50'
const date = (value: string) =>
  new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
export function ClosureQueue({ actor }: { actor: string }) {
  const session = useAuthStore(s => s.sessionScope)
  const result = useQuery({
    queryKey: ['private', 'closure-inbox', actor, session],
    queryFn: ({ signal }) => closureQueue(signal),
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
  })
  const [service, select] = useState('Extension')
  const [reason, pick] = useState('ComplexReview')
  const mutation = useMutation({
    mutationFn: decideClosure,
    onSettled: () => {
      void result.refetch()
    },
  })
  if (result.isError)
    return (
      <p role="alert">
        Không đọc được yêu cầu đóng tài khoản. Kiểm tra quyền xử lý của bạn.
      </p>
    )
  if (!result.data)
    return result.isPending ? (
      <p role="status">Đang tải yêu cầu…</p>
    ) : (
      <EmptyState appearance="accent" title="Chưa có yêu cầu đóng tài khoản" />
    )
  const { progress, reviews, canReview, canPropose, actor: staff } = result.data
  const { ticket, pending, completeBy, extendedDays } = progress
  const actions = ['Extension', 'Storage', 'Recovery'].filter(
    (action) =>
      !reviews.some((r) => r.service === action) &&
      (action === 'Extension'
        ? pending.length > 0 &&
          !extendedDays &&
          Date.parse(completeBy) > Date.now()
        : action === 'Storage'
          ? pending.includes('Storage') &&
            !pending.some((s) =>
              ['Expert', 'Workflow', 'Notification'].includes(s)
            )
          : pending.length === 1 && pending.includes('Recovery'))
  )
  const current = actions.includes(service) ? service : actions[0]
  const proofs = (result.data.proofs ?? []).filter((p) => p.service === current)
  const basis =
    current === 'Extension'
      ? reason
      : current === 'Storage'
        ? 'InventoryVerified'
        : 'RestoreVerified'
  const remaining = Date.parse(completeBy) - Date.now()
  return (
    <section className="space-y-3 rounded-xl border p-4">
      <h2 className="font-semibold">Đóng tài khoản · {ticket.slice(0, 12)}</h2>
      <p>
        Hạn phản hồi {date(progress.acknowledgeBy)} · Hạn xử lý{' '}
        {date(completeBy)}
      </p>
      {pending.length > 0 && remaining <= 2 * 86400000 && (
        <p role="alert">
          {remaining < 0 ? 'Đã quá hạn xử lý' : 'Còn dưới hai ngày để xử lý'}
        </p>
      )}
      <p>
        {pending.length
          ? 'Đang chờ ' + pending.map((s) => labels[s] ?? s).join(', ')
          : 'Đã hoàn tất'}
      </p>
      {reviews.map((r) => (
        <article className="space-y-2 border-t pt-2" key={r.id}>
          <h3>
            {labels[r.service]} {r.days > 0 && r.days + ' ngày'} ·{' '}
            {labels[r.reason]}
          </h3>
          <p className="break-all">Mã biên nhận {r.evidence}</p>
          {canReview && staff !== r.author ? (
            <div className="flex gap-3">
              {[true, false].map((approve) => (
                <button
                  className={button}
                  key={String(approve)}
                  disabled={mutation.isPending}
                  onClick={() => {
                    if (
                      !approve ||
                      window.confirm(
                        'Bạn đã kiểm tra độc lập biên nhận này và xác nhận đúng phạm vi?'
                      )
                    )
                      mutation.mutate({
                        ticket,
                        id: r.id,
                        service: r.service,
                        days: r.days,
                        reason: r.reason,
                        evidence: r.evidence,
                        approve,
                      })
                  }}
                >
                  {approve ? 'Xác nhận đã đối chiếu' : 'Từ chối'}
                </button>
              ))}
            </div>
          ) : (
            <p>Chờ người khác kiểm tra.</p>
          )}
        </article>
      ))}
      {canPropose && current && (
        <form
          key={current}
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            mutation.mutate({
              ticket,
              id: '00000000-0000-0000-0000-000000000000',
              service: current,
              reason: basis,
              evidence: String(data.get('evidence')),
              days: Number(data.get('days') ?? 0),
              approve: null,
            })
          }}
        >
          <label>
            Đề xuất
            <select
              className="block rounded border p-2"
              value={current}
              onChange={(e) => select(e.target.value)}
            >
              {actions.map((s) => (
                <option value={s} key={s}>
                  {labels[s]}
                </option>
              ))}
            </select>
          </label>
          {current === 'Extension' ? (
            <>
              <label>
                Số ngày
                <input
                  required
                  className="block w-24 rounded border p-2"
                  type="number"
                  name="days"
                  min={1}
                  max={20}
                />
              </label>
              <label>
                Lý do
                <select
                  className="block rounded border p-2"
                  value={reason}
                  onChange={(e) => pick(e.target.value)}
                >
                  {['ComplexReview', 'MultipleSources'].map((s) => (
                    <option key={s} value={s}>
                      {labels[s]}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <label>
              <input required type="checkbox" /> {labels[basis]}
            </label>
          )}
          {current === 'Extension' ? (
            <label>
              Mã biên nhận (UUID)
              <input
                className="block rounded border p-2"
                autoComplete="off"
                name="evidence"
                required
                pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"
              />
            </label>
          ) : proofs.length > 0 ? (
            <label>
              Biên nhận đã đối chiếu
              <select
                name="evidence"
                defaultValue=""
                required
                className="block max-w-full rounded border p-2"
              >
                <option value="" disabled>
                  Chọn biên nhận
                </option>
                {proofs.map((p) => (
                  <option key={p.evidence} value={p.evidence}>
                    {date(p.checkedAt)} · {p.evidence}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p role="status">Chưa có biên nhận hợp lệ cho bước này.</p>
          )}
          <button
            className={button}
            disabled={
              mutation.isPending || (current !== 'Extension' && !proofs.length)
            }
          >
            Gửi kiểm tra độc lập
          </button>
        </form>
      )}
      {mutation.isError && (
        <p role="alert">
          Chưa lưu được quyết định. Kiểm tra quyền, biên nhận và hạn xử lý.
        </p>
      )}
    </section>
  )
}
