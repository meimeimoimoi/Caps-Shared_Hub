import {
  api,
  ApiError,
  getApiBaseUrl,
  refreshAccessToken,
} from '@/lib/api-client'
import { getAccessToken, isSignedIn } from '@/lib/access-token'
import type {
  AnswerReportInput,
  AssistantAnswer,
  ChatAttachmentInput,
  ChatMessage,
  Citation,
  Conversation,
  SuggestedAction,
  TransferDraftContext,
  UpdateUserTaxProfileInput,
  UserTaxProfile,
} from '../types'

export type ChatStreamStage =
  | 'query_rewrite'
  | 'scope_routing'
  | 'retrieval'
  | 'generation'

const KNOWN_STREAM_STAGES = new Set<string>([
  'query_rewrite',
  'scope_routing',
  'retrieval',
  'generation',
])

const chatBase = `${getApiBaseUrl().endsWith('/api') ? '/v1' : '/api/v1'}/chat`

interface Envelope<T> {
  success: boolean
  data: T
}

interface ConversationsSummaryDto {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}

interface CitationDto {
  docNumber: string
  docTitle: string
  article: string | null
  clause: string | null
  point: string | null
  text: string | null
  effectiveFrom: string | null
  effectiveTo: string | null
}

interface ChatMessageDto {
  id: string
  conversationId: string
  sender: string
  content: string
  periodStart: string | null
  periodEnd: string | null
  scopeResult: string | null
  answerStatus: string | null
  citations: CitationDto[] | null
  suggestedActions?: SuggestedAction[] | null
  createdAt: string
}

interface SendChatMessageResultDto {
  userMessageDto: ChatMessageDto
  aiMessageDto: ChatMessageDto
  suggestedActions?: SuggestedAction[] | null
}

interface TransferDraftResponseDto {
  conversationId: string
  sourceMessageId: string
  suggestedTitle: string
  periodStart: string | null
  periodEnd: string | null
  citations: CitationDto[]
  initialDataJson: string
}

const formatCitationSource = (c: CitationDto): string => {
  const parts = [
    [c.docNumber, c.docTitle].filter(Boolean).join(' — '),
    c.article,
    c.clause,
    c.point,
  ].filter(Boolean)
  return parts.join(', ')
}

const mapCitation = (c: CitationDto, index: number, prefix: string): Citation => ({
  id: `${prefix}-cite-${index}`,
  source: formatCitationSource(c),
  excerpt: c.text ?? '',
  docNumber: c.docNumber,
  docTitle: c.docTitle,
  article: c.article,
  clause: c.clause,
  point: c.point,
  effectiveFrom: c.effectiveFrom,
  effectiveTo: c.effectiveTo,
})

const mapMessage = (dto: ChatMessageDto): ChatMessage => ({
  id: dto.id,
  role: dto.sender === 'USER' ? 'user' : 'assistant',
  content: dto.content,
  citations: dto.citations
    ? dto.citations.map((c, index) => mapCitation(c, index, dto.id))
    : dto.sender === 'AI'
      ? []
      : undefined,
  periodStart: dto.periodStart,
  periodEnd: dto.periodEnd,
  scopeResult: dto.scopeResult,
  answerStatus: dto.answerStatus,
  suggestedActions: dto.suggestedActions ?? undefined,
  createdAt: dto.createdAt,
})

const mapTurnResult = (
  result: SendChatMessageResultDto
): { userMessage: ChatMessage; aiMessage: ChatMessage } => {
  const aiMessage = mapMessage(result.aiMessageDto)
  if (!aiMessage.suggestedActions && result.suggestedActions) {
    aiMessage.suggestedActions = result.suggestedActions
  }
  return {
    userMessage: mapMessage(result.userMessageDto),
    aiMessage,
  }
}

/** Title the workflow service stores until the first answered turn renames the chat. */
const SERVER_DEFAULT_TITLE = 'New Conversation'

/** Empty title means "untitled"; the UI shows a translated fallback. */
const displayTitle = (title: string | null | undefined) =>
  !title || title === SERVER_DEFAULT_TITLE ? '' : title

export async function listConversations(
  signal?: AbortSignal
): Promise<Conversation[]> {
  const res = await api.get<Envelope<ConversationsSummaryDto[]>>(
    `${chatBase}/conversations`,
    { signal }
  )
  return (res.data ?? []).map((c) => ({
    id: c.id,
    title: displayTitle(c.title),
    updatedAt: c.updatedAt,
  }))
}

export async function createConversation(
  title?: string | null
): Promise<Conversation> {
  const res = await api.post<Envelope<ConversationsSummaryDto>>(
    `${chatBase}/conversations`,
    { title: title ?? null }
  )
  return {
    id: res.data.id,
    title: displayTitle(res.data.title),
    updatedAt: res.data.updatedAt,
  }
}

