import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api-client'
import {
  fromAdminTemplate,
  type AdminTemplateDto,
  type AdminTemplateSummaryDto,
} from '@/features/knowledgeAdmin-templates/api/mappers'

const KEY = ['private', 'admin', 'template-approvals'] as const
const BASE = '/api/v1/admin/templates/approvals'

export function usePendingTemplates(enabled: boolean) {
  return useQuery({
    queryKey: KEY,
    queryFn: async ({ signal }) =>
      (await api.get<{ data: AdminTemplateSummaryDto[] }>(BASE, { signal }))
        .data,
    enabled,
  })
}

/** A version a system admin approved; PUBLISHED is the one users draft from, DEPRECATED a replaced one */
export interface ApprovedTemplateDto {
  templateId: string
  code: string
  name: string
  versionNo: number
  taxYear: number
  status: 'PUBLISHED' | 'DEPRECATED'
  decidedAt: string
}

export function useApprovedTemplates(enabled: boolean) {
  return useQuery({
    queryKey: [...KEY, 'approved'],
    queryFn: async ({ signal }) =>
      (
        await api.get<{ data: ApprovedTemplateDto[] }>(`${BASE}/approved`, {
          signal,
        })
      ).data,
    enabled,
  })
}

export function useTemplateApprovals(id: string) {
  const qc = useQueryClient()
  const queue = usePendingTemplates(!id)
  const detail = useQuery({
    queryKey: [...KEY, id],
    enabled: !!id,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data } = await api.get<{ data: AdminTemplateDto }>(
        `${BASE}/${encodeURIComponent(id)}`,
        { signal }
      )
      const template = fromAdminTemplate(data)
      template.versions[0].checking = true
      return template
    },
  })
  const decision = useMutation({
    mutationFn: ({
      expectedRevision,
      decision,
      reason,
    }: {
      expectedRevision: string
      decision: 'APPROVE' | 'REJECT'
      reason?: string
    }) =>
      api.post(`${BASE}/${encodeURIComponent(id)}/decision`, {
        expectedRevision,
        decision,
        reason,
      }),
    onSettled: () =>
      qc.invalidateQueries({ queryKey: KEY, refetchType: 'none' }),
  })
  return { queue, detail, decision }
}
