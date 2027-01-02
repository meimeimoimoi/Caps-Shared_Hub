import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const registration = JSON.parse(fs.readFileSync(new URL('../src/lib/i18n/locales/vi/expertRegistration.json', import.meta.url)))
const expert = JSON.parse(fs.readFileSync(new URL('../src/lib/i18n/locales/vi/expert.json', import.meta.url)))
const source = fs.readFileSync(new URL('../src/features/expert-registration/components/ApplicationStatus.tsx', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
const module = { exports: {} }
const element = React.createElement
const translate = (namespace, key) => key.split('.').reduce((value, part) => value?.[part], namespace === 'expert' ? expert : registration) ?? key
const readinessModule = { exports: {} }
const readinessCode = ts.transpileModule(fs.readFileSync(new URL('../src/features/expert-dashboard/utils/operationReadiness.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
vm.runInThisContext(`(function(module,exports){${readinessCode}\n})`)(readinessModule, readinessModule.exports)
const registrationConstants = { exports: {} }
const constantsCode = ts.transpileModule(fs.readFileSync(new URL('../src/features/expert-registration/constants.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
vm.runInThisContext(`(function(module,exports){${constantsCode}\n})`)(registrationConstants, registrationConstants.exports)
let signingData = { enabled: false }
const dependencies = {
  './SigningPanel': { useSigning: () => ({ query: { data: signingData } }), SigningPanel: () => 'agreement-panel' },
  'react-i18next': { useTranslation: (namespace) => ({ t: (key) => translate(namespace, key) }), Trans: () => null },
  '@/components/ui/layout/page-header': { PageHeader: ({ title, badge }) => element('header', null, title, badge) },
  'react-router-dom': { Link: ({ to, children, ...props }) => element('a', { href: to, ...props }, children) },
  'lucide-react': Object.fromEntries(['ArrowRight', 'ChevronRight', 'Check', 'Circle', 'CheckCircle2', 'Clock3', 'RefreshCw', 'ChevronDown'].map((name) => [name, () => null])),
  '@/hooks/useFormatters': { useFormatters: () => ({ timestamp: (value) => value, money: (value) => String(value), number: (value) => String(value) }) },
  '../constants': registrationConstants.exports,
  './SupplementForm': { SupplementForm: () => element('form') },
  '@/features/expert-qualifications/constants': { COMPETENCY_CODES: ['C1', 'C2', 'C3', 'C4', 'C5'] },
  '@/features/expert-dashboard/utils/operationReadiness': readinessModule.exports,
  '@/features/expert-dashboard/hooks/useExpertPresentation': { useExpertPresentation: () => ({ reason: (code) => expert.readiness[code] ?? code }) },
}
const approvedModule = { exports: {} }
const approvedCode = ts.transpileModule(fs.readFileSync(new URL('../src/features/expert-registration/components/ApprovedSetup.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
vm.runInThisContext(`(function(module,exports,require){${approvedCode}\n})`)(approvedModule, approvedModule.exports, (id) => dependencies[id] ?? require(id))
dependencies['./ApprovedSetup'] = approvedModule.exports
const railModule = { exports: {} }
const railCode = ts.transpileModule(fs.readFileSync(new URL('../src/components/ui/navigation/status-rail.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
dependencies['@/lib/utils'] = { cn: (...values) => values.filter(Boolean).join(' ') }
vm.runInThisContext(`(function(module,exports,require){${railCode}\n})`)(railModule, railModule.exports, (id) => dependencies[id] ?? require(id))
dependencies['@/components/ui/navigation/status-rail'] = railModule.exports
const journeyModule = { exports: {} }
const journeyCode = ts.transpileModule(fs.readFileSync(new URL('../src/features/expert-registration/components/RegistrationJourney.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
vm.runInThisContext(`(function(module,exports,require){${journeyCode}\n})`)(journeyModule, journeyModule.exports, (id) => dependencies[id] ?? require(id))
dependencies['./RegistrationJourney'] = journeyModule.exports
const gate1Module = { exports: {} }
const gate1Code = ts.transpileModule(fs.readFileSync(new URL('../src/features/expert-registration/components/Gate1Status.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
vm.runInThisContext(`(function(module,exports,require){${gate1Code}\n})`)(gate1Module, gate1Module.exports, (id) => dependencies[id] ?? require(id))
dependencies['./Gate1Status'] = gate1Module.exports
vm.runInThisContext(`(function(module,exports,require){${code}\n})`)(module, module.exports, (id) => dependencies[id] ?? require(id))
const { ApplicationStatus } = module.exports
const detail = {
  status: 'NEED_MORE_INFORMATION', canSupplement: true, awaitsNewEvidence: false,
  newEvidenceRequiredFor: [], decisionNote: 'Vui lòng bổ sung hồ sơ đối chiếu.',
  competencies: [
    { code: 'C1', result: 'NEED_MORE_INFORMATION', note: 'Gửi bảng tính thuế có căn cứ.' },
    { code: 'C2', result: 'PASS', note: 'PRIVATE_PASSED_NOTE' },
  ],
}
const render = (supplement, props = {}) => renderToStaticMarkup(element(ApplicationStatus, {
  stage: 'competency', timeline: [], progress: 2, history: [], supplement: false,
  terminal: false, onRefresh: () => {}, refreshing: false,
  supplementFormProps: { submitting: false }, onRequestSupplement: () => {},
  qualificationState: supplement,
  ...props,
}))
const state = (data = detail) => ({ id: 'qualification-123', status: 'NEED_MORE_INFORMATION', canRegister: false, data, loading: false, failed: false })

test('Gate 2 supplement shows real reviewer requests and a direct evidence link, without waiting reassurance', () => {
  const html = render(state())
  assert.ok(html.includes('Cần bổ sung minh chứng năng lực'))
  assert.ok(html.includes(detail.decisionNote))
  assert.ok(html.includes(detail.competencies[0].note))
  assert.ok(html.includes(expert.qualifications.competencies.C1))
  assert.ok(html.includes('href="/expert/qualifications/qualification-123"'))
  assert.ok(html.includes('Bổ sung minh chứng'))
  assert.ok(!html.includes(registration.status.noAction))
  assert.ok(!html.includes('PRIVATE_PASSED_NOTE'))
})

test('loading and failed requests retain recovery navigation without inventing reviewer content', () => {
  for (const [flag, message] of [['loading', 'loading'], ['failed', 'loadFailed']]) {
    const html = render({ ...state(undefined), data: undefined, [flag]: true })
    assert.ok(html.includes(registration.gate2Supplement[message]))
    assert.ok(html.includes('/expert/qualifications/qualification-123'))
    assert.ok(!html.includes(detail.decisionNote))
    assert.ok(!html.includes(registration.status.noAction))
  }
})

test('reapplication requests new evidence and only shows relevant failed competencies', () => {
  const html = render(state({ ...detail, awaitsNewEvidence: true, newEvidenceRequiredFor: ['C3'], competencies: [
    { code: 'C3', result: 'FAIL', note: 'Bổ sung minh chứng mới về kiểm tra số liệu.' },
    { code: 'C1', result: 'PASS', note: 'UNRELATED_NOTE' },
  ] }))
  assert.ok(html.includes(registration.gate2Supplement.newEvidenceTitle))
  assert.ok(html.includes('Bổ sung minh chứng mới về kiểm tra số liệu.'))
  assert.ok(!html.includes('UNRELATED_NOTE'))
})

test('new detail status overrides stale overview and removes the old supplement request', () => {
  const html = render(state({ ...detail, status: 'COMPETENCY_REVIEW' }))
  assert.ok(!html.includes(registration.gate2Supplement.title))
  assert.ok(!html.includes(detail.decisionNote))
  assert.ok(html.includes(registration.status.noAction))
})

test('reviewer text is rendered as text, not interpreted as HTML', () => {
  const html = render(state({ ...detail, decisionNote: '<script>unsafe()</script>' }))
  assert.ok(html.includes('&lt;script&gt;unsafe()&lt;/script&gt;'))
  assert.ok(!html.includes('<script>'))
})

test('preparing evidence explains the minimum submission requirement and opens the existing form', () => {
  const html = render({ ...state({ ...detail, status: 'PREPARING' }), status: 'PREPARING' })
  assert.ok(html.includes(registration.gate2Status.PREPARING.title))
  assert.ok(html.includes(registration.gate2Status.PREPARING.submit))
  assert.ok(html.includes(registration.gate2Status.PREPARING.action))
  assert.ok(html.includes('/expert/qualifications/qualification-123'))
  assert.ok(!html.includes(detail.decisionNote))
  assert.ok(!html.includes(registration.status.noAction))
})

test('failed assessment shows only failed competencies and respects server reapplication permission', () => {
  const failed = { ...detail, status: 'FAIL', decisionNote: 'Chưa đủ căn cứ chuyên môn.', competencies: [
    { code: 'C1', result: 'FAIL', note: 'Cần báo cáo đối chiếu có căn cứ.' },
    { code: 'C2', result: 'PASS', note: 'PASSED_NOTE' },
  ] }
  const blocked = render({ ...state(failed), status: 'FAIL', reapplyDate: '10/03/2027' })
  assert.ok(blocked.includes(failed.decisionNote))
  assert.ok(blocked.includes(failed.competencies[0].note))
  assert.ok(!blocked.includes('PASSED_NOTE'))
  assert.ok(blocked.includes(registration.gate2Status.FAIL.wait))
  assert.ok(!blocked.includes('href="/expert/qualifications"'))
  const allowed = render({ ...state(failed), status: 'FAIL', canRegister: true })
  assert.ok(allowed.includes(registration.gate2Status.FAIL.canReapply))
  assert.ok(allowed.includes('href="/expert/qualifications"'))
  assert.ok(!allowed.includes(registration.status.noAction))
})

test('suspension uses the latest access-event reason, not an old approval note, without reapplication', () => {
  const html = render({ ...state({ ...detail, status: 'SUSPENDED', decisionNote: 'OLD_APPROVAL_NOTE', history: [
    { toStatus: 'SUSPENDED', note: 'OLD_SUSPENSION' },
    { toStatus: 'APPROVED_FOR_SERVICE', note: 'REINSTATED' },
    { toStatus: 'SUSPENDED', note: 'Tạm ngưng do điểm vi phạm.' },
  ] }), status: 'SUSPENDED', canRegister: true })
  assert.ok(html.includes('Tạm ngưng do điểm vi phạm.'))
  assert.ok(html.includes(registration.gate2Status.SUSPENDED.next))
  assert.ok(!html.includes('OLD_APPROVAL_NOTE'))
  assert.ok(!html.includes('OLD_SUSPENSION'))
  assert.ok(!html.includes('href="/expert/qualifications"'))
  assert.ok(!html.includes(registration.status.noAction))
})

test('all three outcome states preserve recovery navigation when detail is loading or unavailable', () => {
  for (const status of ['PREPARING', 'FAIL', 'SUSPENDED']) {
    for (const flag of ['loading', 'failed']) {
      const html = render({ ...state(), status, data: undefined, [flag]: true })
      assert.ok(html.includes(registration.gate2Status[status].title))
      assert.ok(html.includes(registration.gate2Status[flag === 'loading' ? 'loading' : 'loadFailed']))
      assert.ok(html.includes('/expert/qualifications/qualification-123'))
      assert.ok(!html.includes(registration.status.noAction))
    }
  }
})

test('suspension without an access reason does not reuse an unrelated decision note', () => {
  const html = render({ ...state({ ...detail, status: 'SUSPENDED', decisionNote: 'OLD_APPROVAL_NOTE', history: [] }), status: 'SUSPENDED' })
  assert.ok(html.includes(registration.gate2Status.noReason))
  assert.ok(!html.includes('OLD_APPROVAL_NOTE'))
})

const approvedService = { serviceId: 'verification', qualificationStatus: 'APPROVED_FOR_SERVICE', pricing: null, availability: false, bookingAllowed: false, reasons: ['PRICING_PENDING', 'CAPACITY_NOT_SET'] }
const approvedContext = { applicationStatus: 'ELIGIBLE', portalAccess: { allowed: true, capabilities: ['application.view', 'services.manage'] }, services: [approvedService] }
const approved = (context = approvedContext, state = {}) => render(undefined, { stage: 'approved', approvedSetup: { serviceCode: 'verification', context, loading: false, failed: false, ...state } })

test('unsigned demo experts see the agreement before service setup', () => {
  signingData = { enabled: true, digest: 'test' }
  try {
    const html = approved()
    assert.ok(html.includes('agreement-panel'))
    assert.ok(!html.includes('href="/expert/availability"'))
    assert.ok(!html.includes('href="/expert/pricing"'))
  } finally {
    signingData = { enabled: false }
  }
})

test('approval shows only missing setup steps and leads to the exact pricing page first', () => {
  const html = approved()
  assert.ok(html.includes(expert.operation.steps.pricing))
  assert.ok(html.includes(expert.operation.steps.availability))
  assert.ok(html.includes('href="/expert/services/verification/pricing"'))
  assert.ok(!html.includes(registration.status.priceDisconnected))
  assert.ok(!html.includes(registration.approvedSetup.ready))
})

test('valid pricing leaves only intake setup and links directly to availability', () => {
  const html = approved({ ...approvedContext, services: [{ ...approvedService, pricing: { fee: 2000000 }, reasons: ['REQUESTS_TURNED_OFF'] }] })
  assert.ok(!html.includes(expert.operation.steps.pricing))
  assert.ok(html.includes(expert.operation.steps.availability))
  assert.ok(html.includes('href="/expert/availability"'))
})

test('completed setup never claims readiness while the server reports an account restriction', () => {
  const html = approved({ ...approvedContext, services: [{ ...approvedService, pricing: { fee: 2000000 }, availability: true, reasons: ['ACCOUNT_INACTIVE'] }] })
  assert.ok(html.includes(expert.readiness.ACCOUNT_INACTIVE))
  assert.ok(html.includes(registration.approvedSetup.notReady))
  assert.ok(!html.includes(registration.approvedSetup.ready))
})

test('server booking readiness shows completion and intake management', () => {
  const html = approved({ ...approvedContext, services: [{ ...approvedService, pricing: { fee: 2000000 }, availability: true, bookingAllowed: true, reasons: [] }] })
  assert.ok(html.includes(registration.approvedSetup.ready))
  assert.ok(html.includes(registration.approvedSetup.manage))
  assert.ok(!html.includes(expert.operation.steps.pricing))
  assert.ok(!html.includes(expert.operation.steps.availability))
})

test('missing capability or denied portal access does not expose setup links', () => {
  for (const access of [{ allowed: false, capabilities: ['services.manage'] }, { allowed: true, capabilities: ['application.view'] }]) {
    const html = approved({ ...approvedContext, portalAccess: access })
    assert.ok(html.includes(registration.approvedSetup.noAccess))
    assert.ok(!html.includes('href="/expert/services/'))
    assert.ok(!html.includes('href="/expert/availability"'))
  }
})

test('approval loading, errors and missing service do not invent setup completion', () => {
  for (const [context, state, key] of [[undefined, { loading: true }, 'loading'], [undefined, { failed: true }, 'loadFailed'], [{ ...approvedContext, services: [] }, {}, 'loadFailed']]) {
    const html = approved(context, state)
    assert.ok(html.includes(registration.approvedSetup[key]))
    assert.ok(!html.includes(registration.approvedSetup.ready))
    assert.ok(!html.includes('href="/expert/availability"'))
  }
})

test('a server restriction remains visible when it is not explained by a missing setup step', () => {
  const html = approved({ ...approvedContext, services: [{ ...approvedService, pricing: { fee: 2000000 }, availability: true, reasons: ['AVAILABILITY_PENDING'] }] })
  assert.ok(html.includes(expert.readiness.AVAILABILITY_PENDING))
  assert.ok(!html.includes(registration.approvedSetup.ready))
})

test('one journey maps all applicant statuses without adding an AI or final-approval stage', () => {
  const { registrationPhase, registrationJourneySteps } = registrationConstants.exports
  assert.equal(registrationPhase('DRAFT'), 'application')
  for (const status of ['SUBMITTED', 'NEED_MORE_INFORMATION', 'NOT_ELIGIBLE']) assert.equal(registrationPhase(status), 'eligibility')
  assert.equal(registrationPhase('ELIGIBLE'), 'evidence')
  for (const status of ['PREPARING', 'NEED_MORE_INFORMATION']) assert.equal(registrationPhase('ELIGIBLE', status), 'evidence')
  for (const status of ['COMPETENCY_REVIEW', 'PENDING_FINAL_APPROVAL', 'FAIL']) assert.equal(registrationPhase('ELIGIBLE', status), 'review')
  for (const status of ['APPROVED_FOR_SERVICE', 'SUSPENDED']) assert.equal(registrationPhase('ELIGIBLE', status), 'setup')
  assert.deepEqual([...registrationJourneySteps], ['application', 'eligibility', 'evidence', 'review', 'setup'])
})

test('journey marks one current step and links only to existing applicant pages', () => {
  const html = renderToStaticMarkup(element(journeyModule.exports.RegistrationJourney, { phase: 'evidence', qualificationId: 'qualification-123', attention: 'supplement' }))
  assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1)
  assert.ok(html.includes('href="/expert/application"'))
  assert.ok(html.includes('href="/expert/qualifications/qualification-123"'))
  assert.ok(html.includes(registration.journey.attention.supplement))
  assert.ok(!html.includes('/expert/services'))
  assert.ok(!html.includes('/expert/availability'))
  assert.ok(!html.includes(registration.timeline.final))
})

test('draft journey keeps future stages as text rather than bypassing submission through links', () => {
  const html = renderToStaticMarkup(element(journeyModule.exports.RegistrationJourney, { phase: 'application' }))
  assert.ok(!html.includes('href="/expert/qualifications'))
  assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1)
})

const navigation = JSON.parse(fs.readFileSync(new URL('../src/lib/i18n/locales/vi/navigation.json', import.meta.url)))
let sidebarPath = '/expert/application'
let sidebarCapabilities = ['application.view']
const sidebarDependencies = {
  'react-router-dom': { useLocation: () => ({ pathname: sidebarPath }) },
  'react-i18next': { useTranslation: () => ({ t: (key) => key.split('.').reduce((value, part) => value?.[part], navigation) ?? key }) },
  'lucide-react': new Proxy({}, { get: () => () => null }),
  '@/features/expert-context': { useCapabilities: () => ({ has: (capability) => sidebarCapabilities.includes(capability) }), useExpertContext: () => ({ data: { services: [] } }) },
  '@/features/expert-dashboard/hooks/useExpertDashboard': { useExpertDashboard: () => ({}) },
  '@/features/auth/hooks/useWorkspaceHome': { useWorkspaceHome: () => ({ customer: false }) },
  './ExpertSectionTabs': { EXPERT_SECTIONS: [[{ to: '/expert/cases' }], [{ to: '/expert/services' }]] },
  '@/components/ui/layout/app-sidebar': { AppSidebar: ({ groups }) => element('nav', null, groups.flatMap((group) => group.items).map((item) => element('a', { key: item.id, href: item.to, 'aria-current': item.active ? 'page' : undefined }, item.label))) },
}
const sidebarModule = { exports: {} }
const sidebarCode = ts.transpileModule(fs.readFileSync(new URL('../src/app/layouts/expert/ExpertSidebar.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
vm.runInThisContext(`(function(module,exports,require){${sidebarCode}\n})`)(sidebarModule, sidebarModule.exports, (id) => sidebarDependencies[id] ?? require(id))

test('one registration sidebar entry stays active on application, old qualification list and deep links', () => {
  sidebarCapabilities = ['application.view']
  for (const path of ['/expert/application', '/expert/qualifications', '/expert/qualifications/qualification-123']) {
    sidebarPath = path
    const html = renderToStaticMarkup(element(sidebarModule.exports.ExpertSidebar))
    // The label comes from the locale file, so a renamed entry (Phúc 01/01) does not break this check
    assert.equal(html.split(navigation.expertRegistration).length - 1, 1)
    assert.ok(html.includes('href="/expert/application" aria-current="page"'))
    assert.ok(!html.includes(navigation.expertCompetency))
    assert.ok(!html.includes('href="/expert/availability"'))
  }
})

test('merging navigation never unlocks application or operational capabilities', () => {
  sidebarPath = '/expert/qualifications/qualification-123'
  sidebarCapabilities = []
  const html = renderToStaticMarkup(element(sidebarModule.exports.ExpertSidebar))
  assert.ok(html.includes(navigation.expertRegistration))
  assert.ok(!html.includes('href="/expert/application"'))
  assert.ok(!html.includes('aria-current="page"'))
  assert.ok(!html.includes('href="/expert/overview"'))
  assert.ok(!html.includes('href="/expert/services"'))
})

const gate1Application = (status, extra = {}) => ({ status, submittedAt: '2026-12-10T08:00:00Z', decidedAt: null, decisionNote: null, earliestReapplyAt: null, canSupplement: true, eligibility: [], ...extra })
const renderGate1 = (application, extra = {}) => render(undefined, { stage: ({ SUBMITTED: 'eligibility', AI_SCREENING: 'screening', NEED_MORE_INFORMATION: 'additional', NOT_ELIGIBLE: 'ineligible', ELIGIBLE: 'eligible' })[application.status], applicationStatus: application.status, terminal: application.status === 'NOT_ELIGIBLE', gate1: { application, busy: false, onSupplement() {}, onReapply() {}, ...extra } })

test('Gate 1 waiting has a clear next action without AI details, stale requests or an invented deadline', () => {
  const html = renderGate1(gate1Application('SUBMITTED', { decisionNote: 'OLD_REQUEST', eligibility: [{ code: 'EV-01', result: 'NEED_MORE_INFORMATION', note: 'STALE_NOTE' }] }))
  assert.ok(html.includes(registration.gate1.waiting.title))
  assert.ok(html.includes(registration.gate1.waiting.next))
  assert.ok(html.includes('2026-12-10T08:00:00Z'))
  assert.ok(!html.includes('OLD_REQUEST'))
  assert.ok(!html.includes('STALE_NOTE'))
  assert.ok(!html.includes(registration.status.aiDescription))
  assert.ok(!html.includes('countdown'))
})

test('legacy AI status still reads as eligibility review in the applicant UI', () => {
  const html = renderGate1(gate1Application('AI_SCREENING'))
  assert.ok(html.includes(registration.gate1.waiting.title))
  assert.ok(!html.includes(registration.status.aiDescription))
  assert.ok(!html.includes(registration.stages.screening))
})

test('Gate 1 supplement shows real requests once and keeps met requirements in a disclosure', () => {
  const html = renderGate1(gate1Application('NEED_MORE_INFORMATION', { decisionNote: 'Gửi thêm chứng chỉ còn hiệu lực.', eligibility: [
    { code: 'EV-02', result: 'NEED_MORE_INFORMATION', note: 'Chứng chỉ đã hết hạn.' },
    { code: 'EV-01', result: 'PASS', note: 'Đã đối chiếu giấy tờ.' },
    { code: 'EV-03', result: 'NOT_APPLICABLE', note: 'Không thuộc phạm vi yêu cầu.' },
  ] }))
  assert.ok(html.includes(registration.gate1.supplement.action))
  assert.equal((html.match(/Chứng chỉ đã hết hạn\./g) ?? []).length, 1)
  assert.ok(html.includes('<details'))
  assert.ok(html.includes(registration.gate1.completed))
  assert.ok(html.includes(registration.gate1.notApplicable))
  assert.ok(!html.includes(registration.status.noAction))
})

test('supplement capability remains authoritative and does not expose an enabled action', () => {
  const html = renderGate1(gate1Application('NEED_MORE_INFORMATION', { canSupplement: false }))
  assert.ok(html.includes(registration.gate1.supplement.unavailable))
  assert.ok(/disabled=""[^>]*>Bổ sung hồ sơ/.test(html))
})

test('Gate 1 rejection uses the actual note and server date without illustrative reasons', () => {
  const html = renderGate1(gate1Application('NOT_ELIGIBLE', { earliestReapplyAt: '2999-01-01T00:00:00Z', decisionNote: 'Chứng chỉ không phù hợp.', eligibility: [{ code: 'EV-02', result: 'FAIL', note: 'Cần chứng chỉ chuyên môn thuế.' }] }))
  assert.ok(html.includes('Chứng chỉ không phù hợp.'))
  assert.ok(html.includes('Cần chứng chỉ chuyên môn thuế.'))
  assert.ok(html.includes(registration.gate1.failed.wait))
  assert.ok(!html.includes(registration.gate1.failed.action))
  assert.ok(!html.includes(registration.status.illustrative))
  assert.ok(!html.includes(registration.status.experienceUnmet))
})

test('Gate 1 reapplication becomes available only once the server date has elapsed', () => {
  const html = renderGate1(gate1Application('NOT_ELIGIBLE', { earliestReapplyAt: '2020-01-01T00:00:00Z' }))
  assert.ok(html.includes(registration.gate1.failed.action))
  assert.ok(html.includes(registration.gate1.failed.canReapply))
})

test('Gate 1 pass opens the existing qualification instead of registering another service', () => {
  const html = renderGate1(gate1Application('ELIGIBLE', { eligibility: [{ code: 'EV-01', result: 'PASS', note: '' }] }), { qualificationHref: '/expert/qualifications/existing-qualification' })
  assert.ok(html.includes(registration.gate1.passed.title))
  assert.ok(html.includes('href="/expert/qualifications/existing-qualification"'))
  assert.ok(html.includes(registration.gate1.passed.action))
  assert.ok(!html.includes(registration.status.catalogue))
})

const apiModule = { exports: {} }
const apiCode = ts.transpileModule(fs.readFileSync(new URL('../src/features/expert-registration/api/applicationApi.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
vm.runInThisContext(`(function(module,exports,require){${apiCode}\n})`)(apiModule, apiModule.exports, (id) => id === '../constants' ? registrationConstants.exports : { api: {} })

test('the real API mapper keeps legacy AI screening internal', () => {
  assert.equal(apiModule.exports.stageOf('AI_SCREENING'), 'eligibility')
})

let applicationQueryOptions
let applicationQueryResult = { data: { status: 'SUBMITTED' }, isError: false, isPending: false, isFetching: false, refetch() {} }
const applicationHookDeps = {
  react: { useCallback: (fn) => fn },
  '@tanstack/react-query': { useQuery: (options) => { applicationQueryOptions = options; return applicationQueryResult } },
  '@/features/auth/store/authStore': { useAuthStore: (select) => select({ isAuthenticated: true, user: { id: 'user-1' }, sessionScope: 'session-1' }) },
  '../api/applicationApi': { applicationApi: { get() {} } },
  '@/lib/query-client': { queryClient: {} },
}
const applicationHookModule = { exports: {} }
const applicationHookCode = ts.transpileModule(fs.readFileSync(new URL('../src/features/expert-registration/hooks/useExpertApplication.ts', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
vm.runInThisContext(`(function(module,exports,require){${applicationHookCode}\n})`)(applicationHookModule, applicationHookModule.exports, (id) => applicationHookDeps[id] ?? require(id))

test('Gate 1 refresh fallback runs only on read-only states and keeps drafts out of polling', () => {
  applicationHookModule.exports.useExpertApplication()
  for (const status of ['SUBMITTED', 'AI_SCREENING', 'NOT_ELIGIBLE']) assert.equal(applicationQueryOptions.refetchInterval({ state: { data: { status } } }), 30000)
  for (const status of ['DRAFT', 'NEED_MORE_INFORMATION', 'ELIGIBLE']) assert.equal(applicationQueryOptions.refetchInterval({ state: { data: { status } } }), false)
  assert.equal(applicationQueryOptions.refetchOnWindowFocus, true)
})

test('a failed background refresh retains loaded review details instead of replacing them with a load error', () => {
  applicationQueryResult = { ...applicationQueryResult, isError: true }
  const retained = applicationHookModule.exports.useExpertApplication()
  assert.equal(retained.loadFailed, false)
  assert.equal(retained.refreshFailed, true)
  applicationQueryResult = { ...applicationQueryResult, data: undefined }
  const initialFailure = applicationHookModule.exports.useExpertApplication()
  assert.equal(initialFailure.loadFailed, true)
  assert.equal(initialFailure.refreshFailed, false)
})


test('setup panel avoids linking back to its current intake page', () => {
  const html = renderToStaticMarkup(element(approvedModule.exports.ApprovedSetup, {
    currentStep: 'availability', setup: { serviceCode: 'verification', context: { ...approvedContext, services: [{ ...approvedService, pricing: { fee: 2000000 }, reasons: ['REQUESTS_TURNED_OFF'] }] }, loading: false, failed: false },
  }))
  assert.ok(!html.includes('href="/expert/availability"'))
  assert.ok(html.includes(registration.approvedSetup.savedFee))
  assert.ok(html.includes(registration.approvedSetup.deliveryValue))
})

test('intake panel redirects to missing pricing and never invents readiness', () => {
  const html = renderToStaticMarkup(element(approvedModule.exports.ApprovedSetup, {
    currentStep: 'availability', setup: { serviceCode: 'verification', context: approvedContext, loading: false, failed: false },
  }))
  assert.ok(html.includes('href="/expert/services/verification/pricing"'))
  assert.ok(!html.includes(registration.approvedSetup.ready))
})


test('completed intake offers the case workspace only with its server capability', () => {
  for (const allowed of [false, true]) {
    const context = { ...approvedContext, portalAccess: { allowed: true, capabilities: ['services.manage', ...(allowed ? ['cases.work'] : [])] }, services: [{ ...approvedService, pricing: { fee: 2000000 }, bookingAllowed: true, reasons: [] }] }
    const html = renderToStaticMarkup(element(approvedModule.exports.ApprovedSetup, { currentStep: 'availability', setup: { serviceCode: 'verification', context, loading: false, failed: false } }))
    assert.equal(html.includes('href="/expert/cases"'), allowed)
  }
})

const progressModule = { exports: {} }
const progressCode = ts.transpileModule(fs.readFileSync(new URL('../src/features/expert-registration/components/ApplicationProgressRail.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
vm.runInThisContext(`(function(module,exports,require){${progressCode}\n})`)(progressModule, progressModule.exports, (id) => dependencies[id] ?? require(id))

test('wizard rail uses static numbered steps and preserves locked future navigation', () => {
  const html = renderToStaticMarkup(element(progressModule.exports.ApplicationProgressRail, { steps: registrationConstants.exports.steps, step: 0, furthest: 0, onMove: () => {}, missing: ['phone'] }))
  assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1)
  assert.equal((html.match(/disabled=""/g) ?? []).length, 2)
  assert.ok(html.includes('rail-dot-current'))
  assert.ok(!html.includes('motion-reduce:hidden'))
  assert.equal((html.match(/rail-dot-numbered/g) ?? []).length, 3)
  for (const number of [1, 2, 3]) assert.ok(html.includes(`>${number}</span>`))
  assert.ok(html.includes(registration.rail.requirementsTitle))
})

test('wizard rail allows returning to reached steps without marking a later step current', () => {
  const html = renderToStaticMarkup(element(progressModule.exports.ApplicationProgressRail, { steps: registrationConstants.exports.steps, step: 1, furthest: 2, onMove: () => {}, missing: null }))
  assert.ok(!html.includes('disabled=""'))
  assert.equal((html.match(/aria-current="step"/g) ?? []).length, 1)
  assert.equal((html.match(/rail-dot-done/g) ?? []).length, 1)
})
