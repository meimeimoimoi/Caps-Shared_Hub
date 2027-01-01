import { useQuery } from '@tanstack/react-query'
import { CircleCheck, Database, Download, FileText, MessageSquare, Users } from 'lucide-react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useAuthStore } from '@/features/auth'
import { ApiError } from '@/lib/api-client'
import { readScope, type Evidence, type Erasure } from '../api/policy'

const places = {
  Chatbox: 'Hội thoại AI',
  Backup: 'Kho sao lưu',
  Recipient: 'Người nhận tài liệu',
  Download: 'Tệp đã tải xuống',
}
const icons = { Chatbox: MessageSquare, Backup: Database, Recipient: Users, Download }
const labels = {
  NotPresent: 'Không có tài liệu',
  Confirmed: 'Đã xác nhận xóa',
  Pending: 'Chưa xác định',
  Retained: 'Cần lưu giữ',
  OutsideControl: 'Ngoài quyền kiểm soát',
}
const locations = Object.keys(places) as Evidence['location'][]

export function ErasureReview({ item, status, onClose }: { item: Erasure; status: string; onClose: () => void }) {
  const session = useAuthStore(s => s.sessionScope)
  const detail = useQuery({
    queryKey: ['private', 'erasure-review', session, item.id],
    queryFn: ({ signal }) => readScope(item.id, signal),
    retry: false,
    gcTime: 0,
  })
  const snapshot = detail.data
  return <Modal title="Chi tiết yêu cầu xóa" size="md" onClose={onClose}
    titleAddon={<HelpTip label="Phạm vi xử lý">Hệ thống xử lý tệp trong hồ sơ sau khi khách hàng xác nhận. Kết quả này không xác nhận việc xóa trên thiết bị cá nhân hay kho sao lưu.</HelpTip>}
    footer={<button type="button" className="btn btn-secondary" onClick={onClose}>Đóng</button>}>
    <div className="mt-5 space-y-4 text-sm">
      <div className="bg-sunken flex flex-wrap items-center gap-3 rounded-xl p-3">
        <FileText className="text-accent-text" size={20} aria-hidden />
        <strong className="min-w-32 flex-1 wrap-anywhere">{item.documentTitle?.trim() || 'Chưa có tên tài liệu'}</strong>
        <StatusBadge status={{ label: status, tone: item.held || item.retained ? 'warning' : item.manual ? 'danger' : item.isComplete ? 'success' : 'info' }} />
      </div>
      {detail.isPending ? <p>Đang kiểm tra…</p> : detail.isError ? <p role="alert">
        {detail.error instanceof ApiError && detail.error.status === 403
          ? 'Tài khoản này không có quyền xem chi tiết.' : 'Không tải được chi tiết yêu cầu.'}
      </p> : snapshot && <ul className="border-border-subtle divide-border-subtle divide-y rounded-xl border px-4">
        {locations.map(location => {
          const Icon = icons[location]
          const previous = snapshot.copies.filter(copy => copy.location === location)
          const absent = snapshot.absent?.includes(location) && previous.length === 0
          const result = previous.length
            ? [...new Set(previous.map(copy => labels[copy.state]))].join(' · ')
            : absent ? location === 'Chatbox' ? 'Không có hội thoại' : 'Không có hồ sơ đã gửi'
            : location === 'Download' ? 'Ngoài phạm vi kiểm tra'
            : location === 'Backup' ? 'Chưa kết nối' : 'Chưa xác định'
          return <li key={location} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span className="flex items-center gap-2 font-medium"><Icon size={17} aria-hidden />{places[location]}
              {previous.length > 0 && <HelpTip label="Nguồn kết quả">Kết quả được ghi nhận trước đây.</HelpTip>}
              {location === 'Download' && snapshot.caseFileOpened && <HelpTip label="Lịch sử mở tệp">Có lượt mở tệp trong hồ sơ. Hệ thống không xác định được tệp có được lưu trên thiết bị hay không.</HelpTip>}
            </span>
            <span className={absent ? 'text-success flex items-center gap-1.5' : 'text-fg-muted'}>
              {absent && <CircleCheck size={16} aria-hidden />}{result}
            </span>
          </li>
        })}
      </ul>}
    </div>
  </Modal>
}