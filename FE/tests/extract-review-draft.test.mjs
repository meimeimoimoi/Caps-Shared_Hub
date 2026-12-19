import test from 'node:test'
import assert from 'node:assert/strict'
import { extractDraftFromBlocks, mapDraftToTemplateFields } from '../src/features/review-case/utils/extractDraft.ts'
import { fieldsFromDocx } from '../src/features/knowledgeAdmin-templates/utils/docxFields.ts'
import { readTaxAllocationCells } from '../src/features/review-case/utils/taxAllocationTable.ts'

const fields = [
  { id: 'year', label: '[01] Kỳ tính thuế', type: 'year' },
  { id: 'start', label: 'Từ ngày', type: 'date' },
  { id: 'end', label: 'Đến ngày', type: 'date' },
  { id: 'ratio', label: '[05] Tỷ lệ (%)', type: 'text' },
  { id: 'contractNumber', label: '[10] Hợp đồng dịch vụ làm thủ tục về thuế', type: 'text' },
  { id: 'contractDate', label: '[10] Hợp đồng dịch vụ làm thủ tục về thuế', type: 'date' },
]

test('exports values without repeating words or symbols from the form', () => {
  const draft = extractDraftFromBlocks([
    '[01] Kỳ tính thuế: Năm 2025 Từ ....../....../...... đến ....../....../......',
    '[05] Tỷ lệ (%): 99 %',
    '[10] Hợp đồng dịch vụ làm thủ tục về thuế: Số HD123ngày',
  ])
  assert.deepEqual(mapDraftToTemplateFields(draft, fields), {
    year: '2025',
    ratio: '99',
    contractNumber: 'HD123',
  })
})

test('keeps filled tax-period dates and the contract date in their own fields', () => {
  const draft = extractDraftFromBlocks([
    '[01] Kỳ tính thuế: Năm 2025 Từ 01/01/2025 đến 31/12/2025',
    '[10] Hợp đồng dịch vụ làm thủ tục về thuế: Số HD123 ngày 2/3/2025',
  ])
  assert.deepEqual(mapDraftToTemplateFields(draft, fields), {
    year: '2025',
    start: '2025-01-01',
    end: '2025-12-31',
    contractNumber: 'HD123',
    contractDate: '2025-03-02',
  })
})

test('maps the uploaded contract number and date to the fields scanned in Knowledge Admin', () => {
  const fields = fieldsFromDocx([
    '[10] Hợp đồng dịch vụ làm thủ tục về thuế: Số..........ngày ...............',
  ]).map((field) => ({ ...field, id: field.label }))
  const draft = extractDraftFromBlocks([
    '[10] Hợp đồng dịch vụ làm thủ tục về thuế: Số HD123 ngày 2/3/2025',
  ])
  assert.deepEqual(mapDraftToTemplateFields(draft, fields), {
    '[10] Hợp đồng dịch vụ làm thủ tục về thuế': 'HD123',
    '[10] Ngày hợp đồng': '2025-03-02',
  })
})

test('reads amounts by indicator after the PDF table breaks into separate blocks', () => {
  const header = [['STT'], ['Chỉ tiêu'], ['Mã chỉ tiêu'], ['Số tiền']]
  const draft = extractDraftFromBlocks([
    [header, [['(1)'], ['(2)'], ['(3)'], ['(4)']]],
    'Hoạt động chuyển nhượng bất động sản đã bàn giao',
    [
      [['1 Doanh thu'], ['[04]'], ['88.888']],
      [['2 Chi phí'], ['[05]'], ['8.888']],
      [['- Giá vốn'], ['[06]']],
    ],
    '3  [12]  888',
    'bàn giao trong kỳ ([12]=[04]-[05])',
    'doanh nhà ở xã hội để bán, cho thuê  [13]  88.888',
    'Tôi cam đoan số liệu kê khai trên là đúng',
    'Ghi chú  [06]  999',
  ])
  const fields = ['04', '05', '06', '12', '13'].map((id) => ({ id, label: `[${id}] Số tiền`, type: 'money' }))
  assert.deepEqual(mapDraftToTemplateFields(draft, fields), {
    '04': '88888', '05': '8888', '12': '888', '13': '88888',
  })
  assert.deepEqual(mapDraftToTemplateFields({ '[04]': '[05]' }, fields), {})
})

