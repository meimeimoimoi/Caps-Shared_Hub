import test from 'node:test'
import assert from 'node:assert/strict'
import { toSchemaFields } from '../src/features/drafting/utils/schemaFields.ts'
import {
  docxValues,
  fieldValue,
} from '../src/features/drafting/utils/docxValues.ts'
import {
  fromAdminSummary,
  fromAdminTemplate,
} from '../src/features/knowledgeAdmin-templates/api/mappers.ts'

test('stored fields become form fields; odd entries are made safe', () => {
  const fields = toSchemaFields([
    {
      id: 'tax_year',
      label: 'Năm tính thuế',
      group: 'Chung',
      type: 'year',
      required: true,
    },
    { label: 'Ghi chú', type: 'rich-text', required: false },
    'not a field',
  ])
  assert.equal(fields.length, 2)
  assert.deepEqual(fields[0], {
    id: 'tax_year',
    label: 'Năm tính thuế',
    group: 'Chung',
    type: 'year',
    required: true,
  })
  assert.equal(fields[1].id, 'field_2')
  assert.equal(fields[1].type, 'text')
  assert.equal(fields[1].required, false)
  assert.deepEqual(toSchemaFields(null), [])
})

test('a stored anchor comes back with its field; a malformed one is dropped', () => {
  const anchor = { block: 5, cell: [3, 1], find: '[04]' }
  const [kept, bad, negative] = toSchemaFields([
    { id: 'a', label: 'A', type: 'money', anchor },
    { id: 'b', label: 'B', type: 'text', anchor: { block: '2' } },
    { id: 'c', label: 'C', type: 'text', anchor: { block: 1, cell: [-1, 0] } },
  ])
  assert.deepEqual(kept.anchor, anchor)
  assert.equal('anchor' in bad, false)
  assert.equal('anchor' in negative, false)
})

test('typed values go to their blanks: dates split, amounts grouped, empty ones skipped', () => {
  const at = { block: 2, find: '[01]' }
  const fields = [
    { id: 'year', label: '[01] Kỳ tính thuế', type: 'year', anchor: at },
    { id: 'signed', label: 'Ngày ký', type: 'date', anchor: { block: 6 } },
    { id: 'loss', label: 'Số lỗ', type: 'money', anchor: { block: 5, cell: [3, 2] } },
    { id: 'name', label: 'Họ và tên', type: 'text', anchor: { block: 7 } },
    { id: 'note', label: 'Ghi chú', type: 'text' },
  ]
  const input = { year: '2024', signed: '2026-03-31', loss: '5000000', name: ' ', note: 'x' }
  const money = (n) => n.toLocaleString('vi-VN')
  assert.deepEqual(
    docxValues(fields, input, money).map((f) => [f.label, f.text]),
    [
      ['[01] Kỳ tính thuế', '2024'],
      ['Ngày ký', ['31', '03', '2026']],
      ['Số lỗ', '5.000.000'],
    ]
  )
})

test('typing on the file: every anchored field gets blanks, even empty ones', () => {
  const fields = [
    { id: 'signed', label: 'Ngày ký', type: 'date', anchor: { block: 6 } },
    { id: 'name', label: 'Họ và tên', type: 'text', anchor: { block: 7 } },
    { id: 'note', label: 'Ghi chú', type: 'text' },
  ]
  assert.deepEqual(
    docxValues(fields, {}, String, true).map((f) => [f.id, f.text]),
    [
      ['signed', ['', '', '']],
      ['name', ''],
    ]
  )
})

test('what is typed on the file becomes the form value; a partial date waits', () => {
  const date = { type: 'date' }
  assert.equal(fieldValue(date, ['5', '3', '2026'], 'vi'), '2026-03-05')
  assert.equal(fieldValue(date, ['05/03/2026'], 'vi'), '2026-03-05')
  assert.equal(fieldValue(date, ['', '', ''], 'vi'), '')
  assert.equal(fieldValue(date, ['5', '', '2026'], 'vi'), null)
  assert.equal(fieldValue(date, ['5', '3', '26'], 'vi'), null)
  assert.equal(fieldValue({ type: 'money' }, ['5.000.000'], 'vi'), '5000000')
  assert.equal(fieldValue({ type: 'text' }, ['Nguyễn An'], 'vi'), 'Nguyễn An')
})

