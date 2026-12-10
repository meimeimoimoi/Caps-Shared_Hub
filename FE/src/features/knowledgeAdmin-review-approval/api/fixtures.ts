/* Dữ liệu demo cho knowledgeApi.ts khi chạy dev (isKnowledgeDemo). */
import type {
  DocumentDetail,
  DocumentReview,
  ReviewArticle,
  UnitStatus,
  ArticleChange,
  KnowledgeDocument,
  PipelineSummary,
  UploadResult,
  VersionComparison,
} from '../types'

const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString()

export const mockSummary: PipelineSummary = {
  collectedThisMonth: 12,
  parsing: 1,
  pending: 4,
  indexing: 1,
  indexFailed: 1,
  parseFailed: 1,
  indexed: 126,
}

const minutesAgo = (n: number) =>
  new Date(Date.now() - n * 60_000).toISOString()

/** Kết quả các lần tải lên gần đây, mới nhất trước */
export const mockUploads: UploadResult[] = [
  {
    id: 'up-1',
    fileName: 'TT_78_2014_TT-BTC.pdf',
    number: '78/2014/TT-BTC',
    result: 'QUEUED',
    documentId: 'doc-78-2014',
    uploadedAt: minutesAgo(5),
  },
  {
    id: 'up-2',
    fileName: 'VBHN_TNDN_2026.pdf',
    number: '[số]/VBHN-BTC',
    result: 'NEW_VERSION',
    documentId: 'doc-vbhn-tndn',
    uploadedAt: minutesAgo(5),
  },
  {
    id: 'up-3',
    fileName: 'ND_218_2013.pdf',
    number: '218/2013/NĐ-CP',
    result: 'DUPLICATE',
    documentId: null,
    uploadedAt: minutesAgo(5),
  },
  {
    id: 'up-4',
    fileName: 'CV_chi_phi_scan.pdf',
    number: '[số]/CV-TCT',
    result: 'PARSE_FAILED',
    documentId: null,
    uploadedAt: minutesAgo(5),
  },
  {
    id: 'up-5',
    fileName: 'thong_tu.zip',
    number: null,
    result: 'FILE_INVALID',
    documentId: null,
    uploadedAt: minutesAgo(5),
  },
]

