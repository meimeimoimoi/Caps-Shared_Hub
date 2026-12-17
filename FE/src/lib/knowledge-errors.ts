// ingestion and workflow answer in English; these are the codes a knowledge admin can meet
const MESSAGES: Record<string, string> = {
  DOCUMENT_NOT_FOUND: 'Không tìm thấy văn bản này.',
  SOURCE_NOT_FOUND: 'Không tìm thấy văn bản pháp luật này.',
  CRAWL_JOB_NOT_FOUND: 'Không tìm thấy lượt thu thập này.',
  TEMPLATE_NOT_FOUND: 'Không tìm thấy mẫu văn bản này.',
  CRAWL_JOB_NOT_RUNNING: 'Lượt thu thập đã kết thúc.',
  CRAWL_ALREADY_RUNNING:
    'Đang có một lần thu thập chạy. Chờ chạy xong rồi thử lại.',
  DOCUMENT_NOT_PENDING: 'Văn bản đã được duyệt hoặc từ chối trước đó.',
  DOCUMENT_NOT_PARSED:
    'Văn bản chưa bóc tách xong nên chưa duyệt được. Kiểm tra crawler worker rồi thử lại.',
  DOCUMENT_PARSE_FAILED: 'Văn bản bóc tách lỗi nên không thể index.',
  DOCUMENT_NOT_INDEX_FAILED:
    'Chỉ thử lại được văn bản lỗi index; văn bản lỗi bóc tách cần tải lên lại.',
  INDEX_RETRY_EXCEEDED: 'Đã thử lại index quá số lần cho phép.',
  REPROCESS_UPLOAD_ONLY:
    'Chỉ bóc tách lại được văn bản tải lên; văn bản thu thập cần chạy thu thập lại.',
  DOCUMENT_NOT_INDEXED: 'Chỉ ngừng sử dụng được văn bản đang dùng (đã index).',
  COLLECTION_DOCUMENT_HAS_VERSION:
    'Văn bản này có bản ghi trong kho; xoá ở Phiên bản trong kho để gỡ cả bản ghi lẫn vector.',
  DOCUMENT_FILE_NOT_STORED:
    'Chỉ văn bản tải lên có file gốc; văn bản thu thập xem tại trang nguồn.',
  INVALID_EFFECTIVE_PERIOD: 'Ngày hết hiệu lực phải sau ngày bắt đầu.',
  METADATA_UPDATE_EMPTY:
    'Chọn ít nhất một thông tin hiệu lực hoặc trạng thái để cập nhật.',
  INVALID_DOCUMENT_STATUS: 'Trạng thái văn bản không hợp lệ.',
  STATUS_REASON_REQUIRED: 'Vui lòng nhập lý do khi thay đổi trạng thái.',
  AI_SERVICE_UNAVAILABLE:
    'Dịch vụ AI hiện chưa sẵn sàng. Vui lòng thử lại sau.',
  TEMPLATE_FILE_INVALID: 'File mẫu phải là file Word (.docx).',
  TEMPLATE_FILE_NOT_FOUND: 'Phiên bản này chưa có file mẫu.',
  TEMPLATE_NO_DRAFT: 'Mẫu không có bản nháp nào để phát hành.',
  TEMPLATE_TAX_YEAR_INVALID: 'Nhập năm tính thuế từ 2000 đến 2100.',
}

/** The Vietnamese text of a failed knowledge request; never the raw English or axios message */
export function knowledgeErrorText(
  message: string,
  status?: number,
  code?: string
): string {
  if (code && MESSAGES[code]) return MESSAGES[code]
  if (status === undefined)
    return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'
  if (status === 403) return 'Bạn không có quyền thực hiện thao tác này.'
  if (status === 429)
    return 'Có quá nhiều yêu cầu. Vui lòng chờ một lát rồi thử lại.'
  // Some rules (the keyword set) already answer in Vietnamese and name the wrong item
  if (/[À-ỹ]/.test(message)) return message
  return status >= 500
    ? 'Máy chủ đang gặp lỗi. Vui lòng thử lại sau.'
    : 'Máy chủ không chấp nhận yêu cầu. Kiểm tra lại thông tin rồi thử lại.'
}