const summary = (over) => ({
  id: 't-1',
  code: '03/TNDN',
  name: 'Tờ khai quyết toán',
  description: null,
  isActive: true,
  latestVersionNo: 1,
  latestStatus: 'DRAFT',
  publishedVersionNo: null,
  updatedAt: '2026-11-06T03:00:00Z',
  ...over,
})

test('a template users cannot see yet is inactive until its draft is published', () => {
  const t = fromAdminSummary(summary())
  assert.equal(t.status, 'INACTIVE')
  assert.equal(t.draftPending, undefined)
  assert.equal(t.versions[0].changelog, 'Bản nháp, chưa phát hành')
})

test('a published template with a newer draft stays active and flags the draft', () => {
  const t = fromAdminSummary(
    summary({ latestVersionNo: 2, publishedVersionNo: 1 })
  )
  assert.equal(t.status, 'ACTIVE')
  assert.equal(t.draftPending, true)
  assert.equal(t.versions[0].version, 2)
})

test('a deactivated template is inactive even with a published version', () => {
  const t = fromAdminSummary(
    summary({ latestStatus: 'PUBLISHED', publishedVersionNo: 1, isActive: false })
  )
  assert.equal(t.status, 'INACTIVE')
})

test('the detail lists versions newest first with their fields', () => {
  const t = fromAdminTemplate({
    id: 't-1',
    code: '03/TNDN',
    name: 'Tờ khai quyết toán',
    description: 'Mẫu 03',
    isActive: true,
    createdAt: '2026-11-01T00:00:00Z',
    versions: [
      {
        id: 'v1',
        versionNo: 1,
        status: 'DEPRECATED',
        createdBy: 'u',
        createdAt: '2026-11-01T00:00:00Z',
        fieldSchema: [{ id: 'a', label: 'A', type: 'text' }],
      },
      {
        id: 'v2',
        versionNo: 2,
        status: 'PUBLISHED',
        createdBy: 'u',
        createdAt: '2026-11-02T00:00:00Z',
        fieldSchema: [{ id: 'b', label: 'B', type: 'money' }],
      },
    ],
  })
  assert.deepEqual(
    t.versions.map((v) => v.version),
    [2, 1]
  )
  assert.equal(t.status, 'ACTIVE')
  assert.equal(t.draftPending, undefined)
  assert.equal(t.versions[0].fields[0].type, 'money')
  assert.equal(t.versions[1].changelog, 'Đã thay bằng phiên bản mới')
})

test('save is blocked with a pointer to each control to fix', async () => {
  const { templateIssues } = await import(
    '../src/features/knowledgeAdmin-templates/utils/validation.ts'
  )
  const at = { block: 2, find: 'Họ và tên' }
  const field = (over) => ({ id: 'x', label: 'X', group: 'A', type: 'text', required: true, ...over })
  const issues = templateIssues({
    code: '',
    title: 'Tờ khai',
    category: 'TAX',
    description: '',
    changelog: '',
    fileName: '',
    taxYear: 2026,
    fields: [
      field({ id: 'ho_ten', label: 'Họ tên', anchor: at }),
      field({ id: '', label: '', group: '' }),
      field({ id: 'nguoi_nop', label: 'Người nộp', group: '', anchor: { ...at } }),
    ],
  })
  assert.deepEqual(
    issues.map((x) => [x.target, x.field]),
    [
      ['code', undefined],
      ['label', 1],
      ['group', 1],
      ['anchor', 2],
    ]
  )
  assert.equal(issues[2].message, 'Đặt tên nhóm cho trường 2, 3.')
  assert.equal(issues[3].message, 'Trường 3 trùng vị trí trên file với trường 1.')
})

