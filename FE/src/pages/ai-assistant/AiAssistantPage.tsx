import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { usePageTitle } from '@/hooks/usePageTitle'
import { LogIn, PanelLeftOpen, SquarePen } from 'lucide-react'
import { Drawer } from '@/components/ui/feedback/drawer'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { DemoBanner } from '@/components/ui/feedback/demo-banner'
import { AppHeader } from '@/components/ui/layout/app-header'
import { AppSidebar } from '@/components/ui/layout/app-sidebar'
import { cn } from '@/lib/utils'
import { useUserNavigation } from '@/app/layouts/user/useUserNavigation'
import {
  MotionReveal,
  useDialogMotion,
  useReducedMotion,
} from '@/components/ui/motion'
import { useAuthStore } from '@/features/auth/store/authStore'
import { useAuth } from '@/features/auth/hooks/useAuth'
import { useNotifications } from '@/features/notifications'
import { AssistantWelcome } from '@/features/ai-assistant/components/AssistantWelcome'
import { ChatComposer } from '@/features/ai-assistant/components/ChatComposer'
import { ConversationHistory } from '@/features/ai-assistant/components/ConversationHistory'
import {
  TaxContextBar,
  type TaxContextBarHandle,
} from '@/features/ai-assistant/components/TaxContextBar'
import { Transcript } from '@/features/ai-assistant/components/Transcript'
import {
  ReportAnswerDialog,
  type AnswerReportTarget,
} from '@/features/ai-assistant/components/ReportAnswerDialog'
import { reportAnswer } from '@/features/ai-assistant/api/ai-assistantApi'
import { ApiError } from '@/lib/api-client'
import { isAiAssistantDemo } from '@/features/ai-assistant/api/dataSource'
import { useAiAssistant } from '@/features/ai-assistant/hooks/useAiAssistant'
import type {
  AnswerReportInput,
  SuggestedAction,
  UpdateUserTaxProfileInput,
} from '@/features/ai-assistant/types'

