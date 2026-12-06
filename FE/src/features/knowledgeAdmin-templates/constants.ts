import type { SchemaField } from '@/features/drafting/types'

export const TEMPLATE_STATUS = {
  ACTIVE: { label: 'Đang dùng', tone: 'success' },
  INACTIVE: { label: 'Tạm ngưng', tone: 'neutral' },
} as const

/* Nhãn tiếng Việt cho mã nhóm template phía soạn nháp */
export const TEMPLATE_CATEGORY: Record<string, string> = {
  Explanation: 'Giải trình',
  Finalization: 'Quyết toán',
  Refund: 'Hoàn thuế',
  Incentive: 'Ưu đãi',
}

export const FIELD_TYPE: Record<SchemaField['type'], string> = {
  text: 'Chữ',
  textarea: 'Đoạn văn',
  money: 'Số tiền',
  date: 'Ngày',
  year: 'Năm',
  select: 'Lựa chọn',
  checkbox: 'Ô đánh dấu',
}

export const FILL_MODE: Record<NonNullable<SchemaField['fillMode']>, string> = {
  user_input: 'Người dùng nhập',
  computed: 'Tính theo công thức',
  legal_basis: 'Căn cứ pháp lý đã kiểm định',
  ai_narrative: 'AI viết lời',
}

/** The roles workflow accepts (FieldSemanticRole); each may tag one field, except expense lines */
export const SEMANTIC_ROLE: Record<string, string> = {
  revenue: 'Doanh thu',
  profit_before_tax: 'Lợi nhuận kế toán trước thuế',
  deductible_expense: 'Chi phí được trừ',
  non_deductible_expense: 'Chi phí không được trừ',
  expense_amount: 'Số tiền một khoản chi',
  assessable_income: 'Thu nhập chịu thuế',
  exempt_income: 'Thu nhập miễn thuế',
  loss_carryforward: 'Lỗ được chuyển',
  taxable_income: 'Thu nhập tính thuế',
  tax_rate: 'Thuế suất (%)',
  tax_amount: 'Thuế TNDN phải nộp',
}

/** Topics offered on the create page; the admin can still type others. shortcut: CIT only, add other taxes here or move to the server when they get templates */
export const LEGAL_TOPICS = [
  'quyết toán thuế TNDN',
  'chi phí được trừ',
  'thu nhập chịu thuế',
  'chuyển lỗ',
  'ưu đãi thuế TNDN',
  'chuyển nhượng bất động sản',
  'phân bổ thuế cho đơn vị phụ thuộc',
  'giao dịch liên kết',
  'khai bổ sung',
]