export const mockDocuments: KnowledgeDocument[] = [
  {
    id: 'doc-78-2014',
    number: '78/2014/TT-BTC',
    title: 'Hướng dẫn thi hành Luật Thuế thu nhập doanh nghiệp',
    docType: 'Thông tư',
    source: 'UPLOAD',
    stage: 'review',
    version: null,
    parseWarnings: 2,
    effectiveAt: '2014-08-02',
    queuedAt: daysAgo(9),
  },
  {
    id: 'doc-vbhn-tndn',
    number: '[số]/VBHN-BTC',
    title: 'Văn bản hợp nhất Thông tư hướng dẫn thuế TNDN',
    docType: 'VB hợp nhất',
    source: 'CRAWL',
    stage: 'review',
    version: { no: 3, changed: true },
    parseWarnings: 0,
    effectiveAt: null,
    queuedAt: daysAgo(10),
  },
  {
    id: 'doc-132-2020',
    number: '132/2020/NĐ-CP',
    title: 'Quản lý thuế với doanh nghiệp có giao dịch liên kết',
    docType: 'Nghị định',
    source: 'CRAWL',
    stage: 'review',
    version: null,
    parseWarnings: 0,
    effectiveAt: '2020-12-20',
    queuedAt: daysAgo(10),
  },
  {
    id: 'doc-218-2013',
    number: '218/2013/NĐ-CP',
    title: 'Quy định chi tiết và hướng dẫn thi hành Luật Thuế TNDN',
    docType: 'Nghị định',
    source: 'CRAWL',
    stage: 'review',
    version: null,
    parseWarnings: 1,
    effectiveAt: '2014-02-15',
    queuedAt: daysAgo(10),
  },
  {
    id: 'doc-96-2015',
    number: '96/2015/TT-BTC',
    title: 'Hướng dẫn về thuế TNDN tại Nghị định 12/2015/NĐ-CP',
    docType: 'Thông tư',
    source: 'CRAWL',
    stage: 'parse',
    version: null,
    parseWarnings: 0,
    effectiveAt: '2015-08-06',
    queuedAt: daysAgo(1),
  },
  {
    id: 'doc-20-2017',
    number: '20/2017/NĐ-CP',
    title: 'Quản lý thuế đối với doanh nghiệp có giao dịch liên kết',
    docType: 'Nghị định',
    source: 'CRAWL',
    stage: 'index',
    version: { no: 2, changed: false },
    parseWarnings: 0,
    effectiveAt: '2017-05-01',
    queuedAt: daysAgo(2),
  },
  {
    id: 'doc-14-2008',
    number: '14/2008/QH12',
    title: 'Luật Thuế thu nhập doanh nghiệp',
    docType: 'Luật',
    source: 'UPLOAD',
    stage: 'indexed',
    version: null,
    parseWarnings: 0,
    effectiveAt: '2009-01-01',
    queuedAt: daysAgo(20),
  },
  {
    id: 'doc-126-2020',
    number: '126/2020/NĐ-CP',
    title: 'Quản lý thuế với doanh nghiệp có giao dịch liên kết',
    docType: 'Nghị định',
    source: 'CRAWL',
    stage: 'index',
    version: null,
    parseWarnings: 0,
    effectiveAt: '2020-12-05',
    queuedAt: minutesAgo(30),
    failure: {
      kind: 'INDEX_FAILED',
      title: 'Không thể lập chỉ mục vào kho tri thức',
      message: 'Không kết nối được máy chủ vector sau 30 giây.',
      ref: 'IDX-TIMEOUT-504',
      attempts: 2,
      nextRetryAt: minutesAgo(-10),
      previousVersion: null,
      log: [
        {
          at: minutesAgo(10),
          text: 'Lần thử 2: không kết nối được Qdrant sau 30 giây.',
        },
        {
          at: minutesAgo(20),
          text: 'Lần thử 1: không kết nối được Qdrant sau 30 giây.',
        },
        { at: minutesAgo(21), text: 'Chia đoạn và tạo vector xong: 186 đoạn.' },
        { at: minutesAgo(28), text: 'Lê Thu Hà duyệt văn bản.' },
      ],
    },
  },
  {
    id: 'doc-cv-tct',
    number: '[số]/CV-TCT',
    title: 'Công văn hướng dẫn chi phí được trừ',
    docType: 'Công văn',
    source: 'UPLOAD',
    stage: 'parse',
    version: null,
    parseWarnings: 0,
    effectiveAt: null,
    queuedAt: minutesAgo(90),
    failure: {
      kind: 'PARSE_FAILED',
      title: 'Không bóc tách được cấu trúc văn bản',
      message:
        'File PDF là ảnh quét, không có lớp chữ để nhận dạng Điều, Khoản.',
      ref: 'PARSE-NO-TEXT-422',
      attempts: 3,
      nextRetryAt: null,
      previousVersion: null,
      log: [
        {
          at: minutesAgo(60),
          text: 'Lần thử 3: không tìm thấy lớp chữ. Dừng tự động thử lại.',
        },
        { at: minutesAgo(75), text: 'Lần thử 2: không tìm thấy lớp chữ.' },
        { at: minutesAgo(88), text: 'Lần thử 1: không tìm thấy lớp chữ.' },
        { at: minutesAgo(90), text: 'Lê Thu Hà tải văn bản lên.' },
      ],
    },
  },
]

const unchanged26 = { text: 'Khoản 2 · Điểm 2.6: [nội dung không đổi]' }
const modified = (article: number, heading: string): ArticleChange => ({
  article,
  heading,
  kind: 'MODIFIED',
  before: [
    {
      text: 'Khoản 2 · Điểm 2.5: [nội dung điểm 2.5 phiên bản cũ]',
      change: 'removed',
    },
    unchanged26,
  ],
  after: [
    {
      text: 'Khoản 2 · Điểm 2.5: [nội dung điểm 2.5 đã sửa đổi]',
      change: 'added',
    },
    unchanged26,
  ],
})

