import test from 'node:test'
import assert from 'node:assert/strict'
import { crc16, vietQrPayload } from '../src/features/disputes-escrow/utils/vietqr.ts'

test('a VietQR payload carries bank, account, amount and an unaccented note with a valid CRC', () => {
  const qr = vietQrPayload('970436', '0123456789', 150000, 'Chi trả Đơn 12')
  assert.ok(qr.startsWith('000201010212'))
  assert.ok(qr.includes('0010A000000727'))
  assert.ok(qr.includes('0006970436' + '01100123456789'))
  assert.ok(qr.includes('5406150000'))
  assert.ok(qr.includes('62180814Chi tra Don 12'))
  assert.match(qr, /6304[0-9A-F]{4}$/)
})

test('the CRC is CRC-16/CCITT-FALSE', () => {
  // Standard check value for "123456789"
  assert.equal(crc16('123456789'), '29B1')
})

test('an account-only code has no amount or note', () => {
  const qr = vietQrPayload('970436', '0123456789')
  assert.ok(!qr.includes('5406') && !qr.includes('6218'))
  assert.equal(qr.slice(-4), crc16(qr.slice(0, -4)))
})
