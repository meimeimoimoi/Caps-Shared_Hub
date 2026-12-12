import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

const root = new URL('../src/lib/i18n/locales/', import.meta.url)
const read = (language, file) => JSON.parse(readFileSync(new URL(`${language}/${file}`, root), 'utf8'))
// Plural forms differ per language, so compare the key without its suffix
const keys = (node, path = '') =>
  Object.entries(node).flatMap(([key, value]) =>
    value && typeof value === 'object'
      ? keys(value, `${path}${key}.`)
      : [`${path}${key}`.replace(/_(zero|one|two|few|many|other)$/, '')]
  )

// A key missing on one side shows the raw key (vi) or Vietnamese text (en) on screen
for (const file of readdirSync(new URL('vi/', root))) {
  test(`vi and en have the same keys in ${file}`, () => {
    assert.deepEqual([...new Set(keys(read('vi', file)))].sort(), [...new Set(keys(read('en', file)))].sort())
  })
}
