import test from 'node:test'
import assert from 'node:assert/strict'
import {
  releaseSplit,
  toEscrow,
} from '../src/features/disputes-escrow/api/escrowMappers.ts'

const dto = (status) => ({
  id: 'esc-1',
  reviewCaseId: 'case-1',
  userId: 'user-1',
  amount: 1_000_001,
  status,
  createdAt: '2026-11-06T01:00:00Z',
  updatedAt: '2026-11-06T02:00:00Z',
})

test('billing states map to the escrow page states', () => {
  assert.equal(toEscrow(dto('HELD')).status, 'HELD')
  assert.equal(toEscrow(dto('RELEASED')).status, 'PAYOUT_SCHEDULED')
  assert.equal(toEscrow(dto('REFUNDED')).status, 'REFUNDED')
  // An unknown state must not offer release or refund
  assert.notEqual(toEscrow(dto('SOMETHING_NEW')).status, 'HELD')
  const e = toEscrow(dto('HELD'))
  assert.equal(e.caseId, 'case-1')
  assert.equal(e.paidAt, '2026-11-06T01:00:00Z')
})

test('the escrow shows billing’s settled split, and none while held', () => {
  assert.equal(toEscrow(dto('HELD')).split, null)
  const settled = toEscrow({
    ...dto('RELEASED'),
    userRefundAmount: 100_000,
    expertPayoutAmount: 630_001,
    platformFeeAmount: 270_000,
  })
  assert.deepEqual(settled.split, {
    client: 100_000,
    expert: 630_001,
    platform: 270_000,
  })
})

test('a released case reads as paid out only once every transfer went through', () => {
  const released = (extra) => toEscrow({ ...dto('RELEASED'), ...extra })
  assert.equal(released({ payoutStatus: 'PENDING' }).status, 'PAYOUT_SCHEDULED')
  assert.equal(released({ payoutStatus: 'FAILED' }).status, 'PAYOUT_FAILED')
  assert.equal(
    released({ payoutStatus: 'SUCCEEDED', refundStatus: 'FAILED' }).status,
    'REFUND_FAILED'
  )
  assert.equal(released({ refundStatus: 'PENDING' }).status, 'REFUND_PENDING')
  const paid = released({
    payoutStatus: 'SUCCEEDED',
    transferredAt: '2026-11-15T03:00:00Z',
  })
  assert.equal(paid.status, 'PAID')
  assert.equal(paid.nextAt, '2026-11-15T03:00:00Z')
})

test('the release split rounds the fee down like billing', () => {
  assert.deepEqual(releaseSplit(1_000_001, 20), {
    fee: 200_000,
    expert: 800_001,
  })
  assert.deepEqual(releaseSplit(500_000, 0), { fee: 0, expert: 500_000 })
  assert.deepEqual(releaseSplit(500_000, 100), { fee: 500_000, expert: 0 })
})
