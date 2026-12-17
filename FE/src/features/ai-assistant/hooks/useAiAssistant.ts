import { useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api-client'
import { useAuthStore } from '@/features/auth/store/authStore'
import {
  clarifyChatMessage,
  createConversation,
  deleteAllConversations,
  deleteConversation,
  getConversationMessages,
  getTaxProfile,
  listConversations,
  sendChatMessageStream,
  sendQuestionDemo,
  transferConversationToDraft,
  updateTaxProfile as saveTaxProfile,
  type ChatStreamStage,
} from '../api/ai-assistantApi'
import { isAiAssistantDemo } from '../api/dataSource'
import { aiAssistantKeys } from '../api/queryKeys'
import type {
  ChatAttachmentInput,
  ChatMessage,
  Conversation,
  PendingChatAttachment,
  PeriodOverride,
  TransferDraftContext,
  UpdateUserTaxProfileInput,
  UserTaxProfile,
} from '../types'

const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()

const demoConversations: Conversation[] = [
  { id: '1', title: 'Khấu hao ô tô 4 chỗ', updatedAt: hoursAgo(1) },
  { id: '2', title: 'Chi phí lãi vay', updatedAt: hoursAgo(30) },
  { id: '3', title: 'Chi phí phúc lợi cho nhân viên', updatedAt: hoursAgo(24 * 12) },
]

const demoMessages: Record<string, ChatMessage[]> = {
  '1': [
    {
      id: 'demo-1',
      role: 'user',
      content: 'Khấu hao ô tô 4 chỗ',
    },
    {
      id: 'demo-2',
      role: 'assistant',
      content: 'Đây là nội dung minh họa của cuộc tra cứu về khấu hao ô tô[1].',
      answerStatus: 'ANSWERED',
      citations: [
        {
          id: 'demo-2-cite-1',
          source: 'Văn bản mẫu A (minh họa)',
          excerpt: 'Trích đoạn văn bản pháp luật sẽ hiển thị tại đây.',
        },
      ],
    },
  ],
  '2': [
    {
      id: 'demo-3',
      role: 'user',
      content: 'Chi phí lãi vay',
    },
  ],
  '3': [
    {
      id: 'demo-4',
      role: 'user',
      content: 'Chi phí phúc lợi cho nhân viên',
    },
  ],
}

const emptyTaxProfile: UserTaxProfile = {
  defaultPeriodStart: null,
  defaultPeriodEnd: null,
  revenueTier: null,
  businessSector: null,
  updatedAt: null,
}

/** i18n keys inside the aiAssistant namespace. */
export type AssistantError =
  | 'errors.sendFailed'
  | 'errors.insufficientCredits'
  | 'errors.transferFailed'
  | 'errors.deleteFailed'
  | 'errors.profileSaveFailed'

export function useAiAssistant() {
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const conversationIdParam = searchParams.get('conversationId')?.trim() || null
  const messageIdParam = searchParams.get('messageId')?.trim() || null
  const qc = useQueryClient()
  const session = useAuthStore((s) => s.sessionScope)
  const userId = useAuthStore((s) => s.user?.id)
  const scope = `${userId ?? 'anon'}:${session}`

  const initialQuestion: unknown = location.state?.homepageQuestion
  const [question, setQuestion] = useState(
    typeof initialQuestion === 'string' ? initialQuestion.slice(0, 2000) : ''
  )
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    () => conversationIdParam
  )
  const lastConversationIdParam = useRef<string | null>(conversationIdParam)
  const [error, setError] = useState<AssistantError | null>(null)
  const [errorDetail, setErrorDetail] = useState<string | null>(null)
  const [attachments, setAttachments] = useState<PendingChatAttachment[]>([])

  // Demo-only local state when VITE_AI_ASSISTANT_DATA_SOURCE=mock in development.
  const [demoLocalMessages, setDemoLocalMessages] =
    useState<Record<string, ChatMessage[]>>(demoMessages)
  const [demoConversationList, setDemoConversationList] =
    useState<Conversation[]>(demoConversations)
  const [demoTaxProfile, setDemoTaxProfile] =
    useState<UserTaxProfile>(emptyTaxProfile)
  const [demoSending, setDemoSending] = useState(false)
  const [periodOverride, setPeriodOverride] = useState<PeriodOverride>(null)
  const [optimisticUserMsg, setOptimisticUserMsg] = useState<ChatMessage | null>(
    null
  )
  const [activeStage, setActiveStage] = useState<ChatStreamStage | null>(null)
  // A chat created for a first question whose send failed; reused on retry so
  // failed sends do not leave one empty chat each in the history.
  const unsentConversationId = useRef<string | null>(null)

  const taxProfileQuery = useQuery({
    queryKey: aiAssistantKeys.profile(scope),
    queryFn: ({ signal }) => getTaxProfile(signal),
    enabled: !isAiAssistantDemo && Boolean(userId),
  })

  const updateProfileMutation = useMutation({
    mutationFn: async (input: UpdateUserTaxProfileInput) => {
      if (isAiAssistantDemo) {
        const next: UserTaxProfile = {
          ...input,
          updatedAt: new Date().toISOString(),
        }
        setDemoTaxProfile(next)
        return next
      }
      return saveTaxProfile(input)
    },
    onSuccess: (data) => {
      if (!isAiAssistantDemo) {
        qc.setQueryData(aiAssistantKeys.profile(scope), data)
      }
    },
  })

  const conversationsQuery = useQuery({
    queryKey: aiAssistantKeys.conversations(scope),
    queryFn: ({ signal }) => listConversations(signal),
    enabled: !isAiAssistantDemo && Boolean(userId),
  })

  const messagesQuery = useQuery({
    queryKey: aiAssistantKeys.messages(scope, activeConversationId ?? ''),
    queryFn: ({ signal }) => getConversationMessages(activeConversationId!, signal),
    enabled: !isAiAssistantDemo && Boolean(activeConversationId),
  })

  const sendMutation = useMutation({
    mutationFn: async (input: {
      content: string
      conversationId: string | null
      clarifyTargetId: string | null
      periodStart: string | null
      periodEnd: string | null
      attachments?: ChatAttachmentInput[] | null
    }) => {
      let targetConversationId =
        input.conversationId ?? unsentConversationId.current
      if (!targetConversationId) {
        const created = await createConversation(null)
        targetConversationId = created.id
        unsentConversationId.current = created.id
      }

      const result = input.clarifyTargetId
        ? await clarifyChatMessage(input.clarifyTargetId, {
            clarificationText: input.content,
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
            attachments: input.attachments,
          })
        : await sendChatMessageStream(
            targetConversationId,
            {
              content: input.content,
              periodStart: input.periodStart,
              periodEnd: input.periodEnd,
              attachments: input.attachments,
            },
            (stage) => setActiveStage(stage)
          )

      return { conversationId: targetConversationId, ...result }
    },
    onSuccess: async (data) => {
      unsentConversationId.current = null
      setActiveConversationId(data.conversationId)
      qc.setQueryData<ChatMessage[]>(
        aiAssistantKeys.messages(scope, data.conversationId),
        (prev = []) => [...prev, data.userMessage, data.aiMessage]
      )
      if (data.aiMessage.answerStatus !== 'NEED_CLARIFICATION') {
        setPeriodOverride(null)
      }
      await qc.invalidateQueries({
        queryKey: aiAssistantKeys.conversations(scope),
      })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (conversationId: string) => deleteConversation(conversationId),
    onSuccess: async (_, conversationId) => {
      if (unsentConversationId.current === conversationId) {
        unsentConversationId.current = null
      }
      qc.removeQueries({
        queryKey: aiAssistantKeys.messages(scope, conversationId),
      })
      await qc.invalidateQueries({
        queryKey: aiAssistantKeys.conversations(scope),
      })
    },
  })

  const deleteAllMutation = useMutation({
    mutationFn: deleteAllConversations,
    onSuccess: async () => {
      unsentConversationId.current = null
      qc.removeQueries({
        queryKey: [...aiAssistantKeys.all(scope), 'messages'],
      })
      await qc.invalidateQueries({
        queryKey: aiAssistantKeys.conversations(scope),
      })
    },
  })

  const transferMutation = useMutation({
    mutationFn: (input: { conversationId: string; messageId: string }) =>
      transferConversationToDraft(input.conversationId, input.messageId),
  })

  const conversations = isAiAssistantDemo
    ? demoConversationList
    : (conversationsQuery.data ?? [])

  const serverMessages = activeConversationId
    ? isAiAssistantDemo
      ? (demoLocalMessages[activeConversationId] ?? [])
      : (messagesQuery.data ?? [])
    : []

  const messages = optimisticUserMsg
    ? [...serverMessages, optimisticUserMsg]
    : serverMessages

  const isSending = isAiAssistantDemo ? demoSending : sendMutation.isPending
  const taxProfile: UserTaxProfile | null = isAiAssistantDemo
    ? demoTaxProfile
    : (taxProfileQuery.data ?? null)
  const isLoadingTaxProfile = isAiAssistantDemo
    ? false
    : taxProfileQuery.isLoading
  const isSavingTaxProfile = updateProfileMutation.isPending

  // Empty titles (not yet named by the server) fall through to the first question.
  const conversationTitle =
    conversations.find((c) => c.id === activeConversationId)?.title ||
    messages.find((message) => message.role === 'user')?.content ||
    null

  // Sync deep-linked conversation when URL query params change (e.g. clicking a notification)
  useEffect(() => {
    if (
      conversationIdParam &&
      conversationIdParam !== lastConversationIdParam.current
    ) {
      setActiveConversationId(conversationIdParam)
      setQuestion('')
      setAttachments([])
      setError(null)
      setErrorDetail(null)
      setPeriodOverride(null)
    }
    lastConversationIdParam.current = conversationIdParam
  }, [conversationIdParam])

  function clearDeepLinkParams() {
    if (!searchParams.has('conversationId') && !searchParams.has('messageId')) {
      return
    }
    const next = new URLSearchParams(searchParams)
    next.delete('conversationId')
    next.delete('messageId')
    setSearchParams(next, { replace: true })
  }

  function handleAttachmentsChange(next: PendingChatAttachment[]) {
    setAttachments(next)
    setErrorDetail(null)
  }

  function handleSelectConversation(id: string) {
    if (isSending) return
    clearDeepLinkParams()
    setActiveConversationId(id)
    setQuestion('')
    setAttachments([])
    setError(null)
    setErrorDetail(null)
    setPeriodOverride(null)
  }

  function appendDemoMessage(message: ChatMessage, conversationId: string) {
    setDemoLocalMessages((current) => ({
      ...current,
      [conversationId]: [...(current[conversationId] ?? []), message],
    }))
  }

  async function handleSend() {
    const content = question.trim()
    if (!content || isSending || isSavingTaxProfile) return
    const pendingAttachments = attachments

    if (isAiAssistantDemo) {
      const conversationId = activeConversationId ?? crypto.randomUUID()
      if (!activeConversationId) {
        setDemoConversationList((current) => [
          { id: conversationId, title: content, updatedAt: new Date().toISOString() },
          ...current,
        ])
        setActiveConversationId(conversationId)
      }

      setError(null)
      setErrorDetail(null)
      setDemoSending(true)
      const userMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content,
      }
      appendDemoMessage(userMessage, conversationId)
      setQuestion('')
      setAttachments([])

      try {
        const answer = await sendQuestionDemo(content)
        appendDemoMessage(
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: answer.content,
            answerStatus: 'ANSWERED',
            citations: answer.citations,
          },
          conversationId
        )
        setPeriodOverride(null)
      } catch {
        setDemoLocalMessages((current) => ({
          ...current,
          [conversationId]: (current[conversationId] ?? []).filter(
            (m) => m.id !== userMessage.id
          ),
        }))
        setQuestion(content)
        setAttachments(pendingAttachments)
        setError('errors.sendFailed')
      } finally {
        setDemoSending(false)
      }
      return
    }

    const lastMessage = serverMessages[serverMessages.length - 1]
    const clarifyTarget =
      lastMessage?.role === 'assistant' &&
      lastMessage.answerStatus === 'NEED_CLARIFICATION'
        ? lastMessage
        : null

    const pendingMsg: ChatMessage = {
      id: `pending-${crypto.randomUUID()}`,
      role: 'user',
      content,
    }
    setError(null)
    setErrorDetail(null)
    setQuestion('')
    setAttachments([])
    setActiveStage(null)
    setOptimisticUserMsg(pendingMsg)

    try {
      const attachmentPayload: ChatAttachmentInput[] = pendingAttachments.map(
        (item) => ({
          fileName: item.fileName,
          contentType: item.contentType,
          contentBase64: item.contentBase64,
        })
      )
      await sendMutation.mutateAsync({
        content,
        conversationId: activeConversationId,
        clarifyTargetId: clarifyTarget?.id ?? null,
        periodStart: clarifyTarget
          ? (periodOverride?.periodStart ?? clarifyTarget.periodStart ?? null)
          : (periodOverride?.periodStart ?? null),
        periodEnd: clarifyTarget
          ? (periodOverride?.periodEnd ?? clarifyTarget.periodEnd ?? null)
          : (periodOverride?.periodEnd ?? null),
        attachments:
          attachmentPayload.length > 0 ? attachmentPayload : undefined,
      })
      setOptimisticUserMsg(null)
      setActiveStage(null)
    } catch (e: unknown) {
      setOptimisticUserMsg(null)
      setActiveStage(null)
      setQuestion(content)
      setAttachments(pendingAttachments)
      if (e instanceof ApiError && e.code === 'INSUFFICIENT_CREDITS') {
        setError('errors.insufficientCredits')
      } else if (
        e instanceof ApiError &&
        (e.code === 'WORKFLOW_INVALID_CHAT_ATTACHMENT' ||
          e.status === 400 ||
          e.status === 413 ||
          e.status === 422) &&
        e.message.trim().length > 0
      ) {
        setErrorDetail(e.message)
      } else {
        setError('errors.sendFailed')
      }
    }
  }

  function handleNewConversation() {
    if (isSending) return
    clearDeepLinkParams()
    setActiveConversationId(null)
    setOptimisticUserMsg(null)
    setQuestion('')
    setAttachments([])
    setError(null)
    setErrorDetail(null)
    setPeriodOverride(null)
  }

  async function updateTaxProfile(
    input: UpdateUserTaxProfileInput
  ): Promise<UserTaxProfile> {
    return updateProfileMutation.mutateAsync(input)
  }

  /** Throws when the server refuses, so the caller can report it. */
  async function handleDeleteConversation(id: string) {
    if (isSending) return
    if (isAiAssistantDemo) {
      setDemoConversationList((current) => current.filter((c) => c.id !== id))
    } else {
      await deleteMutation.mutateAsync(id)
    }
    // Deleting the open chat returns to the empty new-question screen.
    if (id === activeConversationId) handleNewConversation()
  }

  /** Throws when the server refuses, so the caller can report it. */
  async function handleDeleteAllConversations() {
    if (isSending) return
    if (isAiAssistantDemo) {
      setDemoConversationList([])
    } else {
      await deleteAllMutation.mutateAsync()
    }
    handleNewConversation()
  }

  async function handleTransferDraft(
    messageId: string
  ): Promise<TransferDraftContext | null> {
    if (isAiAssistantDemo || !activeConversationId) return null
    return transferMutation.mutateAsync({
      conversationId: activeConversationId,
      messageId,
    })
  }

  return {
    question,
    setQuestion,
    attachments,
    setAttachments: handleAttachmentsChange,
    messages,
    conversationTitle,
    handleSend,
    handleNewConversation,
    isSending,
    activeStage,
    isTransferring: transferMutation.isPending,
    handleTransferDraft,
    error,
    errorDetail,
    conversations,
    handleSelectConversation,
    handleDeleteConversation,
    handleDeleteAllConversations,
    isDeleting: deleteMutation.isPending || deleteAllMutation.isPending,
    activeConversationId,
    highlightedMessageId: messageIdParam,
    taxProfile,
    isLoadingTaxProfile,
    isSavingTaxProfile,
    updateTaxProfile,
    periodOverride,
    setPeriodOverride,
  }
}
