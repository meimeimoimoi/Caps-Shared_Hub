import test from 'node:test'
import assert from 'node:assert/strict'
import {
  answersOf,
  toBookingAnswer,
} from '../src/features/review-checklists/dossier.ts'

const file = { documentId: 'd1', versionId: 'v1', fileName: 'ledger.xlsx' }
const status = (level, answer) =>
  toBookingAnswer({ code: 'LEDGER', level }, answer)?.status ?? null

// The same table as ReviewDossier.Accepts on the server
test('only a required row needs a file', () => {
  for (const [level, forNone] of [
    ['REQUIRED', null],
    ['REQUIRED_IF_APPLICABLE', 'NOT_APPLICABLE'],
  ]) {
    assert.equal(status(level, undefined), forNone)
    assert.equal(status(level, { files: [] }), forNone)
    assert.equal(status(level, { files: [file] }), 'ATTACHED')
  }
})

test('a row is not ready while a file is still uploading', () => {
  assert.equal(status('REQUIRED', { files: [file], uploading: true }), null)
  assert.equal(
    status('REQUIRED_IF_APPLICABLE', { files: [], uploading: true }),
    null
  )
})

test('an earlier booking fills the rows with its files', () => {
  const row = { name: 'x', level: 'REQUIRED_IF_APPLICABLE' }
  const answers = answersOf({
    rows: [
      { ...row, code: 'A', status: 'ATTACHED', files: [file] },
      { ...row, code: 'B', status: 'NOT_APPLICABLE', files: [] },
    ],
  })
  assert.deepEqual(answers.A.files, [{ ...file, sent: true }])
  assert.deepEqual(answers.B.files, [])
})