test('reads allocation form labels split into PDF columns and strips the printed currency unit', () => {
  const fields = [
    { id: 'name', label: '[02] Tên người nộp thuế', type: 'text' },
    { id: 'taxId', label: '[03] Mã số thuế', type: 'text' },
    { id: 'due', label: '[04] Tổng số thuế TNDN phải nộp được phân bổ', type: 'text' },
    { id: 'cost', label: '[05] Tổng chi phí được phân bổ', type: 'money' },
    { id: 'rowTaxId', label: 'Mã số thuế/Mã địa điểm kinh doanh (dòng 1)', type: 'text' },
    { id: 'rowDue', label: 'Số thuế TNDN phải nộp (dòng 1)', type: 'money' },
  ]
  const draft = extractDraftFromBlocks([
    [
      [['[02] Tên người nộp thuế:'], ['Nguyễn Văn A']],
      [['[03] Mã số thuế:'], ['9999999999']],
    ],
    '[04] Tổng số thuế TNDN phải nộp được phân bổ: 900000 đồng đồng',
    '[05] Tổng chi phí được phân bổ: 9.000.002.322 đồng đồng',
  ])
  assert.deepEqual(mapDraftToTemplateFields({
    ...draft,
    'Mã số thuế/Mã địa điểm kinh doanh': '0123456789',
    'Mã số thuế/Mã địa điểm kinh doanh (dòng 1)': 'Số',
    'Số thuế TNDN phải nộp': '1000000',
  }, fields), {
    name: 'Nguyễn Văn A',
    taxId: '9999999999',
    due: '900000',
    cost: '9000002322',
  })
})

test('preserves sparse amounts in the 11th and 13th columns of the allocation table', () => {
  const text = (str, x, y, width = 10) => ({ str, x, y, width })
  const formulaColumns = [8, 9, 12, 13]
  const lines = [
    formulaColumns.map((column) => text(`(${column})=`, (column - 1) * 35, 410)),
    Array.from({ length: 13 }, (_, i) => i + 1)
      .filter((column) => !formulaColumns.includes(column))
      .map((column) => text(`(${column})`, (column - 1) * 35, 400)),
    ...['1. Tỉnh nơi đóng trụ sở chính', '2.', 'Nhà máy …', '3.', 'Nhà máy …'].map((label, row) => {
      const y = 380 - row * 20
      return [
        text(label, 0, y),
        text(['8888', '888', '888', '8888', '8888'][row], 350, y),
        text(['777777', '77777', '77777', '8888', '8888'][row], 420, y),
      ]
    }),
    [text('Tổng cộng', 35, 280), text('[06]', 315, 280), text('[07]', 350, 280)],
    [text('9.999', 350, 276)],
    [text('Tôi cam đoan', 35, 265), text('123', 420, 265)],
  ]
  const cells = readTaxAllocationCells(lines)
  const fields = [
    { id: 'due', label: '[04] Tổng số thuế TNDN phải nộp được phân bổ', type: 'money' },
    ...Array.from({ length: 5 }, (_, row) => [10, 12].map((column) => ({
      id: `${row}:${column}`,
      label: `Tiền (dòng ${row + 1})`,
      type: 'money',
      anchor: { block: 0, cell: [row + 3, column] },
    }))).flat(),
    { id: 'totalPaid', label: '[07] Tổng cộng', type: 'money', anchor: { block: 0, cell: [8, 10] } },
    { id: 'totalDue', label: 'Tổng cộng - Số thuế còn phải nộp', type: 'money', anchor: { block: 0, cell: [8, 12] } },
  ]
  assert.deepEqual(mapDraftToTemplateFields(null, fields, cells), {
    '0:10': '8888', '0:12': '777777',
    '1:10': '888', '1:12': '77777',
    '2:10': '888', '2:12': '77777',
    '3:10': '8888', '3:12': '8888',
    '4:10': '8888', '4:12': '8888',
    totalPaid: '9999',
  })
})
