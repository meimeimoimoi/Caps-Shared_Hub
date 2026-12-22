import test from 'node:test'
import assert from 'node:assert/strict'
import { checkDocumentTemplate, checkDocumentTemplateTitle } from '../src/features/review-case/utils/documentTemplateCode.ts'

test('checks the declared form code instead of the form referenced in the appendix', () => {
  const form = [
    'Mẫu số: 03-2/TNDN (Ban hành kèm theo Thông tư số 80/2021/TT-BTC)',
    '(Kèm theo tờ khai mẫu số 03/TNDN)',
  ]
  assert.deepEqual(checkDocumentTemplate(form, '03/TNDN'), { kind: 'mismatch', code: '03-2/TNDN' })
  assert.equal(checkDocumentTemplate(form, '03-2/TNDN').kind, 'matched')
})

test('matches a code split across PDF columns or Word table cells', () => {
  const pdf = ['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM  Mau so: 03 – 2 / tndn']
  const word = [[[['Mẫu số:'], ['03-2/TNDN']]]]
  assert.equal(checkDocumentTemplate(pdf, '03-2/TNDN').kind, 'matched')
  assert.equal(checkDocumentTemplate(word, '03-2/TNDN').kind, 'matched')
})

test('does not identify a form from an in-text reference or a scan without text', () => {
  assert.equal(checkDocumentTemplate(['Kèm theo tờ khai mẫu số 03/TNDN'], '03/TNDN').kind, 'unknown')
  assert.equal(checkDocumentTemplate([], '03/TNDN').kind, 'unknown')
})

test('matches the loss carryforward title despite split accents in PDF text', () => {
  const file = ['Ph ụụl  c', 'CHUY ỂN L Ỗ', '[01] Kỳ tính thuế']
  const template = ['CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'PHỤ LỤC', 'CHUYỂN LỖ']
  assert.equal(checkDocumentTemplateTitle(file, template).kind, 'matched')
})

test('rejects a real estate appendix selected as a loss carryforward form', () => {
  const file = ['PHỤ LỤC', 'THU NHẬP ĐỐI VỚI HOẠT ĐỘNG CHUYỂN NHƯỢNG BẤT ĐỘNG SẢN']
  assert.equal(checkDocumentTemplateTitle(file, ['CHUYỂN LỖ']).kind, 'mismatch')
})

test('a shared tax field alone cannot identify the form', () => {
  assert.equal(checkDocumentTemplateTitle(['[01] Kỳ tính thuế'], ['CHUYỂN LỖ']).kind, 'unknown')
})
