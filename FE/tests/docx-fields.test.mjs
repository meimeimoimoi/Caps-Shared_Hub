import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fieldAnchor,
  fieldsFromDocx,
  formIntro,
  boxRange,
  fillRanges,
} from '../src/features/knowledgeAdmin-templates/utils/docxFields.ts'
import {
  parseQuickFields,
  toQuickText,
} from '../src/features/knowledgeAdmin-templates/utils/quickFields.ts'

// The shape docx-preview gives form 03-2/TNDN, cut down to one section and one input row
const form = [
  'Mẫu số: 03-2/TNDN (Ban hành kèm theo Thông tư số 80/2021/TT-BTC ngày 29 tháng 9 năm 2021)',
  'CHUYỂN LỖ',
  '[01] Kỳ tính thuế:.......',
  '[02] Tên người nộp thuế: ...........',
  'Người đại diện: {{ Người đại diện }}',
  [
    [['STT'], ['Năm phát sinh lỗ'], ['Số lỗ phát sinh'], ['Ghi chú dòng']],
    [['(1)'], ['(2)'], ['(3)'], ['(4)']],
    [['I'], ['Lỗ sản xuất kinh doanh']],
    [[''], ['Năm…'], [''], ['']],
    [[''], ['…'], [''], ['']],
    [[''], ['Tổng cộng'], ['[04]'], ['']],
  ],
  [
    [
      ['NHÂN VIÊN ĐẠI LÝ THUẾ', 'Họ và tên:..........'],
      ['..., ngày....... tháng....... năm.......', 'NGƯỜI NỘP THUẾ hoặc'],
    ],
  ],
  '- Số liệu chỉ tiêu [04] được tổng hợp vào chỉ tiêu C3a của Tờ khai 03/TNDN;',
]

test('blanks of a tax form become fields with groups and guessed types', () => {
  assert.deepEqual(
    fieldsFromDocx(form).map((f) => [f.group, f.label, f.type]),
    [
      ['Thông tin chung', '[01] Kỳ tính thuế', 'year'],
      ['Thông tin chung', '[02] Tên người nộp thuế', 'text'],
      ['Thông tin chung', 'Người đại diện', 'text'],
      ['I. Lỗ sản xuất kinh doanh', 'Năm phát sinh lỗ (I, năm 1)', 'year'],
      ['I. Lỗ sản xuất kinh doanh', 'Số lỗ phát sinh (I, năm 1)', 'money'],
      ['I. Lỗ sản xuất kinh doanh', 'Ghi chú dòng (I, năm 1)', 'text'],
      ['I. Lỗ sản xuất kinh doanh', '[04] Tổng cộng', 'money'],
      ['Nhân viên đại lý thuế', 'Họ và tên', 'text'],
      ['Thông tin chung', 'Địa danh', 'text'],
      ['Thông tin chung', 'Ngày ký', 'date'],
    ]
  )
})

test('an indicator table names each row by its code and indicator, grouped by section', () => {
  const table = [
    [['STT'], ['Chỉ tiêu'], ['Mã chỉ tiêu'], ['Số tiền']],
    [['(1)'], ['(2)'], ['(3)'], ['(4)']],
    [['A'], ['Kết quả kinh doanh'], ['A'], ['']],
    [['1'], ['Tổng lợi nhuận kế toán trước thuế'], ['A1'], ['']],
    [['C'], ['Thuế TNDN phải nộp'], ['C'], ['']],
    [[''], ['Trong đó:'], [''], ['']],
    [['3.1'], ['+ Lỗ được chuyển trong kỳ'], ['C3a'], ['']],
    [['1'], ['Thuế TNDN còn phải nộp'], ['I1=E1+E5-G1-G2'], ['']],
  ]
  const fields = fieldsFromDocx([
    '[04] Ngành nghề có tỷ lệ doanh thu cao nhất:.....',
    table,
  ])
  assert.deepEqual(
    fields.map((f) => [f.group, f.label, f.type]),
    [
      ['Thông tin chung', '[04] Ngành nghề có tỷ lệ doanh thu cao nhất', 'text'],
      ['A. Kết quả kinh doanh', '[A] Kết quả kinh doanh', 'money'],
      ['A. Kết quả kinh doanh', '[A1] Tổng lợi nhuận kế toán trước thuế', 'money'],
      ['C. Thuế TNDN phải nộp', '[C] Thuế TNDN phải nộp', 'money'],
      ['C. Thuế TNDN phải nộp', '[C3a] + Lỗ được chuyển trong kỳ', 'money'],
      ['C. Thuế TNDN phải nộp', '[I1] Thuế TNDN còn phải nộp', 'money'],
    ]
  )
  assert.deepEqual(fields[2].anchor, { block: 1, cell: [3, 3] })
})