test('a field keeps who fills it and what it means; an unknown fill mode is dropped', async () => {
  const [computed, choice, odd] = toSchemaFields([
    { id: 'c4', type: 'money', fillMode: 'computed', semanticRole: 'taxable_income', formula: 'c1 - c2', min: 0 },
    { id: 'kind', type: 'select', options: ['Nhỏ', 3, 'Khác'] },
    { id: 'x', fillMode: 'guess' },
  ])
  assert.equal(computed.fillMode, 'computed')
  assert.equal(computed.semanticRole, 'taxable_income')
  assert.equal(computed.formula, 'c1 - c2')
  assert.equal(computed.min, 0)
  assert.deepEqual(choice.options, ['Nhỏ', 'Khác'])
  assert.equal(choice.type, 'select')
  assert.equal(odd.fillMode, undefined)
})

test('user input is checked against options and min/max', async () => {
  const { validateInputIssues } = await import('../src/features/drafting/utils/validation.ts')
  const fields = [
    { id: 'rate', label: 'Thuế suất', group: '', type: 'money', required: false, min: 0, max: 100 },
    { id: 'kind', label: 'Loại', group: '', type: 'select', required: false, options: ['Nhỏ', 'Khác'] },
  ]
  assert.equal(validateInputIssues({ rate: '150' }, fields).rate.code, 'max')
  assert.equal(validateInputIssues({ kind: 'Lớn' }, fields).kind.code, 'option')
  assert.deepEqual(validateInputIssues({ rate: '20', kind: 'Khác' }, fields), {})
})

test('a letter-coded indicator takes its code as the field id, so formulas read like the form', async () => {
  const { toFieldId } = await import('../src/features/knowledgeAdmin-templates/utils/validation.ts')
  assert.equal(toFieldId('[A1] Tổng lợi nhuận kế toán trước thuế'), 'a1')
  assert.equal(toFieldId('[C3a] + Lỗ được chuyển'), 'c3a')
  assert.equal(toFieldId('[01] Kỳ tính thuế'), '01_ky_tinh_thue')
  assert.equal(toFieldId('Mã số thuế'), 'ma_so_thue')
})

test('a printed Word formula has known fields and a sample result before it is adopted', async () => {
  const { docxSuggestions, templateFieldId } = await import('../src/features/knowledgeAdmin-templates/utils/docxSuggestions.ts')
  const labels = ['[04] Doanh thu', '[05] Chi phí', '[12] Thu nhập', 'Tổng cộng', 'Nội dung giải trình']
  const fields = labels.map((label, block) => ({ label, anchor: { block } }))
  const suggestions = docxSuggestions(['[12] = [04] - [05]'], fields)
  assert.deepEqual(suggestions.get(labels[2]), {
    kind: 'formula',
    formula: `${templateFieldId(labels[0])} - ${templateFieldId(labels[1])}`,
    printed: '[04] - [05]',
    sample: 0,
    sourceLabels: labels.slice(0, 2),
  })
  assert.equal(suggestions.get(labels[3]).kind, 'review')
  assert.equal(suggestions.get(labels[4]).kind, 'narrative')
  assert.equal(fields[4].fillMode, undefined)
  assert.equal(docxSuggestions(['[12] = [04] - [05] + [06]'], fields).has(labels[2]), false)
})

