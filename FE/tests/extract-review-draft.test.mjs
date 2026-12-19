import test from 'node:test'
import assert from 'node:assert/strict'
import { extractDraftFromBlocks, mapDraftToTemplateFields } from '../src/features/review-case/utils/extractDraft.ts'
import { fieldsFromDocx } from '../src/features/knowledgeAdmin-templates/utils/docxFields.ts'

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