test('bracketed indicator codes in a Word table bind the printed formula to its fields', async () => {
  const { docxSuggestions, templateFieldId } = await import('../src/features/knowledgeAdmin-templates/utils/docxSuggestions.ts')
  const rows = [
    ['STT', 'Chỉ tiêu', 'Mã chỉ tiêu', 'Số tiền'],
    ['1', 'Doanh thu', '[04]', ''],
    ['2', 'Chi phí', '[05]', ''],
    ['3', 'Thu nhập ([12]=[04]-[05])', '[12]', ''],
  ]
  const blocks = [rows.map(row => row.map(cell => [cell]))]
  const fields = fieldsFromDocx(blocks)
  assert.deepEqual(fields.map(field => field.label), [
    '[04] Doanh thu', '[05] Chi phí', '[12] Thu nhập ([12]=[04]-[05])',
  ])
  assert.equal(docxSuggestions(blocks, fields).get(fields[2].label).formula,
    fields.slice(0, 2).map(field => templateFieldId(field.label)).join(' - '))
})
test('a two-row header names columns from its sub-header; a tax-code column is input, not row codes', () => {
  // 03-8/TNDN cut down: "Địa bàn" spans two columns, so the top row has one cell fewer than the rows below
  const table = [
    [
      ['STT'],
      ['Chỉ tiêu'],
      ['Mã số thuế'],
      ['Địa bàn hoạt động'],
      ['Số thuế phải nộp'],
      ['Số thuế đã tạm nộp'],
    ],
    [[''], [''], [''], ['Xã/phường'], ['Tỉnh'], [''], ['']],
    [['(1)'], ['(2)'], ['(3)'], ['(4)'], ['(5)'], ['(6)'], ['(7)']],
    [['1.'], ['Tỉnh nơi đóng trụ sở chính'], [''], [''], [''], [''], ['']],
    [[''], ['Tổng cộng'], [''], [''], [''], ['[06]'], ['[07]']],
  ]
  const fields = fieldsFromDocx([table])
  assert.deepEqual(
    fields.map((f) => f.label),
    [
      'Mã số thuế (dòng 1)',
      'Xã/phường (dòng 1)',
      'Tỉnh (dòng 1)',
      'Số thuế phải nộp (dòng 1)',
      'Số thuế đã tạm nộp (dòng 1)',
      '[06] Tổng cộng',
      '[07] Tổng cộng',
    ]
  )
  // Anchors keep the raw cell index the server fills by
  assert.deepEqual(fields.at(-1).anchor, {
    block: 0,
    cell: [4, 6],
    find: '[07]',
  })
})

test('the tax allocation total row detects its monetary cells by their columns', async () => {
  const table = [
    ['STT', 'Chỉ tiêu', 'Mã số thuế', 'Địa bàn hoạt động', 'Cơ quan thuế', 'Xác định tỷ lệ phân bổ',
      'Số thuế TNDN phải nộp', 'Số thuế TNDN nộp thừa kỳ trước', 'Số thuế TNDN đã tạm nộp',
      'Chênh lệch giữa số thuế phải nộp và số thuế đã tạm nộp', 'Số thuế TNDN còn phải nộp'],
    ['', '', '', 'Xã/phường', 'Tỉnh', '', 'Chi phí của cơ sở sản xuất', 'Tỷ lệ phân bổ (%)', '', '', '', '', ''],
    Array.from({ length: 13 }, (_, i) => `(${i + 1})`),
    ['', 'Tổng cộng', '', '', '', '', '...', '', '', '[06]', '[07] ...', '', ''],
  ].map((row) => row.map((cell) => [cell]))
  const totals = fieldsFromDocx([table])
  assert.ok(totals.every((field) => field.type === 'money'))
  assert.deepEqual(totals.map(({ label, anchor }) => [label, anchor]), [
    ['Tổng cộng - Chi phí của cơ sở sản xuất', { block: 0, cell: [3, 6] }],
    ['Tổng cộng - Số thuế TNDN phải nộp', { block: 0, cell: [3, 8] }],
    ['[06] Tổng cộng', { block: 0, cell: [3, 9], find: '[06]' }],
    ['[07] Tổng cộng', { block: 0, cell: [3, 10], find: '[07]' }],
    ['Tổng cộng - Chênh lệch giữa số thuế phải nộp và số thuế đã tạm nộp', { block: 0, cell: [3, 11] }],
    ['Tổng cộng - Số thuế TNDN còn phải nộp', { block: 0, cell: [3, 12] }],
  ])
  const { docxSuggestions } = await import('../src/features/knowledgeAdmin-templates/utils/docxSuggestions.ts')
  const data = Array.from({ length: 13 }, (_, column) => [column === 0 ? '1' : ''])
  const withDetails = [[...table.slice(0, 3), data, table[3]]]
  const suggestions = docxSuggestions(withDetails, fieldsFromDocx(withDetails))
  for (const target of totals) {
    const suggestion = suggestions.get(target.label)
    assert.equal(suggestion.kind, 'formula', target.label)
    assert.deepEqual(suggestion.sourceLabels, [fieldsFromDocx(withDetails).find(field =>
      field.anchor.cell[0] === 3 && field.anchor.cell[1] === target.anchor.cell[1]).label])
  }
})