/** Clears the whole history; resolves with how many chats were deleted. */
export async function deleteAllConversations(): Promise<number> {
  const res = await api.del<Envelope<number>>(`${chatBase}/conversations`)
  return res.data ?? 0
}

export async function deleteConversation(conversationId: string): Promise<void> {
  await api.del(`${chatBase}/conversations/${encodeURIComponent(conversationId)}`)
}

/** Reports an AI answer as wrong; the server keeps a snapshot of the turns around it. */
export async function reportAnswer(
  messageId: string,
  input: AnswerReportInput,
  temporaryChat?: string
): Promise<void> {
  await api.post(
    `${chatBase}/messages/${encodeURIComponent(messageId)}/reports` + (temporaryChat ? "?temporaryChat=" + encodeURIComponent(temporaryChat) : ""),
    input
  )
}

export async function getConversationMessages(
  conversationId: string,
  signal?: AbortSignal
): Promise<ChatMessage[]> {
  const res = await api.get<Envelope<ChatMessageDto[]>>(
    `${chatBase}/conversations/${encodeURIComponent(conversationId)}/messages`,
    { signal }
  )
  return (res.data ?? []).map(mapMessage)
}

export async function sendChatMessage(
  conversationId: string,
  payload: {
    content: string
    periodStart?: string | null
    periodEnd?: string | null
    attachments?: ChatAttachmentInput[] | null
  }
): Promise<{ userMessage: ChatMessage; aiMessage: ChatMessage }> {
  const res = await api.post<Envelope<SendChatMessageResultDto>>(
    `${chatBase}/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      content: payload.content,
      periodStart: payload.periodStart ?? null,
      periodEnd: payload.periodEnd ?? null,
      attachments:
        payload.attachments && payload.attachments.length > 0
          ? payload.attachments
          : null,
    },
    { timeout: 0 }
  )
  return mapTurnResult(res.data)
}

function buildAbsoluteApiUrl(path: string): string {
  const base = getApiBaseUrl()
  return `${base}${path}`
}

async function openStreamResponse(
  url: string,
  body: string
): Promise<Response> {
  let token = getAccessToken()
  if (!token && isSignedIn()) {
    token = await refreshAccessToken().catch(() => null)
  }

  const send = (authToken: string | null) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'X-Caps-Client': 'spa',
    }
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`
    }
    return fetch(url, { method: 'POST', headers, body })
  }

  let response = await send(token)
  if (response.status === 401 && isSignedIn()) {
    const refreshed = await refreshAccessToken(token).catch(() => null)
    if (refreshed) {
      response = await send(refreshed)
    }
  }
  return response
}

