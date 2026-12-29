import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('../src/', import.meta.url))
const messages = JSON.parse(
  fs.readFileSync(path.join(root, 'lib/i18n/locales/vi/knowledge.json'), 'utf8')
)
const translate = (key) =>
  key.split('.').reduce((value, part) => value?.[part], messages) ?? key

// Render the real page branches with controlled API results, without a browser or server.
function renderPage(name, overrides = {}) {
  const cache = new Map()
  const mocks = {
    KnowledgeLayout: ({ children }) =>
      React.createElement('main', null, children),
    useKnowledgeNav: () => ({}),
    useMotion: () => null,
    useFormatters: () => ({ number: String, dateOnly: () => 'date' }),
    useNavToast: () => ({ toast: null }),
    useTemplates: () => ({ data: [], isLoading: false }),
    useManagedTemplate: () => ({
      template: { title: 'Test template', versions: [] },
    }),
    useReviewQueue: () => ({
      rows: [],
      total: 0,
      query: '',
      setQuery() {},
      isLoading: false,
    }),
    useDocumentStore: () => ({
      rows: [],
      total: 0,
      query: '',
      setQuery() {},
      isLoading: false,
    }),
    useCollection: () => ({
      data: { sources: [], runs: [], schedule: null },
      isLoading: false,
    }),
    useKeywordSet: () => ({ data: undefined, error: null }),
    useDocumentReview: () => ({ review: null, isLoading: false }),
    useDocumentDetail: () => ({ data: null, isLoading: false }),
    useVersionReview: () => ({ comparison: null, isLoading: false }),
    TemplatePreview: () => null,
    openOriginal: () => {},
    ...overrides,
  }
  function load(filename) {
    if (cache.has(filename)) return cache.get(filename).exports
    const module = { exports: {} }
    cache.set(filename, module)
    const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText
    const localRequire = (specifier) => {
      if (specifier === 'react-router-dom')
        return {
          Link: ({ to, children, ...props }) =>
            React.createElement('a', { ...props, href: to }, children),
          useParams: () => ({ id: 'test' }),
          useSearchParams: () => [new URLSearchParams(overrides.searchParams ?? ''), () => {}],
          useNavigate: () => () => {},
        }
      if (specifier === 'react-i18next')
        return { useTranslation: () => ({ t: translate, i18n: { language: 'vi' } }) }
      if (specifier.endsWith('/useTemplates'))
        return {
          useTemplates: mocks.useTemplates,
          useManagedTemplate: mocks.useManagedTemplate,
        }
      if (specifier === '@/components/ui/navigation/pagination')
        return { Pagination: () => null }
      if (specifier === '@/lib/knowledge-data-source')
        return { isKnowledgeDemo: false }
      if (specifier === '@/lib/knowledge-api') {
        const noop = async () => ({})
        return { api: { get: noop, post: noop, put: noop, patch: noop, del: noop } }
      }
      if (specifier === '@/lib/utils')
        return {
          cn: (...args) => args.filter(Boolean).join(' '),
          formatDateTime: () => 'date',
          formatDate: () => 'date',
          foldVietnamese: (value) => value.toLowerCase(),
        }
      const mocked = Object.keys(mocks).filter(
        (key) =>
          specifier.endsWith('/' + key) ||
          (specifier.endsWith('/motion') && key === 'useMotion')
      )
      if (mocked.length)
        return Object.fromEntries(mocked.map((key) => [key, mocks[key]]))
      if (!specifier.startsWith('.') && !specifier.startsWith('@/'))
        return require(specifier)
      const target = specifier.startsWith('@/')
        ? path.join(root, specifier.slice(2))
        : path.resolve(path.dirname(filename), specifier)
      const resolved = [
        ...(path.extname(target) ? [target] : []),
        target + '.tsx',
        target + '.ts',
        path.join(target, 'index.ts'),
      ].find(fs.existsSync)
      return load(resolved)
    }
    vm.runInThisContext(`(function(require,module,exports){${source}\n})`, {
      filename,
    })(localRequire, module, module.exports)
    return module.exports
  }
  return renderToStaticMarkup(
    React.createElement(
      load(path.join(root, 'pages/knowledge-admin', name + '.tsx')).default
    )
  )
}

test('empty document storage offers upload; unmatched search offers clearing the search', () => {
  assert.match(renderPage('KnowledgeDocumentsPage'), /Tải tài liệu lên/)
  const search = renderPage('KnowledgeDocumentsPage', {
    useDocumentStore: () => ({
      rows: [],
      total: 2,
      query: 'unmatched',
      setQuery() {},
    }),
  })
  assert.match(search, /Không có văn bản phù hợp với bộ lọc/)
  assert.match(search, /Xóa bộ lọc/)
  assert.doesNotMatch(search, /Chưa có văn bản trong kho/)
})

