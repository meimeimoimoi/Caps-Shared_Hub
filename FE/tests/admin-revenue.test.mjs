import test from 'node:test'
import assert from 'node:assert/strict'
import {
  presetRange,
  rangeBefore,
} from '../src/features/admin-analytics/utils/revenue.ts'

test('the comparison period has the same length, right before', () => {
  assert.deepEqual(rangeBefore('2026-12-01', '2026-12-23'), {
    from: '2026-11-08',
    to: '2026-11-30',
  })
  assert.deepEqual(rangeBefore('2026-03-01', '2026-03-31'), {
    from: '2026-01-29',
    to: '2026-02-28',
  })
})

test('presets run from the start of the month, quarter or year to today', () => {
  const today = new Date(2026, 11, 23)
  assert.deepEqual(presetRange('month', today), {
    from: '2026-12-01',
    to: '2026-12-23',
  })
  assert.deepEqual(presetRange('quarter', today), {
    from: '2026-10-01',
    to: '2026-12-23',
  })
  assert.deepEqual(presetRange('year', today), {
    from: '2026-01-01',
    to: '2026-12-23',
  })
})