test('indicator tables import equations from names and codes, including rate products', async () => {
  const { fieldsFromDocx } = await import('../src/features/knowledgeAdmin-templates/utils/docxFields.ts')
  const { docxSuggestions } = await import('../src/features/knowledgeAdmin-templates/utils/docxSuggestions.ts')
  const rows = [
    ['STT', 'Chỉ tiêu', 'Mã chỉ tiêu', 'Số tiền'],
    ['1', 'Cơ sở', 'C7', ''], ['2', 'Thuế suất (%)', 'C7a', ''],
    ['3', 'Thuế (C9 = (C7 x C7a))', 'C9', ''],
    ['4', 'Tổng', 'I1=C9+C7-C7', ''], ['5', 'Khác (I2=Z9)', 'I2', ''],
  ]
  const blocks = [rows.map(row => row.map(cell => [cell]))]
  const suggestions = docxSuggestions(blocks, fieldsFromDocx(blocks))
  const tax = [...suggestions.values()][0]
  assert.equal(tax.formula, '( c7 * (c7a / 100) )')
  assert.equal(tax.sample, 100000)
  assert.equal(suggestions.get('[I1] Tổng').formula, 'c9 + c7 - c7')
  assert.equal(suggestions.get('[I2] Khác (I2=Z9)').kind, 'review')
})
test('loss carryforward totals use only the current-period column in their own section', async () => {
  const { fieldsFromDocx } = await import('../src/features/knowledgeAdmin-templates/utils/docxFields.ts')
  const { docxSuggestions, templateFieldId } = await import('../src/features/knowledgeAdmin-templates/utils/docxSuggestions.ts')
  const current = 'Số lỗ được chuyển trong kỳ tính thuế này'
  const rows = [
    ['STT', 'Năm phát sinh lỗ', 'Số lỗ phát sinh', 'Số lỗ đã chuyển', current, 'Số lỗ còn lại'],
    ['(1)', '(2)', '(3)', '(4)', '(5)', '(6)'],
    ['I', 'Hoạt động sản xuất kinh doanh'],
    ['', 'Năm…', '', '', '', ''],
    ['', 'Năm…', '', '', '', ''],
    ['', '…', '', '', '', ''],
    ['', 'Tổng cộng', '[04]', ''],
    ['II', 'Chuyển nhượng bất động sản'],
    ['', 'Năm…', '', '', '', ''],
    ['', 'Tổng cộng', '[05]', ''],
  ]
  const blocks = [rows.map((row) => row.map((cell) => [cell]))]
  const suggestions = docxSuggestions(blocks, fieldsFromDocx(blocks))
  assert.equal(suggestions.get('[04] Tổng cộng').formula,
    [`${current} (I, năm 1)`, `${current} (I, năm 2)`].map(templateFieldId).join(' + '))
  assert.equal(suggestions.get('[05] Tổng cộng').formula, templateFieldId(`${current} (II, năm 1)`))

  rows[0][4] = 'Số tiền'
  const unknown = [rows.map((row) => row.map((cell) => [cell]))]
  assert.equal(docxSuggestions(unknown, fieldsFromDocx(unknown)).get('[04] Tổng cộng').kind, 'review')
})

test('an expert-review trigger without "condition | message" blocks saving', async () => {
  const { templateIssues } = await import('../src/features/knowledgeAdmin-templates/utils/validation.ts')
  const base = {
    fileName: '', code: 'CIT', title: 'Tờ khai', description: '', category: 'Finalization', changelog: '',
    taxYear: 2026, fields: [{ id: 'c3a', label: 'C3a', group: 'C', type: 'money', required: false }],
  }
  const blocked = templateIssues({ ...base, legalMetadata: { expertReviewTriggers: [{ when: 'c3a > 0', message: '' }] } })
  assert.deepEqual(blocked.map((i) => i.target), ['triggers'])
  const ok = templateIssues({ ...base, legalMetadata: { expertReviewTriggers: [{ when: 'c3a > 0', message: 'Có chuyển lỗ.' }] } })
  assert.deepEqual(ok, [])
})

test('a trigger row becomes the condition text the server parses, or nothing while unfinished', async () => {
  const { toCondition } = await import('../src/features/knowledgeAdmin-templates/utils/validation.ts')
  const ids = new Set(['c3a', 'lien_ket'])
  const row = (field, op, value) => ({ key: 1, field, op, value, message: 'x' })
  assert.equal(toCondition(row('c3a', '>', ' 0 '), ids), 'c3a > 0')
  assert.equal(toCondition(row('lien_ket', '==', 'Có'), ids), "lien_ket == 'Có'")
  // Text only compares for (in)equality; a removed field or an empty value leaves the row unfinished
  assert.equal(toCondition(row('lien_ket', '>', 'Có'), ids), '')
  assert.equal(toCondition(row('gone', '>', '0'), ids), '')
  assert.equal(toCondition(row('c3a', '>', ''), ids), '')
})

