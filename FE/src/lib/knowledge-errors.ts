// ingestion and workflow answer in English; these are the codes a knowledge admin can meet
const MESSAGES: Record<string, string> = {
  DOCUMENT_NOT_FOUND: 'Không tìm thấy văn bản này.',
  SOURCE_NOT_FOUND: 'Không tìm thấy văn bản pháp luật này.',
  INVALID_VBPL_SELECTION: 'Chọn từ 1 đến 50 văn bản hợp lệ trên VBPL.',
  INVALID_SEARCH_KEYWORD: 'Nhập từ khóa từ 1 đến 200 ký tự.',
  VBPL_SEARCH_UNAVAILABLE: 'Chưa thể tìm kiếm trên VBPL. Vui lòng thử lại sau.',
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
  AI_SERVICE_UNAVAILABLE:
    'Dịch vụ AI hiện chưa sẵn sàng. Vui lòng thử lại sau.',
  TEMPLATE_FILE_NOT_FOUND: 'Phiên bản này chưa có file mẫu.',
  TEMPLATE_NO_DRAFT: 'Mẫu không có bản nháp có thể chỉnh sửa hoặc gửi duyệt.',
  TEMPLATE_CHANGED: 'Phiên bản đã thay đổi. Tải lại mẫu để xem nội dung mới nhất.',
  TEMPLATE_INVALID: 'Kiểm tra thông tin mẫu, lĩnh vực và lựa chọn hồ sơ đi kèm.',
  CHECKLIST_INVALID: 'Kiểm tra lại danh mục hồ sơ và mức yêu cầu của từng tài liệu.',
  TEMPLATE_TAX_YEAR_INVALID: 'Nhập năm tính thuế từ 2000 đến 2100.',
}

type UploadGuidance = { reason: string; action: string; detail: string }

const uploadMessages: Record<string, UploadGuidance> = {
  TEMPLATE_FILE_INVALID: {
    reason: 'Tệp mẫu cần ở định dạng Word.',
    action: 'Lưu thành bản .docx mới',
    detail: 'trong Word, rồi tải lại.',
  },
  WORKFLOW_TEMPLATE_FORMAT_INVALID: {
    reason: 'Không đọc được định dạng Word của tệp.',
    action: 'Lưu thành bản .docx mới',
    detail: 'trong Word, rồi tải lại.',
  },
  WORKFLOW_TEMPLATE_LEGACY_DRAWING: {
    reason: 'Tệp có đồ họa Word kiểu cũ.',
    action: 'Lưu thành bản .docx mới',
    detail: 'trong Word, rồi kiểm tra lại bố cục trước khi tải lên.',
  },
  WORKFLOW_TEMPLATE_EMBEDDED_FONT: {
    reason: 'Tệp có phông chữ nhúng chưa được hỗ trợ.',
    action: 'Tắt Nhúng phông chữ vào tệp',
    detail: 'trong Tệp → Tùy chọn → Lưu của Word, rồi lưu bản .docx mới.',
  },
  WORKFLOW_TEMPLATE_UNSAFE: {
    reason: 'Tệp có cấu trúc Word chưa được hỗ trợ.',
    action: 'Lưu thành bản .docx mới',
    detail: 'trong Word rồi thử lại.',
  },
  WORKFLOW_EXPORT_UNAVAILABLE: {
    reason: 'Bộ kiểm tra tệp Word đang tạm thời không hoạt động.',
    action: 'Thử lưu bản nháp lại',
    detail: 'sau ít phút.',
  },
  FILE_SCAN_UNAVAILABLE: {
    reason: 'Dịch vụ quét tệp đang tạm thời không hoạt động.',
    action: 'Thử lưu bản nháp lại',
    detail: 'sau ít phút.',
  },
  FILE_SCAN_REJECTED: {
    reason: 'Tệp Word không qua bước quét an toàn.',
    action: 'Dùng một tệp Word khác.',
    detail: '',
  },
}

export function knowledgeUploadGuidance(
  code?: string,
  details?: unknown,
  status?: number,
): UploadGuidance | undefined {
  if (code === 'WORKFLOW_TEMPLATE_TOO_LARGE' || status === 413) {
    const values = details && typeof details === 'object'
      ? (details as Record<string, unknown>).maxFileBytes
      : undefined
    const value = Array.isArray(values) ? values[0] : undefined
    const bytes = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0
    const limit = Number.isSafeInteger(bytes) && bytes > 0
      ? new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(bytes / 1024 ** 2) + ' MB'
      : undefined
    return {
      reason: limit ? `Tệp vượt giới hạn ${limit}.` : 'Tệp vượt giới hạn dung lượng.',
      action: 'Nén ảnh hoặc tách riêng trang biểu mẫu',
      detail: 'rồi tải lại.',
    }
  }
  return code && Object.hasOwn(uploadMessages, code) ? uploadMessages[code] : undefined
}
/** The Vietnamese text of a failed knowledge request; never the raw English or axios message */
export function knowledgeErrorText(
  message: string,
  status?: number,
  code?: string,
  details?: unknown,
): string {
  const guidance = knowledgeUploadGuidance(code, details, status)
  if (guidance) return [guidance.reason, guidance.action, guidance.detail].filter(Boolean).join(' ')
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
