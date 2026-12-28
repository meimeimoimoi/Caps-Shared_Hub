import { ArrowLeft, ArrowUpRight, GitBranch, FileText } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import { Link, useParams } from 'react-router-dom'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { AmendmentTree } from '../../features/legal-sources/components/AmendmentTree'
import { useSourceTree } from '../../features/legal-sources/hooks/useLegalSources'
import type { AmendmentNode } from '../../features/legal-sources/types'

function findNode(node: AmendmentNode, id: string): AmendmentNode | undefined {
  if (node.id === id) return node
  for (const child of node.children) {
    const found = findNode(child, id)
    if (found) return found
  }
  return undefined
}

/* One legal source in its amendment family: the original at the top, the sources changing it below */
export default function KnowledgeLegalSourcePage() {
  const { id = '' } = useParams()
  const nav = useKnowledgeNav()
  const tree = useSourceTree(id)
  const current = tree.data ? findNode(tree.data, id) : undefined

  return (
    <KnowledgeLayout
      {...nav}
      className={KNOWLEDGE_WORKSPACE_CLASS}
      section="legalSources"
      title={current?.documentNumber}
      breadcrumb={
        <>
          <Link
            to="/knowledge/legal-sources"
            className="text-fg-muted hover:text-fg-strong"
          >
            Văn bản pháp luật
          </Link>
          {current && (
            <>
              {' '}
              <span aria-hidden="true">/</span>{' '}
              <span className="text-fg-strong num" aria-current="page">
                {current.documentNumber}
              </span>
            </>
          )}
        </>
      }
    >
      <Link
        to="/knowledge/legal-sources"
        className="text-fg-muted hover:text-fg-strong mb-3 inline-flex min-h-11 items-center gap-2 text-sm no-underline"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Về danh sách văn bản pháp
        luật
      </Link>
      {tree.data && current ? (
        <>
          <header className="border-border-subtle flex flex-wrap items-start justify-between gap-4 border-b pb-6">
            <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
              <h1 className="text-fg-strong max-w-4xl font-sans text-2xl leading-tight font-semibold break-words sm:text-[28px]">
                {current.documentNumber}
              </h1>
              {current.title && current.title !== current.documentNumber && (
                <p className="text-fg mt-2 max-w-4xl text-base leading-relaxed break-words">
                  {current.title}
                </p>
              )}
            </div>
            <Link
              to={`/knowledge/documents?q=${encodeURIComponent(current.documentNumber)}`}
              className="btn btn-secondary gap-2 rounded-lg text-sm no-underline shadow-none"
            >
              <FileText size={16} aria-hidden="true" /> Xem phiên bản trong kho
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </header>
          <section
            className="paper mt-5 overflow-hidden shadow-none"
            aria-labelledby="amendment-tree"
          >
            <div className="border-border-subtle flex flex-wrap items-center gap-2 border-b px-5 py-4 sm:px-6">
              <GitBranch
                size={18}
                aria-hidden="true"
                className="text-fg-muted"
              />
              <h2
                id="amendment-tree"
                className="text-fg-strong text-lg font-semibold"
              >
                Cây sửa đổi
              </h2>
              <HelpTip label="Cách đọc cây sửa đổi">
                Văn bản gốc nằm trên cùng. Các văn bản bên dưới sửa đổi hoặc
                thay thế văn bản cha. Nhãn “Đang xem” xác định văn bản hiện tại;
                chọn số hiệu để mở văn bản liên quan.
              </HelpTip>
            </div>
            {tree.data.children.length > 0 ? (
              <ul
                className="space-y-3 p-4 sm:p-6"
                aria-label="Quan hệ sửa đổi văn bản"
              >
                <AmendmentTree node={tree.data} currentId={id} />
              </ul>
            ) : (
              <div className="text-fg-muted flex items-start gap-2 px-5 py-5 text-sm sm:px-6">
                <GitBranch
                  size={16}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                <p>
                  Chưa ghi nhận quan hệ sửa đổi hoặc thay thế trong dữ liệu hiện
                  có.
                </p>
              </div>
            )}
          </section>
        </>
      ) : tree.isLoading ? (
        <div role="status" className="paper p-6 text-sm" aria-busy="true">
          Đang tải thông tin văn bản…
        </div>
      ) : (
        <EmptyState
          title="Không thể hiển thị văn bản"
          actions={
            <button
              type="button"
              onClick={() => tree.refetch()}
              className="btn btn-secondary"
            >
              Thử lại
            </button>
          }
        >
          <p role={tree.error ? 'alert' : undefined}>
            {tree.error?.message ??
              'Không tìm thấy văn bản trong dữ liệu quan hệ sửa đổi.'}
          </p>
        </EmptyState>
      )}
    </KnowledgeLayout>
  )
}