test('a template JSON file keeps its field ids, formulas and limits as written', async () => {
  const { parseTemplateJson } = await import('../src/features/knowledgeAdmin-templates/utils/templateJson.ts')
  const triggers = [{ when: 'nonDeductible * 10 > A1', message: 'Nhờ chuyên gia rà soát.' }]
  const fieldSchema = [
    { id: 'taxYear', label: 'Kỳ tính thuế', type: 'number', required: true, fillMode: 'user_input', min: 2000, max: 2100 },
    { id: 'A1', label: '[A1] Tổng lợi nhuận kế toán trước thuế TNDN', type: 'money', required: true, fillMode: 'user_input', semanticRole: 'profit_before_tax' },
    { id: 'nonDeductible', label: '[B4] Chi phí không được trừ', type: 'money', required: true, fillMode: 'user_input', min: 0 },
    { id: 'taxRate', label: 'Thuế suất (%)', type: 'select', required: true, options: ['20', '17', '15'] },
    { id: 'assessableIncome', label: '[B12] Thu nhập chịu thuế', type: 'money', required: false, fillMode: 'computed', formula: 'A1 + nonDeductible' },
  ]
  const body = {
    code: 'TK_QT_TNDN_03',
    name: 'Tờ khai quyết toán thuế TNDN (Mẫu 03/TNDN)',
    description: 'Lập tờ khai.',
    taxYear: 2026,
    fieldSchema,
    legalMetadata: { purpose: 'Tờ khai 03/TNDN', anchorDocuments: ['67/2025/QH15'], expertReviewTriggers: triggers },
  }
  const result = parseTemplateJson('\uFEFF' + JSON.stringify(body))
  assert.equal(result.ok, true)
  assert.equal(result.input.code, 'TK_QT_TNDN_03')
  assert.equal(result.input.title, body.name)
  assert.equal(result.input.taxYear, 2026)
  assert.deepEqual(result.input.fields, fieldSchema)
  assert.deepEqual(result.input.legalMetadata, body.legalMetadata)
  assert.notEqual(result.input.fields, fieldSchema, 'fields are copied, not shared')

  // No taxYear falls back to the given year; no legalMetadata sends none
  const { taxYear: _y, legalMetadata: _m, ...bare } = body
  const fallback = parseTemplateJson(JSON.stringify(bare), 2027)
  assert.equal(fallback.input.taxYear, 2027)
  assert.equal('legalMetadata' in fallback.input, false)
})

test('a template JSON file that cannot be saved names the problem', async () => {
  const { parseTemplateJson } = await import('../src/features/knowledgeAdmin-templates/utils/templateJson.ts')
  const field = { id: 'A1', label: 'A1', type: 'money' }
  const ok = { code: 'X', name: 'Mẫu', taxYear: 2026, fieldSchema: [field] }
  const error = (body) => parseTemplateJson(typeof body === 'string' ? body : JSON.stringify(body)).error
  assert.deepEqual(error('{ not json'), { key: 'invalidJson' })
  assert.deepEqual(error([ok]), { key: 'notObject' })
  assert.deepEqual(error({ ...ok, code: ' ' }), { key: 'code' })
  assert.deepEqual(error({ ...ok, name: undefined }), { key: 'name' })
  assert.deepEqual(error({ ...ok, taxYear: '2026' }), { key: 'taxYear' })
  assert.deepEqual(error({ ...ok, fieldSchema: [] }), { key: 'fields' })
  assert.deepEqual(error({ ...ok, fieldSchema: [field, { id: 'b', label: 'B' }] }), { key: 'field', field: 2 })
  assert.deepEqual(error({ ...ok, fieldSchema: [field, { ...field, label: 'Khác' }] }), { key: 'duplicateId', field: 2, id: 'A1' })
  assert.deepEqual(error({ ...ok, legalMetadata: ['x'] }), { key: 'legalMetadata' })
})
