import { Link } from 'react-router-dom'
import { Pencil } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { formatDateTime } from '@/lib/utils'
import type { KeywordSetInfo } from '../types'

/* Summary of the crawl keyword set on the sources page, with the way to the editor */
export function KeywordSetCard({
  info,
  error,
}: {
  info?: KeywordSetInfo
  error?: string
}) {
  const groups = info?.set.groups ?? []
  return (
    <section
      className="paper h-full min-w-0 p-5 shadow-none"
      aria-labelledby="keyword-set"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2
            id="keyword-set"
            className="text-fg-strong text-base font-semibold"
          >
            Bộ từ khoá
          </h2>
          <HelpTip label="Về Bộ từ khoá">
            Dùng khi chạy thu thập với lựa chọn "Bộ từ khoá đầy đủ": mỗi từ khoá
            được tìm hết kết quả, chỉ giữ văn bản có tên chứa từ khoá; các số
            hiệu được lấy chắc chắn.
          </HelpTip>
        </div>
        <Link
          to="/knowledge/sources/keywords"
          className="btn btn-press btn-secondary no-underline"
        >
          <Pencil size={16} aria-hidden="true" />
          Sửa bộ từ khoá
        </Link>
      </div>
      {info ? (
        <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-4 text-sm">
          <div>
            <dt className="text-fg-muted">Nhóm đang bật</dt>
            <dd className="num text-fg-strong mt-1 font-medium">
              {groups.filter((g) => g.enabled).length}/{groups.length}
            </dd>
          </div>
          <div>
            <dt className="text-fg-muted">Lượt tìm</dt>
            <dd className="num text-fg-strong mt-1 font-medium">
              {info.searchCount}
            </dd>
          </div>
          <div>
            <dt className="text-fg-muted">Số hiệu ưu tiên</dt>
            <dd className="num text-fg-strong mt-1 font-medium">
              {info.set.seeds.length}
            </dd>
          </div>
          <div>
            <dt className="text-fg-muted">Cập nhật</dt>
            <dd className="num text-fg-strong mt-1 font-medium">
              {info.isDefault || !info.updatedAt
                ? 'Bộ mặc định'
                : formatDateTime(info.updatedAt)}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-fg-muted mt-3 text-sm">{error ?? 'Đang tải…'}</p>
      )}
    </section>
  )
}
