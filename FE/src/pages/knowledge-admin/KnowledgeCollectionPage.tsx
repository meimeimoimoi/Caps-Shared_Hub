import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import { useState } from 'react'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useNavToast } from '@/hooks/useNavToast'
import { Toast } from '@/components/ui/feedback/toast'
import { PageHeader } from '@/components/ui/layout/page-header'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { CollectionPanel } from '../../features/knowledgeAdmin-review-approval/components/CollectionPanel'

export default function KnowledgeCollectionPage() {
  const nav = useKnowledgeNav()
  const [query, setQuery] = useState('')
  // The detail page comes back here with a toast after deleting
  const navToast = useNavToast()
  return (
    <KnowledgeLayout
      {...nav}
      className={KNOWLEDGE_WORKSPACE_CLASS}
      section="collection"
      breadcrumb="Thu thập bằng AI"
    >
      <PageHeader
        className="border-border-subtle border-b pb-5 [&_h1]:font-sans [&_h1]:text-2xl [&_h1]:leading-tight [&_h1]:font-semibold sm:[&_h1]:text-[28px]"
        title="Thu thập bằng AI"
        help="Danh sách văn bản và các đoạn nội dung đang có trong dữ liệu tra cứu AI. Dữ liệu chưa liên kết là dữ liệu chưa có bản ghi phiên bản tương ứng trong kho văn bản."
      />
      <CollectionPanel query={query} onQueryChange={setQuery} />
      {navToast.toast && (
        <Toast message={navToast.toast} onDone={navToast.clearToast} />
      )}
    </KnowledgeLayout>
  )
}