export default function AiAssistantPage() {
  const { t } = useTranslation(['aiAssistant', 'common', 'navigation'])
  const navigate = useNavigate()
  const {
    question,
    setQuestion,
    attachments,
    setAttachments,
    messages,
    conversationTitle,
    handleSend,
    handleNewConversation,
    isSending,
    activeStage,
    isTransferring,
    handleTransferDraft,
    error,
    errorDetail,
    conversations,
    handleSelectConversation,
    handleDeleteConversation,
    handleDeleteAllConversations,
    isDeleting,
    activeConversationId,
    highlightedMessageId,
    taxProfile,
    isLoadingTaxProfile,
    isSavingTaxProfile,
    updateTaxProfile,
    periodOverride,
    setPeriodOverride,
  } = useAiAssistant()

  const user = useAuthStore((state) => state.user)
  // logout gọi API thu hồi refresh cookie rồi mới xoá phiên cục bộ
  const { logout } = useAuth()
  const { notifications, onMarkRead, onMarkAllRead } = useNotifications({
    bankAccountsPath: '/wallet',
  })
  const reducedMotion = useReducedMotion()

  // Trang này có cột lịch sử riêng nên menu chính mặc định thu thành dải icon (kiểu Slack/Linear)
  const [sidebarExpanded, setSidebarExpanded] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  // Desktop (lg+): cột lịch sử cố định, thu gọn được; dưới lg dùng ngăn kéo
  const [historyPanel, setHistoryPanel] = useState(true)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const dismissToast = useCallback(() => setToast(null), [])
  const [reportTarget, setReportTarget] = useState<AnswerReportTarget | null>(
    null
  )
  const [reportBusy, setReportBusy] = useState(false)
  const [reportError, setReportError] = useState<string | null>(null)
  // shortcut: only remembers reports made in this tab; the server's 409 covers the rest
  const [reportedIds, setReportedIds] = useState<ReadonlySet<string>>(new Set())

  const navDrawer = useRef<HTMLDialogElement>(null)
  const navTrigger = useRef<HTMLButtonElement>(null)
  const historyTrigger = useRef<HTMLButtonElement>(null)
  const focusTriggerOnCollapse = useRef(false)
  const composer = useRef<HTMLTextAreaElement>(null)
  const taxContextBarRef = useRef<TaxContextBarHandle>(null)
  const scrollArea = useRef<HTMLDivElement>(null)
  const scrolledTargetRef = useRef<string | null>(null)
  useDialogMotion(navDrawer, 'drawer-left')

  usePageTitle(t('aiAssistant:pageTitle'))

  // Scroll to deep-linked message once per target; otherwise keep latest reply in view
  useEffect(() => {
    const area = scrollArea.current
    if (!area) return
    const targetKey =
      activeConversationId && highlightedMessageId
        ? `${activeConversationId}:${highlightedMessageId}`
        : null
    if (!targetKey) {
      scrolledTargetRef.current = null
    } else if (
      scrolledTargetRef.current !== targetKey &&
      messages.some((message) => message.id === highlightedMessageId)
    ) {
      const target = document.getElementById(`msg-${highlightedMessageId}`)
      if (target) {
        scrolledTargetRef.current = targetKey
        target.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'start',
        })
        return
      }
    }
    if (!targetKey || scrolledTargetRef.current === targetKey || isSending) {
      area.scrollTo({
        top: area.scrollHeight,
        behavior: reducedMotion ? 'auto' : 'smooth',
      })
    }
  }, [
    messages,
    isSending,
    reducedMotion,
    activeConversationId,
    highlightedMessageId,
  ])

  const groups = useUserNavigation('ai-assistant')

  const closeNavDrawer = () => navDrawer.current?.close()

  function focusComposer() {
    requestAnimationFrame(() => composer.current?.focus())
  }

  function selectQuestion(text: string) {
    setQuestion(text)
    focusComposer()
  }

  function startNewQuestion() {
    handleNewConversation()
    setHistoryOpen(false)
    focusComposer()
  }

  function selectConversation(id: string) {
    handleSelectConversation(id)
    setHistoryOpen(false)
  }

  function openReport(target: AnswerReportTarget) {
    setReportError(null)
    setReportTarget(target)
  }

  async function submitReport(input: AnswerReportInput) {
    if (!reportTarget) return
    const messageId = reportTarget.messageId
    setReportBusy(true)
    setReportError(null)
    try {
      await reportAnswer(messageId, input)
      setToast(t('aiAssistant:report.sent'))
    } catch (err) {
      const alreadyReported =
        err instanceof ApiError &&
        err.code === 'WORKFLOW_CHAT_ANSWER_ALREADY_REPORTED'
      if (!alreadyReported) {
        setReportError(t('aiAssistant:report.failed'))
        return
      }
      setToast(t('aiAssistant:report.alreadySent'))
    } finally {
      setReportBusy(false)
    }
    setReportedIds((current) => new Set(current).add(messageId))
    setReportTarget(null)
  }

  async function copyAnswer(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setToast(t('aiAssistant:transcript.copied'))
    } catch {
      setToast(errorToast(t('aiAssistant:transcript.copyFailed')))
    }
  }

  async function onDeleteConversation(id: string) {
    try {
      await handleDeleteConversation(id)
      setToast(t('aiAssistant:history.deleted'))
    } catch {
      setToast(errorToast(t('aiAssistant:errors.deleteFailed')))
    }
  }

  async function onDeleteAllConversations() {
    try {
      await handleDeleteAllConversations()
      setToast(t('aiAssistant:history.deletedAll'))
    } catch {
      setToast(errorToast(t('aiAssistant:errors.deleteAllFailed')))
    }
  }

  async function onTransferDraft(messageId: string) {
    try {
      const transferred = await handleTransferDraft(messageId)
      if (transferred) {
        navigate('/drafts/templates', { state: { chatTransfer: transferred } })
      }
    } catch {
      setToast(errorToast(t('aiAssistant:errors.transferFailed')))
    }
  }

  async function handleSaveTaxProfile(input: UpdateUserTaxProfileInput) {
    try {
      await updateTaxProfile(input)
      setToast(t('aiAssistant:taxProfile.savedToast'))
    } catch (err) {
      setToast(errorToast(t('aiAssistant:errors.profileSaveFailed')))
      throw err
    }
  }

  function handleContactExpert() {
    navigate('/marketplace')
  }

  function handleOpenTaxContext(action: SuggestedAction) {
    if (
      action.type === 'CONFIGURE_TAX_PROFILE' &&
      action.metadata?.field === 'revenue_tier'
    ) {
      taxContextBarRef.current?.focusRevenueTier()
      return
    }
    taxContextBarRef.current?.openPeriodPicker()
  }

  const isEmpty = messages.length === 0 && !isSending
  const composerProps = {
    ref: composer,
    value: question,
    onChange: setQuestion,
    onSend: handleSend,
    isSending,
    attachments,
    onAttachmentsChange: setAttachments,
    error: errorDetail ?? (error ? t(`aiAssistant:${error}`) : null),
    contextBar: (
      <TaxContextBar
        ref={taxContextBarRef}
        taxProfile={taxProfile}
        isLoading={isLoadingTaxProfile}
        isBusy={isSending || isSavingTaxProfile}
        disabled={!isAiAssistantDemo && !user}
        periodOverride={periodOverride}
        onPeriodOverrideChange={setPeriodOverride}
        onSaveProfile={handleSaveTaxProfile}
      />
    ),
  }

  function collapseHistory() {
    setHistoryPanel(false)
    focusTriggerOnCollapse.current = true
  }

  // Cột vừa thu gọn thành inert: sau khi nút mở lại đã render thì chuyển focus sang đó
  useEffect(() => {
    if (historyPanel || !focusTriggerOnCollapse.current) return
    focusTriggerOnCollapse.current = false
    historyTrigger.current?.focus()
  }, [historyPanel])

  function openHistory() {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      setHistoryPanel(true)
      return
    }
    setHistoryOpen(true)
  }

  return (
    <div className="bg-canvas text-text flex h-dvh overflow-hidden">
      <a
        href="#assistant-main"
        className="focus:bg-surface sr-only z-50 focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:p-3"
      >
        {t('aiAssistant:skipToConversation')}
      </a>

      {/* Điều hướng ứng dụng (desktop) */}
      <aside
        className={`sidebar-rail bg-sidebar border-sidebar hidden shrink-0 flex-col border-r py-6 md:flex ${sidebarExpanded ? 'w-60 px-4' : 'w-20 px-3'}`}
      >
        <AppSidebar
          groups={groups}
          navigationLabel={t('aiAssistant:workspaceNavigation')}
          collapsed={!sidebarExpanded}
          onToggleCollapse={() => setSidebarExpanded((value) => !value)}
        />
      </aside>

      {/* Điều hướng ứng dụng (mobile) */}
      <dialog
        ref={navDrawer}
        aria-label={t('aiAssistant:workspaceNavigation')}
        onClose={() => navTrigger.current?.focus()}
        className="bg-sidebar fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-72 max-w-[calc(100vw-32px)] border-0 px-4 py-6 text-white backdrop:bg-black/50 [&[open]]:flex [&[open]]:flex-col"
      >
        <AppSidebar
          groups={groups}
          navigationLabel={t('aiAssistant:workspaceNavigation')}
          onNavigate={closeNavDrawer}
          onClose={closeNavDrawer}
        />
      </dialog>

      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader
          navigationButtonRef={navTrigger}
          notifications={notifications}
          onMarkNotificationsRead={onMarkRead}
          onMarkAllNotificationsRead={onMarkAllRead}
          onOpenNavigation={() => navDrawer.current?.showModal()}
          context={
            <span
              aria-current="page"
              className="text-text-strong block max-w-[50vw] truncate font-semibold md:max-w-md"
            >
              {conversationTitle ?? t('aiAssistant:pageTitle')}
            </span>
          }
          searchLinks={groups.flatMap((group) =>
            group.items.flatMap((item) =>
              item.to ? [{ label: item.label, to: item.to }] : []
            )
          )}
          account={{
            name: user?.name ?? t('common:account.preview'),
            avatarUrl: user?.avatarUrl,
            onSignOut: user ? () => void logout() : undefined,
            links: user
              ? []
              : [
                  {
                    label: t('common:actions.signIn'),
                    to: '/login',
                    icon: <LogIn size={17} />,
                  },
                ],
          }}
        />

        <div className="flex min-h-0 flex-1">
          {/* Cột lịch sử luôn gắn trong DOM để co/giãn chiều rộng mượt; khi thu gọn thì inert */}
          <aside
            id="assistant-history"
            inert={!historyPanel}
            aria-hidden={!historyPanel}
            className={cn(
              'bg-sunken hidden min-w-0 shrink-0 overflow-hidden border-r transition-[width,border-color] duration-300 ease-[var(--motion-ease-enter)] motion-reduce:transition-none lg:flex',
              historyPanel ? 'border-border w-72' : 'w-0 border-r-0'
            )}
          >
            <div
              className={cn(
                'flex w-72 shrink-0 flex-col px-3 pt-3 transition-[opacity,translate] duration-300 ease-[var(--motion-ease-enter)] motion-reduce:transition-none',
                historyPanel
                  ? 'translate-x-0 opacity-100'
                  : '-translate-x-4 opacity-0'
              )}
            >
              <ConversationHistory
                conversations={conversations}
                activeConversationId={activeConversationId}
                disabled={isSending}
                onSelect={selectConversation}
                onNewQuestion={startNewQuestion}
                onDelete={onDeleteConversation}
                onDeleteAll={onDeleteAllConversations}
                deleting={isDeleting}
                onCollapse={collapseHistory}
              />
            </div>
          </aside>
          <main
            id="assistant-main"
            tabIndex={-1}
            className="relative flex min-w-0 flex-1 flex-col focus:outline-none"
          >
            {isAiAssistantDemo && (
              <div className="shrink-0">
                <DemoBanner>
                  <p>{t('aiAssistant:demoNotice')}</p>
                </DemoBanner>
              </div>
            )}
            {/* Keep history controls available on mobile and when the desktop panel is collapsed. */}
            <div
              className={cn(
                'shrink-0 px-4 py-2 md:px-5',
                historyPanel && 'lg:hidden'
              )}
            >
              <MotionReveal
                preset="reveal"
                replayKey={String(historyPanel)}
                className="bg-surface border-border inline-flex items-center gap-1 rounded-lg border p-1"
              >
                <button
                  ref={historyTrigger}
                  type="button"
                  onClick={openHistory}
                  aria-controls="assistant-history"
                  aria-expanded={historyOpen}
                  aria-label={t('aiAssistant:history.open')}
                  title={t('aiAssistant:history.open')}
                  className="group motion-interactive text-text-muted hover:bg-sunken hover:text-text-strong focus-visible:ring-accent flex size-11 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
                >
                  <PanelLeftOpen
                    size={17}
                    aria-hidden="true"
                    className="transition-transform duration-200 group-hover:translate-x-0.5"
                  />
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={startNewQuestion}
                    disabled={isSending}
                    aria-label={t('aiAssistant:history.newQuestion')}
                    title={t('aiAssistant:history.newQuestion')}
                    className="group motion-interactive text-text-muted hover:bg-sunken hover:text-text-strong focus-visible:ring-accent flex size-11 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
                  >
                    <SquarePen
                      size={16}
                      aria-hidden="true"
                      className="transition-transform duration-200 group-hover:-rotate-6"
                    />
                  </button>
                )}
              </MotionReveal>
            </div>

            <div
              ref={scrollArea}
              className={cn(
                'min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 md:px-10',
                isEmpty && 'flex flex-col'
              )}
            >
              {isEmpty ? (
                <AssistantWelcome
                  composer={
                    <ChatComposer
                      {...composerProps}
                      prominent
                      hint={t('aiAssistant:welcome.creditNote')}
                    />
                  }
                  onSelectQuestion={selectQuestion}
                />
              ) : (
                <Transcript
                  messages={messages}
                  isSending={isSending}
                  activeStage={activeStage}
                  isTransferring={isTransferring}
                  highlightedMessageId={highlightedMessageId}
                  onCopy={copyAnswer}
                  onTransferDraft={isAiAssistantDemo ? undefined : onTransferDraft}
                  onContactExpert={handleContactExpert}
                  onOpenTaxContext={handleOpenTaxContext}
                  onReport={isAiAssistantDemo ? undefined : openReport}
                  reportedIds={reportedIds}
                />
              )}
            </div>

            {/* Đã có hội thoại: ô hỏi ghim ở đáy; tôn trọng vùng an toàn trên điện thoại */}
            {!isEmpty && (
              <div className="bg-canvas before:from-canvas relative px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] before:pointer-events-none before:absolute before:inset-x-0 before:-top-8 before:h-8 before:bg-linear-to-t before:to-transparent md:px-10 md:pb-5">
                <ChatComposer {...composerProps} />
              </div>
            )}
          </main>
        </div>
      </div>

      {historyOpen && (
        <Drawer
          title={t('aiAssistant:history.title')}
          onClose={() => {
            setHistoryOpen(false)
            historyTrigger.current?.focus()
          }}
        >
          <ConversationHistory
            conversations={conversations}
            activeConversationId={activeConversationId}
            disabled={isSending}
            onSelect={selectConversation}
            onNewQuestion={startNewQuestion}
            onDelete={onDeleteConversation}
            onDeleteAll={onDeleteAllConversations}
            deleting={isDeleting}
            autoFocusSearch
          />
        </Drawer>
      )}

      {reportTarget && (
        <ReportAnswerDialog
          target={reportTarget}
          busy={reportBusy}
          error={reportError}
          onSubmit={submitReport}
          onClose={() => setReportTarget(null)}
        />
      )}

      {toast && <Toast message={toast} onDone={dismissToast} />}
    </div>
  )
}
