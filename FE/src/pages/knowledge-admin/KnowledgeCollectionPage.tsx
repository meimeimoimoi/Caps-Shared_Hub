import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { PageHeader } from '@/components/ui/layout/page-header'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { CollectionPanel } from '../../features/knowledgeAdmin-review-approval/components/CollectionPanel'

export default function KnowledgeCollectionPage() {
  const nav = useKnowledgeNav()
  return (
    <KnowledgeLayout {...nav} section="collection" breadcrumb="Collection AI">
      <PageHeader
        title="Collection AI"
        help="Văn bản đang có vector trong Qdrant, đọc qua ingestion từ ai-service. Dòng có nhãn đỏ là vector chưa có metadata trong kho."
      />
      <div className="mt-8">
        <CollectionPanel />
      </div>
    </KnowledgeLayout>
  )
}
