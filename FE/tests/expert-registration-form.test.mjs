import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
globalThis.requestAnimationFrame = (callback) => { callback(); return 0 }
const compile = (path) => ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const constants = { exports: {} }
vm.runInThisContext(`(function(module,exports){${compile('../src/features/expert-registration/constants.ts')}\n})`)(constants, constants.exports)
const actual = { exports: {} }
vm.runInThisContext(`(function(module,exports,require){${compile('../src/features/expert-registration/api/applicationApi.ts')}\n})`)(actual, actual.exports, id => id === '../constants' ? constants.exports : {})
const hookCode = compile('../src/features/expert-registration/hooks/useRegistrationForm.ts')
const fixture = () => ({ id: 'application-1', status: 'DRAFT', canEdit: true, minYearsExperience: 5, missingRequirements: [], changesRequired: [], profile: { displayName: 'Expert', phone: '0901234567', yearsExperience: 5 }, requiredEvidence: ['CV', 'EV-01', 'EV-02'], declarations: [{ code: 'ACCURACY', language: 'vi', text: 'Accuracy' }, { code: 'PROFESSIONAL_CONDUCT', language: 'vi', text: 'Conduct' }], evidence: [{ code: 'CV', id: 'cv' }, { code: 'EV-01', id: 'legal' }, { code: 'EV-02', id: 'tax' }] })
function harness(overrides = {}, application = fixture()) {
  let app = application, cursor = 0, nativeErrors = {}, focused = 0
  const slots = [], calls = []
  const form = { querySelector: (selector) => selector.includes('phone') ? { value: '0901234567' } : selector.includes('years') ? { value: '5' } : null }
  const react = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial; return [slots[index], (value) => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }] },
    useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] },
    useMemo: (fn) => fn(), useCallback: (fn) => fn, useEffect: () => {},
  }
  const api = {
    save: async (profile) => { calls.push('save'); return { ...app, profile: { ...app.profile, yearsExperience: Number(profile.years) } } },
    submit: async () => { calls.push('submit'); return { ...app, status: 'SUBMITTED' } },
    supplement: async () => { calls.push('supplement'); return { ...app, status: 'SUBMITTED' } },
    upload: async () => app,
    ...overrides,
  }
  const user = { id: 'user-1', name: 'Expert', email: 'expert@caps.test', phone: '0901234567', status: 'ACTIVE' }
  const useAuthStore = (select) => select({ user })
  useAuthStore.getState = () => ({ user, updateUser: () => {} })
  const evidenceCode = (key) => ({ 'Legal eligibility': 'EV-01', 'Professional qualifications': 'EV-02', 'Continuing professional development': 'EV-03', 'Professional ethics': 'EV-04', Confidentiality: 'EV-05' })[key] ?? key
  const deps = {
    react,
    'react-i18next': { useTranslation: () => ({ t: (key) => key, i18n: { language: 'vi' } }) },
    '@/lib/validation/formValidation': { focusInvalidField: () => { focused++ } },
    '@/lib/validation/formIssues': { collectFormIssues: () => ({ errors: nativeErrors }) },
    '@/lib/validation/vietnamPhone': { normalizeVietnamPhone: (value) => value?.trim() || null },
    '@/lib/api-client': { ApiError: class extends Error {} },
    '@/features/auth/api/authApi': { authApi: { uploadAvatar: async () => '' } },
    '@/features/auth/store/authStore': { useAuthStore },
    '../constants': constants.exports,
    '../api/applicationApi': { applicationApi: api, identityIssue: actual.exports.identityIssue, evidenceCode, toProfile: () => ({ ...constants.exports.initial, name: 'Expert', phone: '0901234567', years: '5' }), toFiles: (value) => Object.fromEntries(['CV', ...constants.exports.criteria].map((key) => [key, value.evidence.filter((file) => file.code === evidenceCode(key)).map((file) => ({ ...file, uploading: false }))])) },
    './useApplicationLifecycle': { messageFor: () => ({ key: 'messages.failed' }) },
  }
  const module = { exports: {} }
  vm.runInThisContext(`(function(module,exports,require){${hookCode}\n})`)(module, module.exports, (id) => { assert.ok(deps[id], `Unexpected import ${id}`); return deps[id] })
  const run = () => { cursor = 0; const result = module.exports.useRegistrationForm({ application: app, setApplication: (value) => { app = value } }); result.formRef.current = form; return result }
  run()
  return { run, api, form, calls, setErrors: (errors) => { nativeErrors = errors }, focused: () => focused }
}
const tick = () => new Promise((resolve) => setImmediate(resolve))
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const event = (h) => ({ preventDefault() {}, currentTarget: h.form })
const review = (h) => { let state = h.run(); state.toggleAgreed('ACCURACY', true); state.toggleAgreed('PROFESSIONAL_CONDUCT', true); state = h.run(); state.move(2); return h.run() }