/* Điều chỉ có tiêu đề + 1 Khoản, cùng một trạng thái */
const simpleArticle = (
  n: number,
  title: string,
  status: UnitStatus
): ReviewArticle => ({
  id: `d${n}`,
  number: n,
  title,
  units: [
    {
      id: `d${n}-t`,
      label: `Điều ${n} · Tiêu đề`,
      text: `Điều ${n}. ${title}`,
      status,
      heading: true,
    },
    {
      id: `d${n}-k1`,
      label: 'Khoản 1',
      text: `[Nội dung Khoản 1 Điều ${n}]`,
      status,
    },
  ],
})

/** Khóa theo documentId */
export const mockReviews: Record<string, DocumentReview> = {
  'doc-78-2014': {
    documentId: 'doc-78-2014',
    title: 'Hướng dẫn thi hành Luật Thuế thu nhập doanh nghiệp',
    sourceUrl: 'https://vbpl.vn',
    meta: {
      number: '78/2014/TT-BTC',
      docType: 'Thông tư',
      issuer: 'Bộ Tài chính',
      issuedAt: '2014-06-18',
      effectiveAt: '2014-08-02',
    },
    chapters: [
      {
        title: 'Chương I · Quy định chung',
        articles: [
          simpleArticle(1, 'Người nộp thuế', 'REVIEWED'),
          simpleArticle(2, 'Thu nhập chịu thuế', 'REVIEWED'),
          simpleArticle(3, 'Các khoản thu nhập được miễn thuế', 'REVIEWED'),
        ],
      },
      {
        title: 'Chương II · Căn cứ và phương pháp tính thuế',
        articles: [
          simpleArticle(4, 'Thu nhập tính thuế', 'REVIEWED'),
          simpleArticle(5, 'Doanh thu', 'AUTO'),
          {
            id: 'd6',
            number: 6,
            title:
              'Các khoản chi được trừ và không được trừ khi xác định thu nhập chịu thuế',
            units: [
              {
                id: 'd6-t',
                label: 'Điều 6 · Tiêu đề',
                text: 'Điều 6. Các khoản chi được trừ và không được trừ khi xác định thu nhập chịu thuế',
                status: 'REVIEWED',
                heading: true,
              },
              {
                id: 'd6-k1',
                label: 'Khoản 1',
                text: 'Trừ các khoản chi không được trừ nêu tại Khoản 2 Điều này, doanh nghiệp được trừ mọi khoản chi nếu đáp ứng đủ các điều kiện sau:',
                status: 'REVIEWED',
              },
              {
                id: 'd6-k1a',
                label: 'Khoản 1 · Điểm a',
                text: 'Khoản chi thực tế phát sinh liên quan đến hoạt động sản xuất, kinh doanh của doanh nghiệp.',
                status: 'AUTO',
              },
              {
                id: 'd6-k1b',
                label: 'Khoản 1 · Điểm b',
                text: 'Khoản chi có đủ hóa đơn, chứng từ hợp pháp theo quy định của pháp luật.',
                status: 'AUTO',
              },
              {
                id: 'd6-k1c',
                label: 'Khoản 1 · Điểm c',
                text: 'Khoản chi nếu có hóa đơn mua hàng hóa, dịch vụ từng lần có giá trị từ 20 triệu đồng trở lên phải có chứng từ thanh toán không dùng tiền mặt.',
                status: 'WARNING',
                warning:
                  'Số tiền "20 triệu đồng" cần đối chiếu bản gốc: bản quét bị mờ ở dòng này.',
              },
              {
                id: 'd6-k2',
                label: 'Khoản 2',
                text: 'Các khoản chi không được trừ khi xác định thu nhập chịu thuế bao gồm: [nội dung Khoản 2]',
                status: 'AUTO',
              },
            ],
          },
          simpleArticle(7, 'Thu nhập khác', 'AUTO'),
        ],
      },
      {
        title: 'Chương III · Ưu đãi thuế',
        articles: [
          {
            ...simpleArticle(18, 'Điều kiện áp dụng ưu đãi', 'AUTO'),
            units: [
              {
                id: 'd18-t',
                label: 'Điều 18 · Tiêu đề',
                text: 'Điều 18. Điều kiện áp dụng ưu đãi',
                status: 'AUTO',
                heading: true,
              },
              {
                id: 'd18-k1',
                label: 'Khoản 1',
                text: '[Nội dung Khoản 1 Điều 18]',
                status: 'WARNING',
                warning:
                  'Có thể thiếu Điểm c): bản gốc liệt kê a) đến d), bản bóc tách chỉ có a), b), d).',
              },
            ],
          },
          simpleArticle(19, 'Thuế suất ưu đãi', 'AUTO'),
        ],
      },
    ],
  },
}