test('upload derives each allocation total from its own column before or after the detail rows', async () => {
  const { docxSuggestions } = await import('../src/features/knowledgeAdmin-templates/utils/docxSuggestions.ts')
  const header = ['STT', 'Chỉ tiêu', 'Chi phí', 'Số thuế TNDN đã tạm nộp', 'Tỷ lệ (%)']
  const details = [['1', 'Cơ sở A', '', '', ''], ['2', 'Cơ sở B', '', '', '']]
  const total = ['', 'Tổng cộng', '', '[07]', '']
  for (const body of [[total, ...details], [...details, total]]) {
    const blocks = [[header, ...body].map(row => row.map(value => [value]))]
    const suggestions = docxSuggestions(blocks, fieldsFromDocx(blocks))
    assert.equal(suggestions.get('Tổng cộng - Chi phí').formula, 'chi_phi_dong_1 + chi_phi_dong_2')
    assert.equal(suggestions.get('[07] Tổng cộng').formula,
      'so_thue_tndn_da_tam_nop_dong_1 + so_thue_tndn_da_tam_nop_dong_2')
    assert.equal(suggestions.size, 2)
  }
})
test('found fields survive the round trip through the quick-entry text', () => {
  const fields = fieldsFromDocx(form).map(({ anchor: _anchor, ...f }) => f)
  assert.deepEqual(parseQuickFields(toQuickText(fields)), fields)
})

test('each field remembers where it sits in the file', () => {
  const at = Object.fromEntries(fieldsFromDocx(form).map((f) => [f.label, f.anchor]))
  assert.deepEqual(at['[01] Kỳ tính thuế'], { block: 2, find: '[01]' })
  assert.deepEqual(at['Người đại diện'], { block: 4, find: '{{ Người đại diện }}' })
  assert.deepEqual(at['Năm phát sinh lỗ (I, năm 1)'], { block: 5, cell: [3, 1] })
  assert.deepEqual(at['[04] Tổng cộng'], { block: 5, cell: [5, 2], find: '[04]' })
  assert.deepEqual(at['Họ và tên'], { block: 6, cell: [0, 0], p: 1, find: 'Họ và tên' })
  assert.deepEqual(at['Ngày ký'], { block: 6, cell: [0, 1], p: 0, find: 'ngày' })
  // The place takes the dots before ", ngày", not the date's
  assert.deepEqual(at['Địa danh'], { block: 6, cell: [0, 1], p: 0 })
  assert.deepEqual(fillRanges('..., ngày....... tháng', ''), [[0, 3]])
})

test('a value replaces the dots after its label, a placeholder, or goes at the end', () => {
  assert.deepEqual(fillRanges('[01] Kỳ tính thuế:.......', '[01]'), [[18, 25]])
  // The dots before "ngày" are the place name, not part of the date
  assert.deepEqual(
    fillRanges('..., ngày....... tháng....... năm.......', 'ngày', 3),
    [[9, 16], [22, 29], [33, 40]]
  )
  assert.deepEqual(fillRanges('Năm…'), [[3, 4]])
  assert.deepEqual(fillRanges('A {{ x }} b', '{{ x }}'), [[2, 9]])
  assert.deepEqual(fillRanges('[04]', '[04]'), [[4, 4]])
  assert.deepEqual(fillRanges(''), [[0, 0]])
  assert.deepEqual(fillRanges('abc', 'zzz'), [[3, 3]])
})

test('a field keeps the blank it was given; an unchosen one finds its blank by name', () => {
  const name = { block: 1, find: 'Họ và tên' }
  const date = { block: 3, find: 'ngày' }
  const blanks = [
    { group: 'A', label: 'Họ và tên', type: 'text', required: false, anchor: name },
    { group: 'A', label: 'Ngày ký', type: 'date', required: false, anchor: date },
  ]
  assert.equal(fieldAnchor(blanks, ' họ và TÊN '), name)
  assert.equal(fieldAnchor(blanks, 'Người nộp thuế'), undefined)
  assert.equal(fieldAnchor(blanks, 'Người nộp thuế', name), name, 'renamed, still placed')
  assert.equal(fieldAnchor(blanks, 'Họ và tên', date), date, 'the choice wins over the name')
  assert.equal(fieldAnchor(blanks, 'Họ và tên', null), undefined, 'chosen: not on the file')
})