test('both steps reject a partial ID or mixed papers even with a legacy EV-01 file', async () => {
  for (const kinds of [['IDENTITY_FRONT'], ['IDENTITY_BACK'], ['PASSPORT','IDENTITY_FRONT'], ['PASSPORT','IDENTITY_BACK'], ['PASSPORT','IDENTITY_FRONT','IDENTITY_BACK'], ['RESIDENCE']]) {
    const app = { ...fixture(), identity: kinds.map(kind => ({ kind })) }
    assert.equal(actual.exports.identityComplete(app.identity), false)
    assert.equal(actual.exports.toFiles(app)['Legal eligibility'], undefined)
    for (const step of [1,2]) {
      const h = harness({}, app)
      review(h).move(step)
      await h.run().advance(event(h))
      assert.equal(h.run().step, 1)
      assert.equal(h.run().confirmingSubmission, false)
      assert.deepEqual(h.calls, [])
    }
  }
})

test('complete paper sets exclude expired or removed draft images', () => {
  const front = {kind:'IDENTITY_FRONT'}, back = {kind:'IDENTITY_BACK'}, passport = {kind:'PASSPORT'}
  assert.ok(actual.exports.identityComplete([front,back]))
  assert.ok(actual.exports.identityComplete([passport,{kind:'RESIDENCE'}]))
  assert.ok(actual.exports.identityComplete([passport,{...front,erasedAt:'2026-01-01'}]))
  assert.equal(actual.exports.identityIssue([front,{...back,expiresAt:'2000-01-01'}]),'identity.missingBack')
})

test('review submission waits for confirmation and cancellation keeps the draft editable', async () => {
  const h = harness()
  await review(h).advance(event(h))
  assert.equal(h.run().confirmingSubmission, true)
  assert.deepEqual(h.calls, [])
  h.run().cancelSubmission()
  assert.equal(h.run().confirmingSubmission, false)
  await h.run().advance(event(h))
  h.run().confirmSubmission()
  await tick()
  assert.deepEqual(h.calls, ['save', 'submit'])
})

test('progress navigation validates the actual form even when the page heading is outside it', () => {
  const h = harness(); h.setErrors({ name: { code: 'required' } }); h.run().move(1)
  assert.equal(h.run().step, 0)
  assert.ok(h.run().formErrors.name)
})

test('manual saving waits for an in-flight auto-save and does not lose typed data', async () => {
  const first = deferred(); let writes = 0
  const h = harness({ save: async () => { writes++; return writes === 1 ? first.promise : fixture() } })
  h.run().update('name', 'Updated expert'); let state = h.run(); state.flushAutoSave(); await tick()
  const manual = state.saveDraft(); await tick(); assert.equal(writes, 1)
  first.resolve(fixture()); await manual
  assert.equal(writes, 2)
  assert.equal(h.run().profile.name, 'Updated expert')
  assert.equal(h.run().autoSave.status, 'saved')
})

test('double submission sends only one submit request after saving the draft', async () => {
  const sent = deferred(); const h = harness({ submit: async () => { h.calls.push('submit'); return sent.promise } }); const state = review(h)
  const first = state.advance(event(h), true); const second = state.advance(event(h), true); await tick()
  assert.deepEqual(h.calls, ['save', 'submit'])
  sent.resolve({ ...fixture(), status: 'SUBMITTED' }); await Promise.all([first, second])
  assert.equal(h.run().notice, 'wizard.submitted')
})

test('file action errors use the page alert and clear on retry', async () => {
  const h = harness()
  for (const [file, error] of [
    [{ name: 'cv.zip', size: 100 }, 'validation.fileFormat'],
    [{ name: 'cv.pdf', size: 11 * 1024 * 1024 }, 'validation.fileSize'],
  ]) {
    await h.run().chooseFiles('CV', [file])
    assert.equal(h.run().error, error)
    assert.equal(h.run().formErrors.CV, undefined)
  }
  await h.run().chooseFiles('CV', [{ name: 'cv.pdf', size: 100 }])
  assert.equal(h.run().error, '')
})

test('failed evidence uploads report an action error without marking a field invalid', async () => {
  const h = harness({ upload: async () => { throw new Error('test failure') } })
  await h.run().chooseFiles('Professional qualifications', [{ name: 'test.pdf', size: 100 }])
  assert.equal(h.run().error, 'messages.failed')
  assert.equal(h.run().isUploading, false)
  assert.equal(h.run().formErrors['Professional qualifications'], undefined)
})

test('multiple CVs are rejected before upload and a failed replacement keeps the saved CV', async () => {
  const ids = []
  const h = harness({ upload: async (_code, _file, _progress, id) => {
    ids.push(id)
    throw new Error('Upload failed')
  } })
  const file = { name: 'new.pdf', size: 100 }
  await h.run().chooseFiles('CV', [file, file])
  assert.deepEqual(ids, [])
  await h.run().chooseFiles('CV', [file], 'cv')
  assert.deepEqual(ids, ['cv'])
  assert.deepEqual(h.run().files.CV.map((f) => f.id), ['cv'])
})