/* Văn bản chờ duyệt khác chưa có bản bóc tách viết tay: dựng tối thiểu từ mockDocuments
 * để màn rà soát không trống; số mục WARNING khớp cột "Cảnh báo bóc tách" của hàng đợi */
const ISSUER: Record<string, string> = {
  'Nghị định': 'Chính phủ',
  Luật: 'Quốc hội',
}
for (const doc of mockDocuments) {
  if (doc.stage !== 'review' || mockReviews[doc.id]) continue
  const articles = [1, 2, 3, 4, 5].map((n) =>
    simpleArticle(
      n,
      `[Tiêu đề Điều ${n}]`,
      n <= doc.parseWarnings ? 'WARNING' : 'AUTO'
    )
  )
  for (const a of articles.slice(0, doc.parseWarnings))
    a.units[1].warning =
      'Đoạn này đọc không chắc chắn từ bản gốc, cần đối chiếu.'
  mockReviews[doc.id] = {
    documentId: doc.id,
    title: doc.title,
    sourceUrl: 'https://vbpl.vn',
    meta: {
      number: doc.number,
      docType: doc.docType,
      issuer: ISSUER[doc.docType] ?? 'Bộ Tài chính',
      issuedAt: doc.effectiveAt ?? '',
      effectiveAt: doc.effectiveAt ?? '',
    },
    chapters: [
      { title: 'Chương I · Quy định chung', articles: articles.slice(0, 2) },
      { title: 'Chương II · Quy định cụ thể', articles: articles.slice(2) },
    ],
  }
}

const after = (iso: string, minutes: number) =>
  new Date(new Date(iso).getTime() + minutes * 60_000).toISOString()