export async function sendChatMessageStream(
  conversationId: string,
  payload: {
    content: string
    periodStart?: string | null
    periodEnd?: string | null
    attachments?: ChatAttachmentInput[] | null
  },
  onStage?: (stage: ChatStreamStage) => void
): Promise<{ userMessage: ChatMessage; aiMessage: ChatMessage }> {
  const url = buildAbsoluteApiUrl(
    `${chatBase}/conversations/${encodeURIComponent(conversationId)}/messages/stream`
  )
  const body = JSON.stringify({
    content: payload.content,
    periodStart: payload.periodStart ?? null,
    periodEnd: payload.periodEnd ?? null,
    attachments:
      payload.attachments && payload.attachments.length > 0
        ? payload.attachments
        : null,
  })

  const response = await openStreamResponse(url, body)
  if (!response.ok) {
    let message = response.statusText || 'Request failed'
    let code: string | undefined
    try {
      const errorData = (await response.json()) as {
        message?: string
        detail?: string
        code?: string
      }
      message = errorData.message || errorData.detail || message
      code = errorData.code
    } catch {
      // Non-JSON error body; keep status text.
    }
    throw new ApiError(message, response.status, code)
  }

  if (!response.body) {
    throw new ApiError('Missing stream body from AI service.', response.status)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalResult: SendChatMessageResultDto | null = null

  const processEventBlock = (block: string) => {
    let eventName = 'message'
    const dataLines: string[] = []

    for (const rawLine of block.split(/\r?\n/)) {
      if (rawLine.startsWith('event:')) {
        eventName = rawLine.slice('event:'.length).trim()
      } else if (rawLine.startsWith('data:')) {
        dataLines.push(rawLine.slice('data:'.length).trimStart())
      }
    }

    if (dataLines.length === 0) return
    const rawData = dataLines.join('\n')

    if (eventName === 'stage') {
      const parsed = JSON.parse(rawData) as { stage?: string }
      if (parsed.stage && KNOWN_STREAM_STAGES.has(parsed.stage)) {
        onStage?.(parsed.stage as ChatStreamStage)
      }
      return
    }

    if (eventName === 'result') {
      const envelope = JSON.parse(rawData) as Envelope<SendChatMessageResultDto>
      finalResult = envelope.data
      return
    }

    if (eventName === 'error') {
      const parsed = JSON.parse(rawData) as {
        code?: string
        message?: string
        status?: number
      }
      throw new ApiError(
        parsed.message || 'AI chat streaming failed.',
        parsed.status ?? 500,
        parsed.code
      )
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const blocks = buffer.split(/\r?\n\r?\n/)
      buffer = blocks.pop() ?? ''
      for (const block of blocks) {
        if (block.trim()) processEventBlock(block)
      }
    }

    buffer += decoder.decode()
    if (buffer.trim()) {
      processEventBlock(buffer)
    }
  } finally {
    reader.releaseLock()
  }

  if (!finalResult) {
    throw new ApiError('AI stream closed without a final result.')
  }

  const resolved = finalResult as SendChatMessageResultDto
  return mapTurnResult(resolved)
}

export async function clarifyChatMessage(
  messageId: string,
  payload: {
    clarificationText: string
    periodStart?: string | null
    periodEnd?: string | null
    attachments?: ChatAttachmentInput[] | null
  }
): Promise<{ userMessage: ChatMessage; aiMessage: ChatMessage }> {
  const res = await api.post<Envelope<SendChatMessageResultDto>>(
    `${chatBase}/messages/${encodeURIComponent(messageId)}/clarify`,
    {
      clarificationText: payload.clarificationText,
      periodStart: payload.periodStart ?? null,
      periodEnd: payload.periodEnd ?? null,
      attachments:
        payload.attachments && payload.attachments.length > 0
          ? payload.attachments
          : null,
    },
    { timeout: 0 }
  )
  return mapTurnResult(res.data)
}

export async function transferConversationToDraft(
  conversationId: string,
  messageId?: string | null
): Promise<TransferDraftContext> {
  const res = await api.post<Envelope<TransferDraftResponseDto>>(
    `${chatBase}/conversations/${encodeURIComponent(conversationId)}/transfer-draft`,
    { messageId: messageId ?? null }
  )
  return {
    conversationId: res.data.conversationId,
    sourceMessageId: res.data.sourceMessageId,
    suggestedTitle: res.data.suggestedTitle,
    periodStart: res.data.periodStart,
    periodEnd: res.data.periodEnd,
    citations: res.data.citations.map((c, index) =>
      mapCitation(c, index, res.data.sourceMessageId)
    ),
    initialDataJson: res.data.initialDataJson,
  }
}

export async function getTaxProfile(
  signal?: AbortSignal
): Promise<UserTaxProfile> {
  const res = await api.get<Envelope<UserTaxProfile>>(`${chatBase}/profile`, {
    signal,
  })
  return res.data
}

export async function updateTaxProfile(
  payload: UpdateUserTaxProfileInput
): Promise<UserTaxProfile> {
  const res = await api.put<Envelope<UserTaxProfile>>(
    `${chatBase}/profile`,
    payload
  )
  return res.data
}

/** Development-only demo response when VITE_AI_ASSISTANT_DATA_SOURCE=mock. */
export async function sendQuestionDemo(
  question: string
): Promise<AssistantAnswer> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 900)
  })
  return {
    content: `Phản hồi minh họa cho câu hỏi "${question}". Khi kết nối kho tri thức, trợ lý sẽ tổng hợp câu trả lời từ các văn bản Thuế TNDN đã được phê duyệt[1] và đánh số trích dẫn tương ứng với từng ý[2].`,
    citations: [
      {
        id: 'demo-cite-1',
        source: 'Văn bản mẫu A (minh họa)',
        excerpt: 'Trích đoạn văn bản pháp luật sẽ hiển thị tại đây.',
      },
      {
        id: 'demo-cite-2',
        source: 'Văn bản mẫu B (minh họa)',
        excerpt: 'Điều khoản liên quan sẽ hiển thị tại đây.',
      },
    ],
  }
}

type ContextFile = { id: string; fileName: string; expiresAt: string; sizeBytes: number }
const contextPath = (id: string, temporary: boolean) =>
  chatBase + '/context/' + encodeURIComponent(id) + '?temporary=' + temporary

export const startTemporary = async () =>
  (await api.post<Envelope<{ id: string; idleMinutes: number }>>(chatBase + '/temporary', {})).data

export const listContext = async (id: string, temporary: boolean) =>
  (await api.get<Envelope<ContextFile[]>>(contextPath(id, temporary))).data

export const dropContext = (id: string, temporary: boolean, file?: string) =>
  api.del(contextPath(id, temporary) + (file ? '&file=' + encodeURIComponent(file) : ''))

export async function sendContext(
  id: string, temporary: boolean, payload: Parameters<typeof sendChatMessage>[1], fileIds: string[], clarifyTargetId: string | null
) {
  const response = await api.post<Envelope<SendChatMessageResultDto>>(
    contextPath(id, temporary), { ...payload, fileIds, clarifyTargetId }, { timeout: 0 }
  )
  return mapTurnResult(response.data)
}
