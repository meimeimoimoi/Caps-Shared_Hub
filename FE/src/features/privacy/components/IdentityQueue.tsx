import { useAuthStore } from '@/features/auth'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import {
  readIdentityQueue,
  recordResponseWindow,
  type IdentityReview,
} from '../api/policy'

const labels = {
  IDENTITY_FRONT: 'Mặt trước CCCD',
  IDENTITY_BACK: 'Mặt sau CCCD',
  PASSPORT: 'Hộ chiếu',
  pending: 'Chờ xác minh',
  'pending-warning': 'Chờ xác minh quá hạn nhắc',
  'review-required': 'Đến hạn rà soát',
  'response-required': 'Chưa ghi hạn giải trình',
  'awaiting-response': 'Đã ghi hạn giải trình',
  'response-ended': 'Đã hết hạn giải trình',
}
const date = (value: string) =>
  new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })

function ReviewRow({
  item,
  refresh,
}: {
  item: IdentityReview
  refresh: () => void
}) {
  const [time, setTime] = useState('')
  const save = useMutation({
    mutationFn: recordResponseWindow,
    onSettled: refresh,
    retry: false,
  })
  const end = Date.parse(time + ':00+07:00')
  const invalid = !Number.isFinite(end) || end < Date.parse(item.anchor)
  return (
    <li className="space-y-3 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">
          {labels[item.kind]} · Hồ sơ{' '}
          <span className="font-mono">{item.application.slice(0, 12)}</span>
        </h3>
        <span>
          {labels[item.stage]}
          {item.held && ' · Đang có lệnh giữ'}
        </span>
      </div>
      <p className="text-sm">
        Phiên bản {item.version.slice(0, 12)} ·{' '}
        {item.stage.startsWith('response-') ||
        item.stage === 'awaiting-response'
          ? 'Quyết định'
          : 'Nộp'}{' '}
        lúc {date(item.anchor)}
        {item.deadline && ' · Hạn ' + date(item.deadline)}
      </p>
      {item.canRecord && item.stage === 'response-required' && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (invalid || save.isPending || save.isSuccess) return
            const action = item.held
              ? 'Ảnh tiếp tục được giữ theo lệnh đang có.'
              : end <= Date.now()
                ? 'Hạn đã qua. Ảnh có thể bị xóa ngay.'
                : 'Hết hạn, ảnh sẽ được xét xóa.'
            if (
              window.confirm(
                'Xác nhận hạn giải trình ' +
                  date(new Date(end).toISOString()) +
                  ' theo giờ Việt Nam? ' +
                  action
              )
            )
              save.mutate({ item, end: new Date(end).toISOString() })
          }}
        >
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm">
              Hạn giải trình theo giờ Việt Nam
              <input
                className="bg-background rounded-md border px-3 py-2"
                type="datetime-local"
                value={time}
                onChange={(event) => setTime(event.target.value)}
                required
                disabled={save.isPending || save.isSuccess}
              />
            </label>
            <button
              className="btn btn-primary"
              disabled={invalid || save.isPending || save.isSuccess}
            >
              {save.isPending ? 'Đang ghi…' : 'Ghi hạn giải trình'}
            </button>
          </div>
          {time && invalid && (
            <p role="alert">
              Hạn giải trình phải từ thời điểm ra quyết định trở đi.
            </p>
          )}
          {save.isError && (
            <p role="alert">
              Không ghi được hạn. Hãy kiểm tra lại quyền và phiên bản hồ sơ.
            </p>
          )}
          {save.isSuccess && <p role="status">Đã ghi hạn giải trình.</p>}
        </form>
      )}
      {!item.canRecord && item.stage === 'response-required' && (
        <p>Chờ người phê duyệt độc lập ghi hạn.</p>
      )}
    </li>
  )
}

export function IdentityQueue({ actor }: { actor: string }) {
  const session = useAuthStore(s => s.sessionScope)
  const result = useQuery({
    queryKey: ['private', 'identity-review', actor, session],
    queryFn: ({ signal }) => readIdentityQueue(signal),
    gcTime: 0,
    retry: false,
    refetchInterval: 30000,
  })
  return (
    <section className="rounded-xl border px-4 pt-4">
      <h2 className="font-semibold">Hạn xử lý giấy tờ định danh</h2>
      {result.isError ? (
        <p className="py-4" role="alert">
          Không đọc được danh sách định danh.
        </p>
      ) : !result.data?.length ? (
        <p className="py-4">
          {result.isPending ? 'Đang tải…' : 'Không có giấy tờ cần xử lý.'}
        </p>
      ) : (
        <ul className="divide-y">
          {result.data.map((item) => (
            <ReviewRow
              key={[
                actor,
                item.version,
                item.anchor,
                item.stage,
                item.canRecord,
              ].join('/')}
              item={item}
              refresh={() => {
                void result.refetch()
              }}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
