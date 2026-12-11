import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blockedShortcut,
  devtoolsLookOpen,
} from '../src/features/review-case/components/viewGuard.ts'

const press = (key, mods = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
})

test('blocks the DevTools, save, print and view-source shortcuts', () => {
  for (const shortcut of [
    press('F12'),
    press('I', { ctrlKey: true, shiftKey: true }),
    press('j', { metaKey: true, shiftKey: true }),
    press('C', { ctrlKey: true, shiftKey: true }),
    press('s', { ctrlKey: true }),
    press('p', { metaKey: true }),
    press('u', { ctrlKey: true }),
  ]) {
    assert.equal(blockedShortcut(shortcut), true, JSON.stringify(shortcut))
  }
})

test('leaves ordinary keys and copy-free shortcuts alone', () => {
  for (const shortcut of [
    press('s'),
    press('F5'),
    press('i', { ctrlKey: true }),
    press('Tab', { ctrlKey: true, shiftKey: true }),
    press('P', { ctrlKey: true, shiftKey: true }),
  ]) {
    assert.equal(blockedShortcut(shortcut), false, JSON.stringify(shortcut))
  }
})

test('docked DevTools show as a large gap between the window and the page', () => {
  const win = { outerWidth: 1920, outerHeight: 1080 }
  assert.equal(devtoolsLookOpen({ ...win, innerWidth: 1920, innerHeight: 960 }), false)
  assert.equal(devtoolsLookOpen({ ...win, innerWidth: 1400, innerHeight: 960 }), true)
  assert.equal(devtoolsLookOpen({ ...win, innerWidth: 1920, innerHeight: 600 }), true)
})
