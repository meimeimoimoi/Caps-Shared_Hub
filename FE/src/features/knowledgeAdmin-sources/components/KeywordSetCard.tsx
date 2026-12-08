import { Link } from 'react-router-dom'
import { Clock3, Pencil } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { formatDateTime } from '@/lib/utils'
import type { KeywordSetInfo } from '../types'

/** Compact summary of the saved keyword configuration and its last update. */
export function KeywordSetCard({
  info,
  error,
}: {
  info?: KeywordSetInfo
  error?: string
}) {
  const groups = info?.set.groups ?? []
  const enabled = groups.filter((group) => group.enabled).length
  return (
    <section
      className="paper flex h-full min-w-0 flex-col shadow-none"
      aria-labelledby="keyword-set"
    >
      <div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
        <div className="flex items-center gap-2">
          <h2
            id="keyword-set"
            className="text-fg-strong text-base font-semibold"
          >
            Bộ từ khóa
          </h2>
          <HelpTip label="Về bộ từ khóa">
            Dùng khi chạy thu thập với lựa chọn “Bộ từ khóa đầy đủ”: tìm toàn bộ
            kết quả của mỗi từ khóa và giữ văn bản có tiêu đề phù hợp. Các số
            hiệu ưu tiên được tìm trực tiếp.
          </HelpTip>
        </div>
        <Link
          to="/knowledge/sources/keywords"
          aria-label="Chỉnh sửa bộ từ khóa"
          className="text-accent-text hover:bg-accent-soft focus-visible:outline-accent rounded-control inline-flex min-h-11 items-center gap-2 px-3 text-sm font-semibold no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <Pencil size={16} aria-hidden="true" />
          Chỉnh sửa
        </Link>
      </div>
      {info ? (
        <>
          <dl className="grid flex-1 grid-cols-1 gap-4 p-5 text-sm sm:grid-cols-3 sm:gap-3">
            {[
              {
                label: 'Nhóm đang bật',
                value: enabled,
                total: groups.length,
                help: 'Số nhóm từ khóa được bật trên tổng số nhóm đã cấu hình.',
              },
              {
                label: 'Lượt tìm',
                value: info.searchCount,
                help: 'Số lượt tìm kiếm dự kiến khi sử dụng toàn bộ bộ từ khóa.',
              },
              {
                label: 'Số hiệu ưu tiên',
                value: info.set.seeds.length,
                help: 'Các số hiệu văn bản được tìm trực tiếp khi chạy bộ từ khóa đầy đủ.',
              },
            ].map((item) => (
              <div key={item.label} className="min-w-0">
                <dt className="text-fg-muted flex items-center gap-1 text-xs font-medium">
                  {item.label}
                  <HelpTip label={`Về ${item.label.toLowerCase()}`}>
                    {item.help}
                  </HelpTip>
                </dt>
                <dd className="text-fg-strong num mt-2 text-2xl font-semibold">
                  {item.value.toLocaleString('vi-VN')}
                  {item.total !== undefined && (
                    <span className="text-fg-muted ml-1 text-sm font-normal">
                      / {item.total.toLocaleString('vi-VN')}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <div className="border-border-subtle mt-auto flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 text-xs">
            <span className="text-fg-muted inline-flex items-center gap-1.5">
              <Clock3 size={14} aria-hidden="true" />
              {info.updatedAt
                ? `Cập nhật ${formatDateTime(info.updatedAt)}`
                : 'Chưa có lần chỉnh sửa'}
            </span>
            <StatusBadge
              status={
                info.isDefault
                  ? { label: 'Bộ mặc định', tone: 'neutral' }
                  : { label: 'Đã tùy chỉnh', tone: 'info' }
              }
              className="text-xs"
            />
          </div>
        </>
      ) : error ? (
        <p role="alert" className="text-danger p-5 text-sm">
          Không tải được bộ từ khóa. Vui lòng tải lại trang để thử lại.
        </p>
      ) : (
        <div
          role="status"
          aria-label="Đang tải bộ từ khóa"
          className="grid flex-1 grid-cols-3 gap-4 p-5"
        >
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-3" aria-hidden="true">
              <span className="bg-sunken block h-3 w-full animate-pulse rounded motion-reduce:animate-none" />
              <span className="bg-sunken block h-7 w-12 animate-pulse rounded motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
