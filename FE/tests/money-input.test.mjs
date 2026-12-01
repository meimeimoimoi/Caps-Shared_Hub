import test from 'node:test'
import assert from 'node:assert/strict'
import { caretAfterDigits, parseMoneyInput } from '../src/features/drafting/utils/moneyInput.ts'

test('typing past 9.999 keeps growing the amount', () => {
  assert.equal(parseMoneyInput('1.0000', 'vi'), '10000')
  assert.equal(parseMoneyInput('10.0000', 'vi'), '100000')
  assert.equal(parseMoneyInput('1,0000', 'en'), '10000')
})

test('deleting a digit mid-number keeps it parseable', () => {
  assert.equal(parseMoneyInput('10.00', 'vi'), '1000')
})

test('decimal and junk input stay invalid', () => {
  assert.equal(parseMoneyInput('1,5', 'vi'), '1,5')
  assert.equal(parseMoneyInput('1.5', 'en'), '1.5')
  assert.equal(parseMoneyInput('12a', 'vi'), '12a')
  assert.equal(parseMoneyInput('', 'vi'), '')
})

test('caret stays after the same digit when groups shift', () => {
  // Deleting "2" from "1.2|34.567" leaves "134.567"; caret belongs after "1"
  assert.equal(caretAfterDigits('134.567', 1), 1)
  // Typing "9" after "1" in "134.567" gives "1.934.567"; caret belongs after "9"
  assert.equal(caretAfterDigits('1.934.567', 2), 3)
  assert.equal(caretAfterDigits('1.234', 4), 5)
})
