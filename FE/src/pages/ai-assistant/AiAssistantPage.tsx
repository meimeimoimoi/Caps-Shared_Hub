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
import { useSidebarCollapsed } from '@/components/ui/layout/use-sidebar-collapsed'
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
  const session = useAuthStore((state) => state.sessionScope)
  return <AssistantSession key={session} />
}

function AssistantSession() {
  const { t } = useTranslation(['aiAssistant', 'common', 'navigation'])
  const navigate = useNavigate()
  const {
    question,
    setQuestion,
    attachments,
    setAttachments,
    saved, selected, setSelected, forgetFile, localContext, temporary, openTemporary, opening, deadline,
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
  const bell = useNotifications({ bankAccountsPath: '/wallet' })
  const reducedMotion = useReducedMotion()

  // Trang này có cột lịch sử riêng nên menu chính mặc định thu thành dải icon (kiểu Slack/Linear)
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsed('/')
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
  const historyAside = useRef<HTMLElement>(null)
  const historyTrigger = useRef<HTMLButtonElement>(null)
  const focusTriggerOnCollapse = useRef(false)
  const composer = useRef<HTMLTextAreaElement>(null)
  const taxContextBarRef = useRef<TaxContextBarHandle>(null)
  const scrollArea = useRef<HTMLDivElement>(null)
  useDialogMotion(navDrawer, 'drawer-left')

  usePageTitle(t('aiAssistant:pageTitle'))

  // Giữ câu trả lời mới nhất trong tầm nhìn; không cuộn mượt khi người dùng giảm chuyển động
  useEffect(() => {
    const area = scrollArea.current
    if (!area) return
    area.scrollTo({
      top: area.scrollHeight,
      behavior: reducedMotion ? 'auto' : 'smooth',
    })
  }, [messages, isSending, reducedMotion])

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
      await reportAnswer(messageId, input, temporary?.id)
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
      requestAnimationFrame(() =>
        historyAside.current?.focus({ preventScroll: true })
      )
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

      {/* Desktop navigation */}
      <aside
        className={`sidebar-rail bg-sidebar border-sidebar hidden shrink-0 flex-col border-r py-6 md:flex ${sidebarCollapsed ? 'w-20 px-3' : 'w-60 px-4'}`}
      >
        <AppSidebar
          groups={groups}
          navigationLabel={t('aiAssistant:workspaceNavigation')}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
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
          notifications={bell.notifications}
          onMarkNotificationsRead={bell.onMarkRead}
          onMarkAllNotificationsRead={bell.onMarkAllRead}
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
          {/* Keep the history mounted so its width can animate while it becomes inert. */}
          <aside
            id="assistant-history"
            ref={historyAside}
            tabIndex={-1}
            aria-label={t('aiAssistant:history.title')}
            inert={!historyPanel}
            aria-hidden={!historyPanel}
            className={cn(
              'bg-sunken hidden min-w-0 shrink-0 overflow-hidden border-r transition-[width,border-color] duration-450 ease-in-out focus:outline-none motion-reduce:transition-none lg:flex',
              historyPanel ? 'border-border w-72' : 'w-0 border-r-0'
            )}
          >
            <div
              className={cn(
                'flex w-72 shrink-0 flex-col px-3 pt-3 transition-[opacity,translate] duration-450 ease-in-out motion-reduce:transition-none',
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
                className="inline-flex items-center gap-2"
              >
                <button
                  ref={historyTrigger}
                  type="button"
                  onClick={openHistory}
                  aria-controls="assistant-history"
                  aria-expanded={historyOpen}
                  className="motion-interactive bg-surface border-border text-text-strong hover:border-accent action-hover focus-visible:outline-accent inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <PanelLeftOpen
                    size={17}
                    aria-hidden="true"
                    className="text-accent-text shrink-0"
                  />
                  {t('aiAssistant:history.open')}
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={startNewQuestion}
                    disabled={isSending}
                    aria-label={t('aiAssistant:history.newQuestion')}
                    title={t('aiAssistant:history.newQuestion')}
                    className="group motion-interactive bg-surface border-border text-text-muted hover:bg-sunken hover:text-text-strong focus-visible:outline-accent flex size-11 items-center justify-center rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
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

            {localContext && (
              <div className="flex flex-wrap items-center gap-3 px-5 py-2 text-sm md:px-10">
                {temporary ? <>
                  <span role="status">Chat tạm · Kết thúc khi rời cuộc trò chuyện hoặc sau {temporary.idleMinutes} phút không hoạt động. Chỉ lưu thông tin tính phí.</span>
                  <button type="button" disabled={isSending} onClick={handleNewConversation} className="underline">Kết thúc</button>
                </> : <>
                  <button type="button" disabled={isSending || opening} onClick={openTemporary} className="rounded-lg border px-3 py-2 font-medium">Mở chat tạm</button>
                  {deadline && <span role="status">Lịch sử sẽ bị xóa vào {new Date(deadline).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })} nếu bạn không nhắn tiếp.</span>}
                </>}
              </div>
            )}
            <div
              ref={scrollArea}
              data-assistant-scroll
              className={cn(
                'min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 [overflow-anchor:none] md:px-10 motion-safe:scroll-smooth',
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
                  onCopy={copyAnswer}
                  onTransferDraft={temporary || isAiAssistantDemo ? undefined : onTransferDraft}
                  onContactExpert={handleContactExpert}
                  onOpenTaxContext={handleOpenTaxContext}
                  onReport={isAiAssistantDemo ? undefined : openReport}
                  reportedIds={reportedIds}
                />
              )}
            </div>

            {/* Keep the composer within the mobile safe area. */}
            {!isEmpty && (
              <div className="bg-canvas before:from-canvas relative px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] before:pointer-events-none before:absolute before:inset-x-0 before:-top-8 before:h-8 before:bg-linear-to-t before:to-transparent md:px-10 md:pb-5">
                {saved.length > 0 && (
                  <fieldset disabled={isSending} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                    <legend className="mb-1">Dùng lại tệp trong phiên này</legend>
                    {saved.map(file => <div key={file.id} className="flex max-w-full items-center gap-2 rounded-lg border px-2 py-1">
                      <label className="flex min-w-0 items-center gap-2">
                        <input type="checkbox" checked={selected.includes(file.id)}
                          onChange={() => setSelected(ids => ids.includes(file.id)
                            ? ids.filter(id => id !== file.id) : [...ids, file.id])} />
                        <span className="truncate">{file.fileName}</span>
                        {saved.some(other => other.id !== file.id && other.fileName === file.fileName) &&
                          <span className="font-mono">#{file.id.slice(0, 6)}</span>}
                        {file.expiresAt && <time dateTime={file.expiresAt} className="whitespace-nowrap">
                          Hết hạn {new Date(file.expiresAt).toLocaleTimeString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'})}
                        </time>}
                      </label>
                      <button type="button" className="underline" onClick={() => forgetFile(file.id)}>Gỡ</button>
                    </div>)}
                  </fieldset>
                )}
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