/** Chi tiết văn bản: VBHN có dữ liệu đầy đủ; văn bản khác dựng tối thiểu từ mockDocuments */
export function getMockDetail(id: string): DocumentDetail | null {
  const doc = mockDocuments.find((d) => d.id === id)
  if (!doc) return null
  const collected = doc.queuedAt
  // Số bước đã xong theo stage hiện tại (Thu thập, Kiểm tra phiên bản, Bóc tách, Rà soát, Index)
  const done = { parse: 2, review: 3, index: 4, indexed: 5 }[doc.stage]
  const base: DocumentDetail = {
    id,
    number: doc.number,
    title: doc.title,
    docType: doc.docType,
    issuer: 'Bộ Tài chính',
    currentVersion: doc.version?.no ?? 1,
    timeline: [0, 1, 2, 3, 4].map((i) =>
      i < done ? after(collected, i * 3) : null
    ),
    rag: null,
    versions: [
      {
        no: doc.version?.no ?? 1,
        collectedAt: collected,
        source: doc.source,
        reviewer: null,
        reviewedAt: null,
        status: {
          parse: 'PENDING_REVIEW',
          review: 'PENDING_REVIEW',
          index: 'APPROVED',
          indexed: 'INDEXED',
        }[doc.stage] as DocumentDetail['versions'][number]['status'],
      },
    ],
    chunks: [],
    chapters: [],
    history: [{ at: collected, actor: 'Hệ thống', text: 'Thu thập văn bản' }],
  }
  if (id !== 'doc-vbhn-tndn') return base

  const approvedAt = after(collected, 2 * 1440 + 425)
  const indexedAt = after(approvedAt, 7)
  return {
    ...base,
    title: 'Văn bản hợp nhất Thông tư hướng dẫn thuế TNDN',
    docType: 'Văn bản hợp nhất',
    timeline: [
      collected,
      after(collected, 2),
      after(collected, 5),
      approvedAt,
      indexedAt,
    ],
    rag: {
      approvedBy: 'Lê Thu Hà',
      approvedAt,
      chunkCount: 312,
      vectorCount: 312,
      indexedAt,
    },
    versions: [
      {
        no: 3,
        collectedAt: collected,
        source: 'CRAWL',
        reviewer: 'Lê Thu Hà',
        reviewedAt: approvedAt,
        status: 'INDEXED',
      },
      {
        no: 2,
        collectedAt: daysAgo(66),
        source: 'CRAWL',
        reviewer: 'Lê Thu Hà',
        reviewedAt: daysAgo(64),
        status: 'SUPERSEDED',
      },
      {
        no: 1,
        collectedAt: daysAgo(207),
        source: 'UPLOAD',
        reviewer: 'Lê Thu Hà',
        reviewedAt: daysAgo(206),
        status: 'SUPERSEDED',
      },
    ],
    chunks: [
      {
        id: 'c-0601',
        path: 'Điều 6 · Tiêu đề',
        text: 'Điều 6. Các khoản chi được trừ và không được trừ khi xác định thu nhập chịu thuế',
      },
      {
        id: 'c-0602',
        path: 'Điều 6 · Khoản 1',
        text: 'Trừ các khoản chi không được trừ nêu tại Khoản 2 Điều này, doanh nghiệp được trừ mọi khoản chi nếu đáp ứng đủ các điều kiện sau:',
      },
      {
        id: 'c-0625',
        path: 'Điều 6 · Khoản 2 · Điểm 2.5',
        text: '[nội dung điểm 2.5 đã sửa đổi]',
      },
      {
        id: 'c-0626',
        path: 'Điều 6 · Khoản 2 · Điểm 2.6',
        text: '[nội dung không đổi]',
      },
    ],
    chapters: [
      {
        title: 'Chương II · Căn cứ và phương pháp tính thuế',
        articles: [
          simpleArticle(4, 'Thu nhập tính thuế', 'REVIEWED'),
          simpleArticle(
            6,
            'Các khoản chi được trừ và không được trừ',
            'REVIEWED'
          ),
          simpleArticle(
            9,
            'Xác định chi phí khấu hao tài sản cố định',
            'REVIEWED'
          ),
        ],
      },
    ],
    history: [
      {
        at: indexedAt,
        actor: 'Hệ thống',
        text: 'Index 312 đoạn vào Qdrant Shared KB; v2 chuyển sang Đã thay thế',
      },
      {
        at: approvedAt,
        actor: 'Lê Thu Hà',
        text: 'Duyệt v3 sau khi đối chiếu 5/5 mục',
      },
      {
        at: after(collected, 5),
        actor: 'Hệ thống',
        text: 'Bóc tách v3: 42 Điều',
      },
      {
        at: after(collected, 2),
        actor: 'Hệ thống',
        text: 'Kiểm tra phiên bản: 4 Điều sửa, 1 Điều thêm',
      },
      {
        at: collected,
        actor: 'Hệ thống',
        text: 'Thu thập tự động v3 từ vbpl.vn',
      },
    ],
  }
}

/** Khóa theo documentId */
export const mockComparisons: Record<string, VersionComparison> = {
  'doc-vbhn-tndn': {
    documentId: 'doc-vbhn-tndn',
    number: '[số]/VBHN-BTC',
    title: 'Văn bản hợp nhất Thông tư hướng dẫn thuế TNDN',
    version: 3,
    prevVersion: 2,
    collectedAt: daysAgo(10),
    collectedBy: 'AUTO',
    changes: [
      modified(6, 'Điều 6. Các khoản chi được trừ và không được trừ'),
      modified(9, 'Điều 9. Xác định chi phí khấu hao tài sản cố định'),
      modified(12, 'Điều 12. Doanh thu để tính thu nhập chịu thuế'),
      {
        article: 20,
        heading: 'Điều 20. [Tên điều mới]',
        kind: 'ADDED',
        before: null,
        after: [{ text: 'Khoản 1: [nội dung điều mới]', change: 'added' }],
      },
      modified(22, 'Điều 22. Ưu đãi thuế thu nhập doanh nghiệp'),
    ],
  },
}