test('sequential uploads keep progress separate even with identical file names', async () => {
  const first = deferred()
  const second = deferred()
  const callbacks = []
  const h = harness({ upload: (code, file, progress) => {
    callbacks.push(progress)
    return callbacks.length === 1 ? first.promise : second.promise
  } })
  const file = { name: 'evidence.pdf', size: 1024 }
  const pending = h.run().chooseFiles('Professional qualifications', [file, { ...file }])
  const active = () => h.run().files['Professional qualifications'].filter((item) => item.uploading)
  callbacks[0](49)
  assert.equal(active()[0].transfer.index, 1)
  assert.equal(active()[0].transfer.total, 2)
  assert.equal(active()[0].transfer.percent, 49)
  first.resolve(fixture())
  await tick()
  callbacks[1](25)
  callbacks[0](100)
  assert.equal(active().length, 1)
  assert.equal(active()[0].transfer.index, 2)
  assert.equal(active()[0].transfer.percent, 25)
  second.resolve(fixture())
  await pending
  assert.equal(active().length, 0)
  assert.equal(h.run().isUploading, false)
})

test('pending uploads block moving or submitting and keep a visible file placeholder', async () => {
  const upload = deferred(); const h = harness({ upload: () => upload.promise }); const state = h.run()
  const pending = state.chooseFiles('CV', [{ name: 'cv.pdf', size: 100 }]); await tick()
  assert.equal(h.run().isUploading, true)
  assert.ok(h.run().files.CV.some((file) => file.uploading))
  await h.run().advance(event(h)); assert.deepEqual(h.calls, [])
  assert.equal(h.run().error, 'wizard.uploadPending')
  upload.resolve(fixture()); await pending; assert.equal(h.run().isUploading, false)
})

test('fresh server requirements return the applicant to the right step without posting submit', async () => {
  const h = harness({ save: async () => ({ ...fixture(), missingRequirements: ['EV-01'] }) }); await review(h).advance(event(h), true)
  assert.equal(h.run().step, 1)
  assert.ok(h.run().formErrors['Legal eligibility'])
  assert.ok(!h.calls.includes('submit'))
})

test('a new server experience threshold returns to profile details', async () => {
  const h = harness({ save: async () => ({ ...fixture(), minYearsExperience: 7 }) }); await review(h).advance(event(h), true)
  assert.equal(h.run().step, 0)
  assert.ok(h.run().formErrors.years)
  assert.ok(!h.calls.includes('submit'))
})

test('failed saves retain entered data and can be retried', async () => {
  let fail = true; const h = harness({ save: async () => { if (fail) throw new Error('offline'); return fixture() } })
  h.run().update('name', 'Retained expert'); await h.run().saveDraft()
  assert.equal(h.run().autoSave.status, 'failed')
  assert.equal(h.run().profile.name, 'Retained expert')
  fail = false; await h.run().saveDraft(); assert.equal(h.run().autoSave.status, 'saved')
})

test('new edits immediately replace the saved confirmation with an unsaved state', async () => {
  const h = harness(); await h.run().saveDraft()
  assert.equal(h.run().draftSaved, true)
  h.run().update('name', 'Another edit')
  assert.equal(h.run().draftSaved, false)
  assert.equal(h.run().autoSave.status, 'pending')
})

test('requested information is resubmitted on the same application rather than creating a new submission', async () => {
  const h = harness({}, { ...fixture(), status: 'NEED_MORE_INFORMATION', canEdit: false })
  await review(h).advance(event(h), true)
  assert.deepEqual(h.calls, ['save', 'supplement'])
  assert.equal(h.run().notice, 'messages.supplementSent')
})

test('starting a Gate 1 reapplication creates only a draft through the existing save call', async () => {
  let writes = 0
  const pending = deferred()
  const h = harness({ save: async () => { writes++; return pending.promise } }, { ...fixture(), status: 'NOT_ELIGIBLE', canEdit: false })
  const state = h.run()
  const first = state.startReapplication(); const second = state.startReapplication()
  await tick(); assert.equal(writes, 1)
  pending.resolve({ ...fixture(), id: 'new-draft' }); await Promise.all([first, second])
  assert.equal(h.run().step, 0)
  assert.equal(h.run().notice, 'gate1.draftCreated')
  assert.ok(!h.calls.includes('submit'))
})

test('reapplication failures retain the existing application and recover the action lock', async () => {
  let writes = 0
  const h = harness({ save: async () => { writes++; throw new Error('REAPPLY_TOO_EARLY') } }, { ...fixture(), status: 'NOT_ELIGIBLE', canEdit: false })
  await h.run().startReapplication(); await h.run().startReapplication()
  assert.equal(writes, 2)
  assert.equal(h.run().submitting, false)
  assert.equal(h.run().error, 'messages.failed')
})
