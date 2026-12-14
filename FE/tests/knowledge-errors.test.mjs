import test from 'node:test'
import assert from 'node:assert/strict'
import { knowledgeErrorText as text } from '../src/lib/knowledge-errors.ts'

test('a known code wins over the English message', () => {
  assert.equal(
    text('Document not found.', 404, 'DOCUMENT_NOT_FOUND'),
    'Không tìm thấy văn bản này.'
  )
})

test('English and axios messages never reach the screen', () => {
  for (const [message, status, code] of [
    ['Network Error'],
    ['timeout of 15000ms exceeded'],
    ['Request failed with status code 502', 502],
    ['page must be at least 1', 400, 'INVALID_PAGING'],
  ])
    assert.match(text(message, status, code), /[À-ỹ]/)
})

test('a Vietnamese reason from the server is kept', () => {
  const reason = 'Tên nhóm "core" bị trùng.'
  assert.equal(text(reason, 400, 'INVALID_KEYWORD_SET'), reason)
})
