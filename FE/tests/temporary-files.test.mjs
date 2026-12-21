import test from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const file = new URL('../src/features/ai-assistant/hooks/temporaryFiles.ts', import.meta.url)
const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const context = { exports: {}, crypto: webcrypto, TextEncoder, TextDecoder }
vm.runInNewContext(source, context)
const { TemporaryFiles } = context.exports
const hour = 3600000
const first = { id: 'f1', fileName: 'sample.pdf', contentType: 'application/pdf', contentBase64: 'SGVsbG8=', sizeBytes: 5 }
const second = { ...first, id: 'f2', contentBase64: 'U2FtcGxl' }

test('selecting between two versions never exposes another account or chat', async () => {
  const cache = new TemporaryFiles()
  for (const item of [first, second]) await cache.remember('a', 'chat', item, 0)
  assert.equal(cache.list('a', 'chat', 1).length, 2)
  assert.ok(!JSON.stringify(cache.list('a', 'chat', 1)).includes(first.contentBase64))
  assert.equal(await cache.read('a', 'other', 'f1', 1), null)
  assert.equal(await cache.read('b', 'chat', 'f1', 1), null)
  for (const item of [first, second])
    assert.equal((await cache.read('a', 'chat', item.id, 1)).contentBase64, item.contentBase64)
  cache.remove('f2')
  assert.equal(await cache.read('a', 'chat', 'f2', 1), null)
  cache.clear('chat')
  assert.equal(cache.list('a', 'chat', 2).length, 0)
})

test('listing or reading never extends idle expiry, confirmed use respects absolute expiry', async () => {
  const cache = new TemporaryFiles()
  await cache.remember('a', 'chat', first, 0)
  assert.ok(await cache.read('a', 'chat', first.id, hour - 1))
  assert.equal(await cache.read('a', 'chat', first.id, hour), null)
  cache.clear()
  await cache.remember('a', 'chat', first, 0)
  for (let i = 1; i <= 7; i++) await cache.remember('a', 'chat', first, i * hour / 2)
  assert.ok(await cache.read('a', 'chat', first.id, 4 * hour - 1))
  assert.equal(await cache.read('a', 'chat', first.id, 4 * hour), null)
})

test('ending the session invalidates in-flight saves', async () => {
  const cache = new TemporaryFiles()
  const pending = cache.remember('a', 'chat', first, 0)
  cache.clear()
  await pending
  assert.equal(await cache.read('a', 'chat', first.id, 1), null)
})
