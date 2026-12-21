import { useEffect, useRef, useState } from 'react'
import { readNotices } from '@/features/privacy/api/policy'
import { TemporaryFiles } from './temporaryFiles'
import { useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api-client'
import { useAuthStore } from '@/features/auth/store/authStore'
import {
  clarifyChatMessage, startTemporary, listContext, dropContext, sendContext,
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

const localContext = import.meta.env.DEV && import.meta.env.VITE_D03_ERASURE === 'true' && !isAiAssistantDemo

export function useAiAssistant() {
  const location = useLocation()
  const qc = useQueryClient()
  const session = useAuthStore((s) => s.sessionScope)
  const userId = useAuthStore((s) => s.user?.id)
  const scope = `${userId ?? 'anon'}:${session}`

  const initialQuestion: unknown = location.state?.homepageQuestion
  const [question, setQuestion] = useState(
    typeof initialQuestion === 'string' ? initialQuestion.slice(0, 2000) : ''
  )
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    null
  )
  const [error, setError] = useState<AssistantError | null>(null)
  const [errorDetail, setErrorDetail] = useState<string | null>(null)
  const [attachments, setAttachments] = useState<PendingChatAttachment[]>([])

  const [temporary, setTemporary] = useState<{ id: string; idleMinutes: number } | null>(null)
  const [volatileMessages, setVolatileMessages] = useState<ChatMessage[]>([])
  const [opening, setOpening] = useState(false)
  const [revision, refreshFiles] = useState(0)
  const notices = useQuery({
    queryKey: ['retention-notices', scope],
    queryFn: ({signal}) => readNotices(signal),
    enabled: localContext && Boolean(userId),
    gcTime: 0,
    retry: false,
  })
  const deadline = notices.data?.find(n => n.kind === 'chat-warning' && n.id === activeConversationId)?.deadline
  const [files] = useState(() => new TemporaryFiles())
  const [saved, setSaved] = useState<(Omit<PendingChatAttachment, 'contentBase64'> & {expiresAt?:string})[]>([])
  const [selected, setSelected] = useState<string[]>([])
  useEffect(() => {
    setAttachments([])
    setSelected([])
    setSaved([])
    setActiveConversationId(null)
    setTemporary(null)
    setVolatileMessages([])
    setOptimisticUserMsg(null)
    unsentConversationId.current = null
    return () => files.clear()
  }, [files, scope])

  useEffect(() => {
    setSelected([])
    if (localContext) {
      setSaved([])
      if (!activeConversationId) return
      let live = true
      const sync = async () => {
        try {
          const refs = await listContext(activeConversationId, Boolean(temporary))
          if (!live) return
          setSaved(refs.filter(f => Date.parse(f.expiresAt) > Date.now()).map(f => ({
            ...f, contentType: null,
          })))
        } catch (error) {
          if (!live) return
          setSaved([])
          if (temporary && error instanceof ApiError && error.status === 404) {
            // Only the session listing confirms expiry. A missing file alone does not.
            setTemporary(null)
            setVolatileMessages([])
            setSelected([])
            setActiveConversationId(null)
            setOptimisticUserMsg(null)
            setQuestion('')
            setAttachments([])
            setPeriodOverride(null)
            setError(null)
            setErrorDetail('Phiên chat tạm đã hết hạn. Hãy mở phiên mới để tiếp tục.')
          }
        }
      }
      void sync()
      const timer = window.setInterval(sync, 30_000)
      return () => { live = false; window.clearInterval(timer) }
    }
    const refresh = () => {
      const list = files.list(scope, activeConversationId ?? '', Date.now())
      setSaved(list)
    }
    refresh()
    const timer = window.setInterval(refresh, 60_000)
    return () => window.clearInterval(timer)
  }, [files, scope, activeConversationId, temporary, revision])

  useEffect(() => {
    if (!temporary) return
    return () => { void dropContext(temporary.id, true).catch(() => undefined) }
  }, [temporary])

  async function openTemporary() {
    if (opening || isSending || temporary) return
    setOpening(true)
    try {
      const chat = await startTemporary()
      if (session !== useAuthStore.getState().sessionScope) return
      handleNewConversation()
      setTemporary(chat)
      setActiveConversationId(chat.id)
    } catch {
      setErrorDetail('Không thể mở chat tạm. Vui lòng thử lại.')
    } finally {
      setOpening(false)
    }
  }

  function forgetFile(id: string) {
    if (localContext && activeConversationId) {
      void dropContext(activeConversationId, Boolean(temporary), id).then(
        () => refreshFiles(n => n + 1),
        () => { setErrorDetail('Chưa thể xóa tệp. Hãy thử lại.'); refreshFiles(n => n + 1) }
      )
    }
    files.remove(id)
    setSelected(ids => ids.filter(item => item !== id))
    setSaved(items => items.filter(item => item.id !== id))
  }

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
    enabled: !temporary && !isAiAssistantDemo && Boolean(activeConversationId),
  })

  const sendMutation = useMutation({
    gcTime: 0,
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

      if (useAuthStore.getState().sessionScope !== session) {
        throw new DOMException('Session changed', 'AbortError')
      }

      const result = localContext && (temporary || selected.length || input.attachments?.length)
        ? await sendContext(targetConversationId, Boolean(temporary), {
            content: input.content, attachments: input.attachments,
            periodStart: input.periodStart, periodEnd: input.periodEnd,
          }, selected, input.clarifyTargetId)
        : input.clarifyTargetId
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
      if (useAuthStore.getState().sessionScope !== session) return
      unsentConversationId.current = null
      if (temporary) {
        setVolatileMessages(prev => [...prev, data.userMessage, data.aiMessage])
        if (data.aiMessage.answerStatus !== 'NEED_CLARIFICATION') setPeriodOverride(null)
        return
      }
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

  const serverMessages = temporary ? volatileMessages : activeConversationId
    ? isAiAssistantDemo
      ? (demoLocalMessages[activeConversationId] ?? [])
      : (messagesQuery.data ?? [])
    : []

  const messages = optimisticUserMsg
    ? [...serverMessages, optimisticUserMsg]
    : serverMessages

  const isSending = isAiAssistantDemo ? demoSending : sendMutation.isPending
  useEffect(() => {
    if (!temporary || isSending) return
    const timer = window.setTimeout(() => {
      setTemporary(null)
      setActiveConversationId(null)
      setVolatileMessages([])
      setAttachments([])
      setQuestion('')
      setErrorDetail('Phiên chat tạm đã hết hạn. Hãy chọn lại chế độ chat trước khi gửi.')
    }, temporary.idleMinutes * 60_000)
    return () => window.clearTimeout(timer)
  }, [temporary, isSending])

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

  function handleAttachmentsChange(next: PendingChatAttachment[]) {
    setAttachments(next)
    setErrorDetail(null)
  }

  function handleSelectConversation(id: string) {
    if (isSending) return
    setTemporary(null)
    setVolatileMessages([])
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
    const reusable = selected.filter(id => saved.some(item => item.id === id &&
      (!item.expiresAt || Date.parse(item.expiresAt)>Date.now())))
    if (reusable.length !== selected.length) {
      setSelected([])
      setErrorDetail('Tệp đã hết hạn. Hãy tải lại nếu câu hỏi cần tệp này.')
      return
    }
    if (pendingAttachments.length + reusable.length > 3 ||
      [...pendingAttachments, ...saved.filter(item => reusable.includes(item.id))]
        .reduce((sum, item) => sum + item.sizeBytes, 0) > 10 * 1024 * 1024) {
      setErrorDetail('Mỗi lượt tối đa 3 tệp và 10 MB.')
      return
    }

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
      const now = Date.now()
      const reused = localContext ? [] : await Promise.all(reusable.map(id => files.read(scope, activeConversationId ?? '', id, now)))
      const toSend = [...pendingAttachments, ...reused.filter((item): item is PendingChatAttachment => !!item)]
      if (!localContext && toSend.length !== pendingAttachments.length + selected.length) {
        setErrorDetail('Tệp không còn khả dụng. Hãy tải lại nếu cần.')
        setSelected([])
        setOptimisticUserMsg(null)
        setQuestion(content)
        setAttachments(pendingAttachments)
        return
      }
      const attachmentPayload: ChatAttachmentInput[] = toSend.map(
        (item) => ({
          fileName: item.fileName,
          contentType: item.contentType,
          contentBase64: item.contentBase64,
        })
      )
      const result = await sendMutation.mutateAsync({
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
      if (
        result.aiMessage.answerStatus === 'NEED_CLARIFICATION' &&
        useAuthStore.getState().sessionScope === session
      ) {
        setAttachments(pendingAttachments)
        setSelected(reusable)
      } else if (useAuthStore.getState().sessionScope === session) {
        setSelected([])
        if (localContext) {
          refreshFiles(n => n + 1)
        } else if (result.aiMessage.answerStatus === 'ANSWERED') {
          for (const file of toSend) {
            if (useAuthStore.getState().sessionScope !== session) return
            if (reusable.includes(file.id) && !files.list(scope, result.conversationId, Date.now()).some(item => item.id === file.id))
              continue
            await files.remember(scope, result.conversationId, file, Date.now()).catch(() => undefined)
          }
          setSaved(files.list(scope, result.conversationId, Date.now()))
        }
      }
      setOptimisticUserMsg(null)
      setActiveStage(null)
    } catch (e: unknown) {
      if (useAuthStore.getState().sessionScope !== session) return
      setOptimisticUserMsg(null)
      setActiveStage(null)
      setQuestion(content)
      for (const id of reusable) forgetFile(id)
      if (localContext && (reusable.length || temporary) && e instanceof ApiError && e.status === 404) {
        if (temporary) refreshFiles(n => n + 1)
        setErrorDetail('Phiên hoặc tệp đã hết hạn. Hãy mở phiên mới hoặc tải lại tệp.')
        return
      }
      setAttachments([])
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
    } finally {
      sendMutation.reset()
    }
  }

  function handleNewConversation() {
    if (isSending) return
    setTemporary(null)
    setVolatileMessages([])
    unsentConversationId.current = null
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
    files.clear(id)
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
      files.clear()
    }
    handleNewConversation()
  }

  async function handleTransferDraft(
    messageId: string
  ): Promise<TransferDraftContext | null> {
    if (temporary || isAiAssistantDemo || !activeConversationId) return null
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
    saved, selected, setSelected, forgetFile, localContext, temporary, openTemporary, opening, deadline,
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
    taxProfile,
    isLoadingTaxProfile,
    isSavingTaxProfile,
    updateTaxProfile,
    periodOverride,
    setPeriodOverride,
  }
}
