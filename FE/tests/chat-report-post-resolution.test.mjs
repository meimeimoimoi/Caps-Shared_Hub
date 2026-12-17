import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { knowledgeErrorText } from '../src/lib/knowledge-errors.ts'

const require = createRequire(import.meta.url)
const feRoot = fileURLToPath(new URL('../', import.meta.url))
const srcRoot = path.join(feRoot, 'src')

const readJson = (rel) =>
  JSON.parse(fs.readFileSync(path.join(srcRoot, rel), 'utf8'))

const readText = (rel) => fs.readFileSync(path.join(feRoot, rel), 'utf8')

function loadTsWithMocks(relPath, mocks) {
  const filename = path.join(srcRoot, relPath)
  const cache = new Map()
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports
    const module = { exports: {} }
    cache.set(file, module)
    const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText
    const localRequire = (specifier) => {
      if (specifier in mocks) return mocks[specifier]
      if (!specifier.startsWith('.') && !specifier.startsWith('@/')) {
        return require(specifier)
      }
      const base = specifier.startsWith('@/')
        ? path.join(srcRoot, specifier.slice(2))
        : path.resolve(path.dirname(file), specifier)
      const resolved = [
        base,
        base + '.ts',
        base + '.tsx',
        path.join(base, 'index.ts'),
      ].find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile())
      if (!resolved) {
        throw new Error(`Cannot resolve ${specifier} from ${file}`)
      }
      return load(resolved)
    }
    vm.runInThisContext(`(function(require,module,exports){${source}\n})`, {
      filename: file,
    })(localRequire, module, module.exports)
    return module.exports
  }
  return load(filename)
}

test('knowledgeErrorText maps collection metadata error codes to Vietnamese', () => {
  const cases = [
    ['METADATA_UPDATE_EMPTY', 400, 'Provide at least one metadata field to update.'],
    ['INVALID_DOCUMENT_STATUS', 400, 'Unsupported lifecycle status.'],
    ['STATUS_REASON_REQUIRED', 400, 'A reason is required to change the document status.'],
    ['INVALID_EFFECTIVE_PERIOD', 400, 'effectiveFrom must not be after effectiveTo.'],
    ['COLLECTION_DOCUMENT_HAS_VERSION', 409, 'These vectors belong to a stored version.'],
  ]
  for (const [code, status, serverMsg] of cases) {
    const out = knowledgeErrorText(serverMsg, status, code)
    assert.match(out, /[À-ỹ]/, `${code} must map to Vietnamese text`)
    assert.notEqual(out, serverMsg, `${code} must not expose raw English text`)
  }
})

test('vi and en locales define chatReport notification and admin keys with matching placeholders', () => {
  const viCommon = readJson('lib/i18n/locales/vi/common.json')
  const enCommon = readJson('lib/i18n/locales/en/common.json')
  for (const key of [
    'confirmed',
    'confirmedWithReply',
    'notAnError',
    'notAnErrorWithReply',
  ]) {
    assert.equal(typeof viCommon.notifications.chatReport[key], 'string')
    assert.equal(typeof enCommon.notifications.chatReport[key], 'string')
  }
  for (const key of ['confirmedWithReply', 'notAnErrorWithReply']) {
    assert.match(viCommon.notifications.chatReport[key], /\{\{reply\}\}/)
    assert.match(enCommon.notifications.chatReport[key], /\{\{reply\}\}/)
  }
  for (const key of ['confirmed', 'notAnError']) {
    assert.doesNotMatch(viCommon.notifications.chatReport[key], /\{\{reply\}\}/)
    assert.doesNotMatch(enCommon.notifications.chatReport[key], /\{\{reply\}\}/)
  }

  const viAdmin = readJson('lib/i18n/locales/vi/admin.json')
  const enAdmin = readJson('lib/i18n/locales/en/admin.json')
  assert.equal(typeof viAdmin.navigation.chatReports, 'string')
  assert.equal(typeof enAdmin.navigation.chatReports, 'string')
  for (const key of [
    'openInCollection',
    'openDocInCollection',
    'openCollection',
  ]) {
    assert.equal(typeof viAdmin.chatReports[key], 'string')
    assert.equal(typeof enAdmin.chatReports[key], 'string')
  }
  assert.match(viAdmin.chatReports.openDocInCollection, /\{\{docNumber\}\}/)
  assert.match(enAdmin.chatReports.openDocInCollection, /\{\{docNumber\}\}/)
})