/** Local display samples, never persisted to the knowledge store. */
export const mockCollectionDocuments: import('./knowledgeApi').CollectionDocument[] = [
  { knowledgeDocumentId: 'sample-ai-01', documentNumber: '78/2014/TT-BTC', title: '[Mẫu] Hướng dẫn thi hành Luật Thuế thu nhập doanh nghiệp', chunkCount: 312, status: 'INDEXED' },
  { knowledgeDocumentId: 'sample-ai-02', documentNumber: '132/2020/NĐ-CP', title: '[Mẫu] Quy định quản lý thuế đối với doanh nghiệp có giao dịch liên kết và trách nhiệm kê khai, xác định giá giao dịch liên kết', chunkCount: 186, status: 'INDEXED' },
  { knowledgeDocumentId: 'sample-ai-03', documentNumber: '96/2015/TT-BTC', title: '[Mẫu] Hướng dẫn về thuế thu nhập doanh nghiệp', chunkCount: 94, status: null },
  { knowledgeDocumentId: 'sample-ai-04', documentNumber: '38/2019/QH14', title: '[Mẫu] Luật Quản lý thuế', chunkCount: 458, status: 'INDEXED' },
  { knowledgeDocumentId: 'sample-ai-05', documentNumber: '123/2020/NĐ-CP', title: '[Mẫu] Quy định về hóa đơn, chứng từ', chunkCount: 224, status: null },
  { knowledgeDocumentId: 'sample-ai-06', documentNumber: '80/2021/TT-BTC', title: '[Mẫu] Hướng dẫn thi hành một số điều của Luật Quản lý thuế và quy định chi tiết một số điều của Nghị định số 126/2020/NĐ-CP', chunkCount: 367, status: 'INDEXED' },
  { knowledgeDocumentId: 'sample-ai-07', documentNumber: '67/2025/QH15', title: '[Mẫu] Luật Thuế thu nhập doanh nghiệp', chunkCount: 148, status: null },
  { knowledgeDocumentId: 'sample-ai-08', documentNumber: null, title: '[Mẫu] Tài liệu thu thập chưa có số hiệu văn bản', chunkCount: 23, status: null },
]

/** Illustrative passages for previewing the detail layout, not legal reference content. */
export function mockCollectionChunks(documentId: string): import('./knowledgeApi').CollectionChunk[] {
  if (!mockCollectionDocuments.some((document) => document.knowledgeDocumentId === documentId)) return []
  return [
    'Phạm vi điều chỉnh: đoạn minh họa cách hiển thị nội dung được thu thập và chia nhỏ để tra cứu.',
    'Đối tượng áp dụng: dữ liệu mẫu phục vụ kiểm tra bố cục, không phải nội dung pháp luật chính thức.',
    'Thông tin kê khai gồm hồ sơ, kỳ kê khai và các tài liệu liên quan. Đoạn này minh họa phần nội dung dài hơn khi đọc chi tiết.',
    'Ví dụ về nội dung có nhiều dòng:\n1. Chuẩn bị thông tin.\n2. Kiểm tra dữ liệu.\n3. Đối chiếu với tài liệu gốc.',
    'Đoạn minh họa có phân cấp theo Điều, Khoản và Điểm để kiểm tra nhãn vị trí trong văn bản.',
    'Thông tin hiệu lực và liên kết với phiên bản trong kho được hiển thị theo dữ liệu của từng văn bản.',
  ].map((text, index) => ({ chunkIndex: index + 1, article: `Điều ${Math.floor(index / 2) + 1}`, clause: `Khoản ${index % 2 + 1}`, point: index === 4 ? 'Điểm a' : null, textContent: `[Dữ liệu mẫu] ${text}`, effectiveFrom: null, effectiveTo: null, status: 'SAMPLE' }))
}