test('a coded item never takes the dots of the next item on its line', () => {
  const line = '[02] Lần đầu \uF071   [03] Bổ sung lần thứ: .....'
  // No blank of its own: the value goes at the end of "[02] Lần đầu ☐", before [03]
  assert.deepEqual(fillRanges(line, '[02]'), [[14, 14]])
  assert.deepEqual(fillRanges(line, '[03]'), [[39, 44]])
})

test('a tick box is found as a checkbox field and filled at its box', () => {
  const line = '[02] Lần đầu \uF071   [03] Bổ sung lần thứ: .....'
  const fields = fieldsFromDocx([line])
  assert.deepEqual(
    fields.map((f) => [f.label, f.type]),
    [
      ['[02] Lần đầu', 'checkbox'],
      ['[03] Bổ sung lần thứ', 'text'],
    ]
  )
  assert.deepEqual(boxRange(line, '[02]'), [13, 14])
  assert.deepEqual(boxRange('[02] Lần đầu ☐', '[02]'), [13, 14])
})

test('a "Từ … đến …" period becomes two dates, each filling its own day/month/year dots', () => {
  const line = '[01] Kỳ tính thuế: Năm ....... Từ ....../....../...... đến ....../....../......'
  const fields = fieldsFromDocx([line])
  assert.deepEqual(
    fields.map((f) => [f.label, f.type, f.anchor.find]),
    [
      ['[01] Kỳ tính thuế', 'year', '[01]'],
      ['Từ ngày', 'date', 'Từ'],
      ['Đến ngày', 'date', 'đến'],
    ]
  )
  const runs = (find, parts) => fillRanges(line, find, parts).map(([a, b]) => line.slice(a, b))
  assert.deepEqual(runs('[01]', 1), ['.......'])
  assert.equal(fillRanges(line, 'Từ', 3)[0][0], line.indexOf('Từ') + 3)
  assert.equal(fillRanges(line, 'đến', 3)[0][0], line.indexOf('đến') + 4)
  assert.equal(fillRanges(line, 'đến', 3).length, 3)
})

test('a coded contract detects the number and date as two separate Word blanks', () => {
  const line = '[10] Hợp đồng dịch vụ làm thủ tục về thuế: Số..........ngày ...............'
  const fields = fieldsFromDocx([line])
  assert.deepEqual(fields.map((f) => [f.label, f.type, f.anchor.find]), [
    ['[10] Hợp đồng dịch vụ làm thủ tục về thuế', 'text', '[10]'],
    ['[10] Ngày hợp đồng', 'date', 'ngày'],
  ])
  const [number, date] = fields.map((field) => fillRanges(line, field.anchor.find)[0])
  assert.equal(line.slice(...number), '..........')
  assert.equal(line.slice(...date), '...............')
  assert.equal(line.slice(number[1], date[0]).trim(), 'ngày')
})

test('the 03/TNDN contract date can use a Word tab leader instead of dots', () => {
  const line = '[10] Hợp đồng dịch vụ làm thủ tục về thuế: Số............................ngày'
  const fields = fieldsFromDocx([line])
  assert.deepEqual(fields.map((f) => [f.type, f.anchor.find]), [
    ['text', '[10]'],
    ['date', 'ngày'],
  ])
  assert.deepEqual(fillRanges(line + ' \u2003', fields[1].anchor.find, 3), [[line.length, line.length]])
})

test('the title and scope line are read from the top of the file, not the circular or the motto', () => {
  const top = [
    'Mẫu số: 03/TNDN',
    '(Kèm theo Thông tư số 89/2026/TT-BTC ngày 30 tháng 6 năm 2026 của Bộ trưởng Bộ Tài chính)',
    'CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM',
    'Độc lập - Tự do - Hạnh phúc',
    'TỜ KHAI QUYẾT TOÁN THUẾ THU NHẬP DOANH NGHIỆP',
    '(Áp dụng đối với phương pháp doanh thu - chi phí)',
  ]
  assert.deepEqual(formIntro(top), {
    heading: 'Tờ khai quyết toán thuế thu nhập doanh nghiệp',
    scope: 'Áp dụng đối với phương pháp doanh thu - chi phí',
  })
  // 03-2/TNDN: an annex goes with the main return
  assert.deepEqual(
    formIntro(['Phụ lục', 'CHUYỂN LỖ', '(Kèm theo tờ khai quyết toán thuế thu nhập doanh nghiệp số 03/TNDN)']),
    { heading: 'Chuyển lỗ', scope: 'Kèm theo tờ khai quyết toán thuế thu nhập doanh nghiệp số 03/TNDN' }
  )
})
