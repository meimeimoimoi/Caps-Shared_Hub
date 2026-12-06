import test from 'node:test'
import assert from 'node:assert/strict'
import {
  toDocumentDetail,
  toDocumentReview,
  toKnowledgeDocument,
  toPipelineSummary,
} from '../src/features/knowledgeAdmin-review-approval/api/mappers.ts'

const summary = (over) => ({
  id: 'doc-1',
  legalSourceId: 'src-1',
  documentNumber: '80/2021/TT-BTC',
  docType: 'Thông tư',
  title: 'Hướng dẫn Luật Quản lý thuế',
  versionNo: 1,
  source: 'MANUAL_UPLOAD',
  status: 'PENDING',
  issuedDate: '2021-09-29',
  effectiveFrom: '2022-01-01',
  hasContent: true,
  lastError: null,
  createdAt: '2026-11-06T02:00:00Z',
  ...over,
})

const preview = (over) => ({
  id: 'doc-1',
  documentNumber: '80/2021/TT-BTC',
  docType: 'Thông tư',
  issuingAuthority: 'Bộ Tài chính',
  title: 'Hướng dẫn Luật Quản lý thuế',
  versionNo: 2,
  source: 'CRAWL_VBPL',
  status: 'PENDING',
  issuedDate: '2021-09-29',
  effectiveFrom: '2022-01-01',
  approvedBy: null,
  approvedAt: null,
  rejectionReason: null,
  lastError: null,
  createdAt: '2026-11-06T02:00:00Z',
  fileUrl: null,
  sourceUrl: 'https://vbpl.vn/doc/1',
  contentJson: {
    chapters: [
      {
        number: 'I',
        title: 'Quy định chung',
        articles: [
          {
            number: '1',
            title: 'Phạm vi điều chỉnh',
            units: [
              {
                id: 'd1-0',
                label: 'Mở đầu',
                text: 'Thông tư này...',
                status: 'AUTO',
              },
              {
                id: 'd1-1',
                label: 'Khoản 1',
                text: '...',
                status: 'WARNING',
                warning: 'Thiếu dấu',
              },
            ],
          },
        ],
      },
      { number: null, title: '', articles: [] },
    ],
  },
  ...over,
})

test('a split upload waits for review; a file still parsing or failed is not reviewable', () => {
  assert.equal(toKnowledgeDocument(summary()).stage, 'review')
  assert.equal(toKnowledgeDocument(summary()).source, 'UPLOAD')
  const parsing = toKnowledgeDocument(summary({ hasContent: false }))
  assert.equal(parsing.stage, 'parse')
  assert.equal(parsing.failure, undefined)
  const failed = toKnowledgeDocument(
    summary({ hasContent: false, lastError: 'Scan unreadable' })
  )
  assert.equal(failed.failure?.kind, 'PARSE_FAILED')
  // The raw English exception text is shown as a Vietnamese reason
  assert.match(failed.failure?.message, /Không đọc được nội dung tệp/)
})

test('a second version is flagged as a new version', () => {
  assert.deepEqual(toKnowledgeDocument(summary({ versionNo: 3 })).version, {
    no: 3,
    changed: true,
  })
  assert.equal(toKnowledgeDocument(summary()).version, null)
})

test('approved and indexed versions leave review; a failed index stays reachable', () => {
  assert.equal(toKnowledgeDocument(summary({ status: 'APPROVED' })).stage, 'index')
  const indexed = toKnowledgeDocument(summary({ status: 'INDEXED' }))
  assert.equal(indexed.stage, 'indexed')
  assert.equal(indexed.failure, undefined)
  const failed = toKnowledgeDocument(
    summary({ status: 'INDEX_FAILED', lastError: 'Qdrant down' })
  )
  assert.equal(failed.stage, 'index')
  assert.equal(failed.failure?.kind, 'INDEX_FAILED')
  assert.match(failed.failure?.message, /chưa sẵn sàng/)
})

test('the pipeline counts come from the stats endpoint', () => {
  const s = toPipelineSummary(
    {
      awaitingContent: 2,
      awaitingReview: 3,
      approved: 1,
      indexed: 9,
      parseFailed: 4,
      indexFailed: 5,
    },
    7
  )
  assert.deepEqual(s, {
    collectedThisMonth: 7,
    parsing: 2,
    pending: 3,
    indexing: 1,
    indexFailed: 5,
    parseFailed: 4,
    indexed: 9,
  })
})

test('parsed content becomes chapters, articles and units for review', () => {
  const review = toDocumentReview(preview())
  assert.equal(review.sourceUrl, 'https://vbpl.vn/doc/1')
  assert.equal(review.meta.issuer, 'Bộ Tài chính')
  assert.equal(review.chapters[0].title, 'Chương I · Quy định chung')
  assert.equal(review.chapters[1].title, 'Không thuộc chương nào')
  const article = review.chapters[0].articles[0]
  assert.equal(article.id, 'a-0-0')
  assert.equal(article.number, 1)
  assert.equal(article.units[1].status, 'WARNING')
  assert.equal(article.units[1].warning, 'Thiếu dấu')
})

