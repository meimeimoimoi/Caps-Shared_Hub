import { api } from '@/lib/knowledge-api'
import { ApiError } from '@/lib/api-client'
import { knowledgeUploadGuidance } from '@/lib/knowledge-errors'
import { isKnowledgeDemo } from '@/lib/knowledge-data-source'
import type { ManagedTemplate, NewTemplateInput } from '../types'
import {
  fromAdminSummary,
  fromAdminTemplate,
  type AdminTemplateDto,
  type AdminTemplateSummaryDto,
} from './mappers'

/* Quản lý mẫu cho Knowledge Admin. Dev chạy demo thì đọc fixtures; mutation demo sửa thẳng fixtures.
 * API mode uses the workflow admin endpoints (permission KnowledgeManage). */
const fixtures = () => import('./fixtures')
const ADMIN = '/api/v1/admin/templates'

interface Envelope<T> {
  success: boolean
  data: T
  message?: string
}

export async function getTemplates(signal?: AbortSignal) {
  if (isKnowledgeDemo) return structuredClone((await fixtures()).mockTemplates)
  const res = await api.get<Envelope<AdminTemplateSummaryDto[]>>(ADMIN, {
    signal,
  })
  return res.data.map(fromAdminSummary)
}

export async function getTemplate(
  id: string,
  signal?: AbortSignal
): Promise<ManagedTemplate | null> {
  if (isKnowledgeDemo) {
    const tpl = (await fixtures()).mockTemplates.find((x) => x.id === id)
    return tpl ? structuredClone(tpl) : null
  }
  const res = await api.get<Envelope<AdminTemplateDto>>(
    `${ADMIN}/${encodeURIComponent(id)}`,
    { signal }
  )
  return fromAdminTemplate(res.data)
}

/** The sample .docx of one version, drafts included (only when the version hasFile) */
export async function getTemplateFile(
  id: string,
  versionId: string,
  signal?: AbortSignal
) {
  const blob = await api.get<Blob>(
    `${ADMIN}/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/file`,
    { responseType: 'blob', signal, timeout: 60_000 }
  )
  return new File([blob], 'template.docx', { type: blob.type })
}

/** Publishes the newest draft; the version users saw before becomes DEPRECATED */
export async function publishTemplate(id: string) {
  await api.post(`${ADMIN}/${encodeURIComponent(id)}/publish`)
}

/** Deactivates / reactivates; drafts pinned to an older version are unaffected */
export async function setTemplateStatus(
  id: string,
  status: ManagedTemplate['status'],
  actor: string
) {
  if (isKnowledgeDemo) {
    const tpl = (await fixtures()).mockTemplates.find((x) => x.id === id)
    if (!tpl) return
    tpl.status = status
    tpl.history.unshift({
      at: new Date().toISOString(),
      actor,
      text: status === 'ACTIVE' ? 'Kích hoạt lại mẫu' : 'Tạm ngưng mẫu',
    })
    return
  }
  // Activating a never-published template also publishes its draft (server side)
  const action = status === 'ACTIVE' ? 'activate' : 'deactivate'
  await api.post(`${ADMIN}/${encodeURIComponent(id)}/${action}`)
}

/** Puts the sample .docx on the template's draft version; the server refuses when there is no draft */
export async function uploadTemplateFile(id: string, file: File) {
  const form = new FormData()
  form.append('file', file)
  await api.put(`${ADMIN}/${encodeURIComponent(id)}/file`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60_000,
  })
}

export class TemplateDraftUploadError extends Error {
  readonly guidance: ReturnType<typeof knowledgeUploadGuidance>

  constructor(error: unknown) {
    const detail = error instanceof Error ? error.message : 'Vui lòng thử tải tệp lại.'
    super('Đã lưu thông tin bản nháp. Tệp Word chưa được tải lên. ' + detail, { cause: error })
    this.guidance = error instanceof ApiError
      ? knowledgeUploadGuidance(error.code, error.details, error.status)
      : undefined
  }
}
/** Saves the fields as the template's draft, then uploads the sample .docx to that draft; users see it once published */
export async function createTemplate(
  file: File | null,
  input: NewTemplateInput,
  actor: string
): Promise<string> {
  if (isKnowledgeDemo) {
    const list = (await fixtures()).mockTemplates
    const at = new Date().toISOString()
    const id = `tpl-${Date.now().toString(36)}`
    list.unshift({
      id,
      code: input.code,
      title: input.title,
      description: input.description,
      category: input.category,
      status: 'INACTIVE',
      versions: [
        {
          id: `${id}-v1`,
          version: 1,
          publishedAt: at,
          publishedBy: actor,
          changelog: input.changelog,
          fileName: input.fileName,
          fields: input.fields,
          taxYear: input.taxYear,
          workspaces: 0,
        },
      ],
      history: [
        {
          at,
          actor,
          text: input.fileName
            ? `Tải lên ${input.fileName}, phát hành phiên bản 1 (đang tạm ngưng)`
            : 'Tạo mẫu, phát hành phiên bản 1 (đang tạm ngưng)',
        },
      ],
    })
    return id
  }
  const res = await api.post<Envelope<{ templateId: string }>>(ADMIN, {
    code: input.code,
    name: input.title,
    description: input.description,
    fieldSchema: input.fields,
    taxYear: input.taxYear,
    legalMetadata: input.legalMetadata,
  })
  const id = res.data.templateId
  if (file) {
    // Saving again overwrites the same draft, so a retry after a failed upload is safe
    await uploadTemplateFile(id, file).catch((error: unknown) => {
      throw new TemplateDraftUploadError(error)
    })
  }
  return id
}