test('useNotifications maps CHAT_ANSWER_REPORT_RESOLVED outcomes, replies, and deep-links', () => {
  const items = [
    {
      id: 'n-1',
      type: 'CHAT_ANSWER_REPORT_RESOLVED',
      readAt: null,
      data: {
        reportId: 'r-1',
        conversationId: 'conv-1',
        messageId: 'msg-1',
        status: 'CONFIRMED',
        adminReply: '  Updated Circular 78  ',
        link: '/ai-assistant?conversationId=conv-1&messageId=msg-1',
      },
    },
    {
      id: 'n-2',
      type: 'CHAT_ANSWER_REPORT_RESOLVED',
      readAt: '2026-12-17T08:00:00Z',
      data: {
        reportId: 'r-2',
        conversationId: 'conv-2',
        messageId: 'msg-2',
        status: 'CONFIRMED',
        adminReply: '   ',
        link: '',
      },
    },
    {
      id: 'n-3',
      type: 'CHAT_ANSWER_REPORT_RESOLVED',
      readAt: null,
      data: {
        reportId: 'r-3',
        conversationId: 'conv-3',
        messageId: 'msg-3',
        status: 'NOT_AN_ERROR',
        adminReply: 'Matches Decree 320',
      },
    },
    {
      id: 'n-4',
      type: 'CHAT_ANSWER_REPORT_RESOLVED',
      readAt: null,
      data: {
        reportId: 'r-4',
        status: 'NOT_AN_ERROR',
        adminReply: null,
      },
    },
    {
      id: 'n-5',
      type: 'CHAT_ANSWER_REPORT_RESOLVED',
      readAt: null,
      data: {
        status: 'OPEN',
      },
    },
  ]

  const { useNotifications } = loadTsWithMocks(
    'features/notifications/hooks/useNotifications.ts',
    {
      '@tanstack/react-query': {
        useQuery: () => ({ data: { items } }),
        useMutation: () => ({ mutate: () => {} }),
        useQueryClient: () => ({ invalidateQueries: () => {} }),
      },
      'react-i18next': {
        useTranslation: () => ({
          t: (key, vars) => (vars ? `${key}:${JSON.stringify(vars)}` : key),
        }),
      },
      '@/features/auth': {
        useAuthStore: (sel) => sel({ user: { id: 'u-1' }, token: 'tok' }),
      },
      '../api/notificationApi': {
        getMyNotifications: async () => ({ items }),
        markAllNotificationsRead: async () => {},
        markNotificationsRead: async () => {},
      },
      '@/features/review-case/mapper': {
        caseCode: (id) => id,
      },
    }
  )

  const res = useNotifications({ bankAccountsPath: '/wallet' })
  assert.equal(res.notifications.length, 4)

  assert.deepEqual(res.notifications[0], {
    id: 'n-1',
    text: 'notifications.chatReport.confirmedWithReply:{"reply":"Updated Circular 78"}',
    to: '/ai-assistant?conversationId=conv-1&messageId=msg-1',
    read: false,
  })
  assert.deepEqual(res.notifications[1], {
    id: 'n-2',
    text: 'notifications.chatReport.confirmed',
    to: '/ai-assistant?conversationId=conv-2&messageId=msg-2',
    read: true,
  })
  assert.deepEqual(res.notifications[2], {
    id: 'n-3',
    text: 'notifications.chatReport.notAnErrorWithReply:{"reply":"Matches Decree 320"}',
    to: '/ai-assistant?conversationId=conv-3&messageId=msg-3',
    read: false,
  })
  assert.deepEqual(res.notifications[3], {
    id: 'n-4',
    text: 'notifications.chatReport.notAnError',
    to: '/ai-assistant',
    read: false,
  })
})

test('updateCollectionDocumentMetadata calls PATCH collection metadata endpoint with 35s timeout', async () => {
  const calls = []
  const { updateCollectionDocumentMetadata } = loadTsWithMocks(
    'features/knowledgeAdmin-review-approval/api/knowledgeApi.ts',
    {
      '@/lib/api-client': { ApiError: class ApiError extends Error {} },
      '@/lib/knowledge-api': {
        api: {
          patch: async (url, body, config) => {
            calls.push({ url, body, config })
          },
        },
      },
      '@/features/auth/store/authStore': {
        useAuthStore: { getState: () => ({ user: { id: 'u-1' } }) },
      },
      '@/lib/knowledge-data-source': { isKnowledgeDemo: false },
    }
  )

  const payload = {
    effectiveFrom: '2025-01-01',
    clearEffectiveTo: true,
    status: 'EXPIRED',
    reason: 'Superseded',
  }
  await updateCollectionDocumentMetadata('doc/1', payload)

  assert.deepEqual(calls, [
    {
      url: '/api/v1/knowledge/documents/collection/doc%2F1/metadata',
      body: payload,
      config: { timeout: 35_000 },
    },
  ])
})

test('cross-contract invariants hold for role separation and report-to-collection jump guard', () => {
  const chatReportDetail = readText(
    'src/features/chat-reports/components/ChatReportDetail.tsx'
  )
  assert.match(
    chatReportDetail,
    /report\.status === 'CONFIRMED' && canManageKnowledge/
  )
  assert.match(
    chatReportDetail,
    /hasAnyPermission\(user,\s*\[\s*Permission\.KnowledgeManage\s*,?\s*\]\)/
  )

  const routes = readText('src/app/routes/index.tsx')
  assert.match(
    routes,
    /const CHAT_REPORTS = \[\s*Permission\.DisputeResolve,\s*Permission\.KnowledgeManage,?\s*\]/
  )
  assert.match(routes, /<PermissionRoute anyOf=\{CHAT_REPORTS\}/)

  const controller = readText(
    '../BE/workflow/Api/Controllers/AdminChatReportsController.cs'
  )
  assert.match(
    controller,
    /\[ApiController,\s*RequirePermission\(Permission\.DisputeResolve,\s*Permission\.KnowledgeManage\)\]/
  )

  const permissionMatrix = readText(
    '../BE/auth/Application/Common/PermissionMatrix.cs'
  )
  assert.doesNotMatch(
    permissionMatrix,
    /Permission\.KnowledgeManage\s*=>\s*SystemAdmin/
  )
})
