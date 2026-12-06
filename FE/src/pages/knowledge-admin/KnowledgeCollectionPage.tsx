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
      section="collection"
      breadcrumb="Collection AI"
      search={query}
      onSearchChange={setQuery}
    >
      <PageHeader
        title="Collection AI"
        help="Văn bản đang có vector trong Qdrant, đọc qua ingestion từ ai-service. Văn bản không có metadata là vector chưa có bản ghi trong kho."
      />
      <CollectionPanel query={query} />
      {navToast.toast && (
        <Toast message={navToast.toast} onDone={navToast.clearToast} />
      )}
    </KnowledgeLayout>
  )
}