test('empty history explains the next step; the fixed source list cannot be edited', () => {
  const html = renderPage('KnowledgeSourcesPage')
  assert.match(html, /Chưa có lịch sử thu thập/)
  assert.match(html, /disabled=""[^>]*>Chạy thu thập ngay/)
  assert.doesNotMatch(html, /Thêm nguồn/)
})

test('missing review, document and comparison include a route back', () => {
  for (const [name, route] of [
    ['KnowledgeReviewPage', 'queue'],
    ['KnowledgeDocumentPage', 'documents'],
    ['KnowledgeVersionPage', 'queue'],
  ]) {
    const html = renderPage(name)
    assert.match(html, new RegExp(`href="/knowledge/${route}"`))
    assert.match(html, /Quay lại/)
  }
})

test('API errors are not presented as empty storage', () => {
  const html = renderPage('KnowledgeDocumentsPage', {
    useDocumentStore: () => ({
      rows: [],
      total: 0,
      query: '',
      error: new Error('API unavailable'),
    }),
  })
  assert.match(html, /API unavailable/)
  assert.doesNotMatch(html, /Chưa có văn bản trong kho/)
})

test('empty queue offers upload and collection source configuration', () => {
  const html = renderPage('KnowledgeQueuePage')
  assert.match(html, /Chưa có văn bản chờ duyệt/)
  assert.match(html, /Tải tài liệu lên/)
  assert.match(html, /Cấu hình nguồn thu thập/)
})


test('empty indexed stage offers review instead of unrelated upload actions', () => {
  const html = renderPage('KnowledgeQueuePage', { searchParams: 'stage=indexed' })
  assert.match(html, /Chưa có văn bản được lập chỉ mục/)
  assert.match(html, /Xem hàng đợi duyệt/)
  assert.match(html, /Về phiên bản trong kho/)
  assert.doesNotMatch(html, /Xem tất cả văn bản/)
  assert.doesNotMatch(html, /Cấu hình nguồn thu thập/)
})


test('review workspace requires original-document checks even after all articles are reviewed', () => {
  const article = {
    id: 'article-1', number: 1, title: 'Phạm vi áp dụng',
    units: [{ id: 'unit-1', label: 'Khoản 1', text: 'Nội dung kiểm tra.', status: 'REVIEWED' }],
  }
  const state = {
    review: {
      documentId: 'document-1', title: 'Văn bản kiểm tra', sourceUrl: '',
      meta: { title: 'Văn bản kiểm tra', number: '01/2026/TT-BTC', docType: 'Thông tư', issuer: 'Bộ Tài chính', issuedAt: '2026-01-01', effectiveAt: '2026-02-01' },
      chapters: [{ title: 'Chương I', articles: [article] }],
    },
    articles: [article], reviewedArticles: 1, warnings: 0,
  }
  const html = renderPage('KnowledgeReviewPage', { useDocumentReview: () => state })
  assert.match(html, /Đối chiếu bản gốc/)
  assert.match(html, /Đối chiếu 0\/5 mục/)
  assert.match(html, /disabled=""[^>]*>Duyệt và lập chỉ mục/)
  assert.doesNotMatch(html, /Cấu trúc bóc tách/)
})


test('document detail marks the known indexing failure despite missing earlier timestamps', () => {
  const html = renderPage('KnowledgeDocumentPage', {
    useDocumentDetail: () => ({
      data: {
        id: 'internal-document-id', title: 'Văn bản kiểm tra', number: '01/2026/TT-BTC',
        issuer: 'Bộ Tài chính', docType: 'Thông tư', currentVersion: 1,
        status: 'INDEX_FAILED', effectiveFrom: '2026-02-01', hasFile: false,
        chapters: [], chunks: [], history: [], rag: null,
        timeline: ['2026-01-01', '2026-01-01', null, '2026-01-02', null],
        versions: [{ no: 1, collectedAt: '2026-01-01', source: 'UPLOAD', status: 'INDEX_FAILED', reviewer: null }],
        indexError: { approvedAt: '2026-01-02', retries: 1, effectiveFrom: '2026-02-01', message: 'Không thể kết nối dịch vụ.' },
      },
    }),
  })
  assert.match(html, /Cần thử lại/)
  assert.match(html, /Chưa ghi nhận thời điểm/)
  assert.match(html, /Thử lập chỉ mục lại/)
  assert.doesNotMatch(html, /internal-document-id/)
})


test('an empty status filter does not claim that the whole store is empty', () => {
  const html = renderPage('KnowledgeDocumentsPage', {
    useDocumentStore: () => ({ rows: [], total: 0, query: '', status: 'EXPIRED', setQuery() {}, setStatus() {} }),
  })
  assert.match(html, /Không có văn bản phù hợp với bộ lọc/)
  assert.match(html, /Xóa bộ lọc/)
  assert.doesNotMatch(html, /Chưa có văn bản trong kho tri thức/)
})
