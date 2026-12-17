import test from 'node:test'
import assert from 'node:assert/strict'
import {
  netOf,
  validatePricing,
} from '../src/features/expert-pricing/model.ts'

// Default admin policy: 500,000 to 30,000,000 VND in steps of 10,000
const limits = {
  minFee: 500_000,
  maxFee: 30_000_000,
  feeStep: 10_000,
  minTurnaroundDays: 1,
  maxTurnaroundDays: 7,
  changeWarningPercent: 50,
}

test('a fee in range and in steps of 10,000 is valid', () => {
  assert.deepEqual(
    validatePricing({ fee: '500000' }, limits),
    {}
  )
  assert.deepEqual(
    validatePricing({ fee: '30000000' }, limits),
    {}
  )
})

test('fees outside the range, off the step or not whole are rejected', () => {
  for (const fee of [
    '490000',
    '505000',
    '30010000',
    '0',
    '-10000',
    '1.5',
    'abc',
    '',
  ])
    assert.equal(
      validatePricing({ fee }, limits).fee,
      'feeInvalid',
      fee
    )
})

test('the net amount rounds down like the server', () => {
  assert.equal(netOf(1_000_000, 25), 750_000)
  assert.equal(netOf(1_000_000, 33), 670_000)
  assert.equal(netOf(500_000, 50), 250_000)
  assert.equal(netOf(1_234_567, 0), 1_234_567)
})
