import test from 'node:test'
import assert from 'node:assert/strict'
import { fileNameOf } from '../src/features/knowledgeAdmin-review-approval/utils/fileName.ts'

test('fileNameOf prefers the UTF-8 name, then the plain one, then the fallback', () => {
  assert.equal(
    fileNameOf(
      `attachment; filename=nghi-dinh.docx; filename*=UTF-8''Ngh%E1%BB%8B%20%C4%91%E1%BB%8Bnh.docx`,
      'x'
    ),
    'Nghị định.docx'
  )
  assert.equal(fileNameOf('attachment; filename="tt-80.docx"', 'x'), 'tt-80.docx')
  assert.equal(fileNameOf(undefined, '80-2021-TT-BTC.docx'), '80-2021-TT-BTC.docx')
})