test('units ticked in ingestion come back reviewed, keeping their warning', () => {
  const p = preview()
  p.contentJson.chapters[0].articles[0].units[1].reviewed = true
  const units = toDocumentReview(p).chapters[0].articles[0].units
  assert.equal(units[0].status, 'AUTO')
  assert.equal(units[1].status, 'REVIEWED')
  assert.equal(units[1].warning, 'Thiếu dấu')
})

test('an upload opens its stored file; no content yet means nothing to review', () => {
  const upload = preview({
    source: 'MANUAL_UPLOAD',
    fileUrl: '/api/v1/knowledge/documents/doc-1/file',
    sourceUrl: null,
  })
  assert.equal(
    toDocumentReview(upload).sourceUrl,
    '/api/v1/knowledge/documents/doc-1/file'
  )
  assert.equal(toDocumentReview(preview({ contentJson: null })), null)
})

test('the detail shows the one version with its decision', () => {
  const detail = toDocumentDetail(
    preview({
      status: 'REJECTED',
      approvedBy: 'admin-1',
      approvedAt: '2026-11-07T00:00:00Z',
      rejectionReason: 'Sai số hiệu',
    })
  )
  assert.equal(detail.versions[0].status, 'REJECTED')
  assert.equal(detail.versions[0].source, 'CRAWL')
  assert.equal(detail.history[0].text, 'Từ chối: Sai số hiệu')
  assert.equal(detail.timeline.length, 5)
})

test('the approver shows as an email or "Bạn", never as a raw id', () => {
  const decided = { status: 'REJECTED', approvedBy: 'admin-1', approvedAt: '2026-11-07T00:00:00Z' }
  const other = toDocumentDetail(preview({ ...decided, approvedByEmail: 'ka@caps.test' }), 'me')
  assert.equal(other.versions[0].reviewer, 'ka@caps.test')
  assert.equal(toDocumentDetail(preview(decided), 'admin-1').versions[0].reviewer, 'Bạn')
  // Decisions stored before the email column only carry the id
  assert.equal(toDocumentDetail(preview(decided), 'me').versions[0].reviewer, 'Quản trị tri thức')
})

test('a retired version shows as no longer used, with the reasons newest first', () => {
  const detail = toDocumentDetail(
    preview({
      status: 'ARCHIVED',
      metadata: {
        reprocess: { reason: 'Lỗi OCR', by: 'admin-1', at: '2026-11-01T00:00:00Z' },
        retire: { reason: 'Đã có văn bản thay thế', by: 'admin-2', at: '2026-11-20T00:00:00Z' },
      },
    })
  )
  assert.equal(detail.versions[0].status, 'RETIRED')
  assert.deepEqual(
    detail.history.map((h) => h.text),
    ['Ngừng sử dụng phiên bản 2: Đã có văn bản thay thế', 'Yêu cầu bóc tách lại: Lỗi OCR']
  )
  assert.equal(detail.history[0].actor, 'admin-2')
})

test('a collection document takes its year from its number, or none', async () => {
  const { yearOf } = await import('../src/features/knowledgeAdmin-review-approval/constants.ts')
  assert.equal(yearOf({ documentNumber: '89/2026/TT-BTC' }), '2026')
  assert.equal(yearOf({ documentNumber: '67/2025/QH15' }), '2025')
  // A year needs slashes on both sides: no number, or a bare number, gives none
  assert.equal(yearOf({ documentNumber: null }), '')
  assert.equal(yearOf({ documentNumber: 'Công văn 2026' }), '')
})

test('a collection document takes its kind from the code after the last slash of its number', async () => {
  const { docTypeOf } = await import('../src/features/knowledgeAdmin-review-approval/constants.ts')
  const kind = (documentNumber, title = '') => docTypeOf({ documentNumber, title })
  assert.equal(kind('89/2026/TT-BTC'), 'Thông tư')
  assert.equal(kind('218/2013/NĐ-CP'), 'Nghị định')
  assert.equal(kind('218/2013/ND-CP'), 'Nghị định')
  assert.equal(kind('05/VBHN-BTC'), 'VB hợp nhất')
  assert.equal(kind('12/2015/TTLT-BTC-BKHĐT'), 'Thông tư liên tịch')
  // A National Assembly number is a law unless the title says resolution
  assert.equal(kind('67/2025/QH15'), 'Luật')
  assert.equal(kind('43/2022/QH15', 'Nghị quyết về chính sách tài khóa'), 'Nghị quyết')
  assert.equal(kind(null), 'Khác')
  assert.equal(kind('1234/TCT-CS'), 'Khác')
})
