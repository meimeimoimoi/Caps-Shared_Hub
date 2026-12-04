import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'
import { useId, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight,
  FileSpreadsheet,
  FileText,
  History,
  Info,
  MessageSquare,
  Search,
} from 'lucide-react'
import {
  useDraftContext,
  useTemplates,
} from '@/features/drafting/hooks/useDrafting'
import {
  DraftButton,
  DraftHeading,
  DraftLink,
  DraftLoading,
  DraftError,
} from '@/features/drafting/components/DraftUi'
import { isDraftMock } from '@/features/drafting/api/dataSource'
import { MotionReveal, MotionStagger } from '@/components/ui/motion'
import { useFormatters } from '@/hooks/useFormatters'
import { Pagination } from '@/components/ui/navigation/pagination'
import { Modal } from '@/components/ui/feedback/modal'
import { cn } from '@/lib/utils'
import type { TemplateVersion } from '@/features/drafting/types'

/* Phạm vi nghiệp vụ: 2 loại tài liệu. Biểu tượng theo bản chất: công văn (văn bản) / tờ khai (bảng số liệu) */
const KIND_ICON: Record<string, typeof FileText> = {
  Explanation: FileText,
  Finalization: FileSpreadsheet,
}

// Mô tả tiếng Việt theo loại; fixture demo chỉ có mô tả tiếng Anh
const SUMMARY_KEY = {
  Explanation: 'templateSummaryExplanation',
  Finalization: 'templateSummaryFinalization',
} as const satisfies Record<string, string>

interface TemplateGroup {
  templateId: string
  /** Phiên bản dùng để soạn mới; không có thì lấy bản mới nhất để hiển thị */
  current: TemplateVersion
  versions: TemplateVersion[]
}

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const

const isReady = (version: TemplateVersion) =>
  version.status === 'ACTIVE' && version.fields.length > 0

/* Gom các phiên bản theo mẫu gốc, mới nhất trước */
function groupTemplates(list: TemplateVersion[]): TemplateGroup[] {
  const byId = new Map<string, TemplateVersion[]>()
  for (const item of list) {
    byId.set(item.templateId, [...(byId.get(item.templateId) ?? []), item])
  }
  return [...byId.entries()].map(([templateId, items]) => {
    const versions = [...items].sort((a, b) => b.version - a.version)
    return {
      templateId,
      current: versions.find((v) => v.status === 'ACTIVE') ?? versions[0],
      versions,
    }
  })
    // Usable templates first, then the most recently updated
    .sort(
      (a, b) =>
        Number(isReady(b.current)) - Number(isReady(a.current)) ||
        b.current.updatedAt.localeCompare(a.current.updatedAt)
    )
}

/** One template per row: what it is, its state, and the two actions (draft, version history). */
function TemplateRow({ group }: { group: TemplateGroup }) {
  const { t } = useTranslation('drafting')
  const display = useDraftPresentation()
  const format = useFormatters()
  const { current, versions } = group
  const { t: tCommon } = useTranslation('common')
  const [historyOpen, setHistoryOpen] = useState(false)
  const Icon = KIND_ICON[current.category] ?? FileText
  const active = current.status === 'ACTIVE'
  const ready = isReady(current)
  const summaryKey =
    current.category in SUMMARY_KEY
      ? SUMMARY_KEY[current.category as keyof typeof SUMMARY_KEY]
      : undefined
  const summary = summaryKey ? t(summaryKey) : current.description
  // Unknown categories come back as raw codes; they mean nothing to a client, so hide them
  const category = display.category(current.category)
  const knownCategory = category !== current.category

  return (
    <article className="flex flex-col gap-3 px-5 py-4 transition-colors duration-200 hover:bg-sunken/40 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <span className="bg-accent-soft text-accent-text flex size-10 shrink-0 items-center justify-center rounded-xl">
          <Icon size={20} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-text-strong min-w-0 text-base leading-snug font-semibold text-pretty">
              {current.title}
            </h2>
            {!ready && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs font-medium',
                  active
                    ? 'bg-sunken text-fg-muted'
                    : 'bg-danger-soft text-danger'
                )}
              >
                {active ? t('inputFormNotAvailable') : t('noActiveVersion')}
              </span>
            )}
          </div>
          {summary && summary !== current.title && (
            <p className="text-text-muted mt-0.5 line-clamp-1 text-sm">
              {summary}
            </p>
          )}
          <p className="text-text-muted mt-1.5 flex flex-wrap items-center gap-x-2 text-xs">
            {knownCategory && (
              <>
                <span className="text-text font-medium">{category}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="font-num">
              {t('versionNumber', { n: current.version })}
            </span>
            {ready && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {t('fieldsCount', {
                    count: current.fields.length,
                    formattedCount: display.number(current.fields.length),
                  })}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <time dateTime={current.updatedAt} className="font-num">
              {t('updatedOn', {
                date: format.timestamp(current.updatedAt, 'Asia/Bangkok', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                }),
              })}
            </time>
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 pl-[3.375rem] sm:pl-0">
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          aria-label={t('versionHistory', { count: versions.length })}
          title={t('versionHistory', { count: versions.length })}
          className="motion-interactive text-text-muted hover:bg-sunken hover:text-text-strong focus-visible:outline-accent inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium focus-visible:outline-2"
        >
          <History size={16} aria-hidden="true" />
          <span className="font-num">{versions.length}</span>
        </button>
        <DraftLink
          to={`/drafts/templates/${current.id}`}
          primary={ready}
          className={cn(
            'group !min-h-10 gap-1.5 rounded-lg px-4 text-sm',
            !ready &&
              'border-border text-text-strong hover:bg-sunken rounded-lg border px-4 no-underline hover:no-underline'
          )}
        >
          {ready ? t('startDrafting') : t('viewTemplate')}
          <ArrowRight
            size={15}
            aria-hidden="true"
            className="transition-transform duration-200 group-hover:translate-x-0.5"
          />
        </DraftLink>
      </div>

      {historyOpen && (
        <Modal
          size="lg"
          title={t('versionHistoryTitle')}
          onClose={() => setHistoryOpen(false)}
          footer={
            <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <p className="text-text-muted flex items-start gap-2 text-xs leading-relaxed">
                <Info
                  size={14}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                {t('versionHistoryNote')}
              </p>
              <DraftButton
                secondary
                className="shrink-0"
                onClick={() => setHistoryOpen(false)}
              >
                {tCommon('actions.close')}
              </DraftButton>
            </div>
          }
        >
          <div className="border-border-subtle mt-4 mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-1 border-b pb-4">
            <div className="min-w-0">
              <p className="text-text-muted text-xs font-semibold tracking-[0.06em] uppercase">
                {display.category(current.category)}
              </p>
              <p className="text-text-strong mt-1 font-serif text-lg leading-snug text-balance">
                {current.title}
              </p>
            </div>
            <p className="text-text-muted shrink-0 text-sm">
              {t('versionCount', { count: versions.length })}
            </p>
          </div>

          {/* Dòng thời gian: mới nhất ở trên, phiên bản đang dùng có chấm đặc */}
          <ol className="relative">
            {versions.map((version, index) => {
              const inUse = version.status === 'ACTIVE'
              const last = index === versions.length - 1
              return (
                <li
                  key={version.id}
                  className="relative flex gap-4 pb-5 last:pb-0"
                >
                  {!last && (
                    <span
                      aria-hidden="true"
                      className="bg-border absolute top-5 bottom-0 left-[7px] w-px"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={cn(
                      'relative mt-0.5 size-[15px] shrink-0 rounded-full border-2',
                      inUse
                        ? 'border-accent bg-accent ring-accent/15 ring-4'
                        : 'border-border bg-surface'
                    )}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <div className="flex items-center gap-2.5">
                        <h3 className="text-text-strong text-sm font-semibold">
                          {t('versionNumber', { n: version.version })}
                        </h3>
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-xs font-medium',
                            inUse
                              ? 'bg-success-soft text-success'
                              : 'bg-sunken text-fg-muted'
                          )}
                        >
                          {inUse ? t('versionInUse') : t('versionRetired')}
                        </span>
                      </div>
                      <p className="font-num text-text-muted text-xs">
                        {display.timestamp(version.updatedAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-6">
                      {version.changelog?.[0] && (
                        <p className="text-text min-w-0 flex-1 text-sm leading-relaxed text-pretty">
                          {version.changelog[0]}
                        </p>
                      )}
                      <DraftLink
                        to={`/drafts/templates/${version.id}`}
                        className="group -my-2 shrink-0 text-sm font-medium"
                      >
                        {t('viewVersion')}
                        <ArrowRight
                          size={14}
                          aria-hidden="true"
                          className="transition-transform duration-200 group-hover:translate-x-0.5"
                        />
                      </DraftLink>
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
        </Modal>
      )}
    </article>
  )
}

export default function DraftTemplatePage() {
  const { t } = useTranslation(['drafting', 'aiAssistant'])
  const location = useLocation()
  const chatTransfer = (
    location.state as { chatTransfer?: { suggestedTitle?: string } } | null
  )?.chatTransfer
  const query = useTemplates()
  const ctx = useDraftContext()
  const groups = query.data ? groupTemplates(query.data) : []
  const display = useDraftPresentation()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE_OPTIONS[0])
  const searchId = useId()
  const needle = search.trim().toLocaleLowerCase()
  const visible = needle
    ? groups.filter(({ current }) =>
        [current.title, current.description, display.category(current.category)]
          .filter(Boolean)
          .some((text) => text!.toLocaleLowerCase().includes(needle))
      )
    : groups
  // Clamp after the list shrinks (search or deletes) so the pager never points past the end
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const pageItems = visible.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  )

  return (
    <>
      <DraftHeading
        title={t('chooseADocumentTemplate')}
        description={t(
          'startWithAVersionedTemplateYourConfirmedInputWillBeKeptSeparateFromTheAiDraft'
        )}
        step={0}
      />
      {chatTransfer && (
        <div className="border-border bg-surface mb-6 flex items-start gap-3 rounded-2xl border p-5">
          <MessageSquare className="text-accent mt-1 shrink-0" size={20} />
          <div>
            <h2 className="text-h2">{t('aiAssistant:draftSuggestion.title')}</h2>
            <p className="text-fg-muted mt-2">
              {t('aiAssistant:draftSuggestion.detail', {
                title: chatTransfer.suggestedTitle ?? '',
              })}
            </p>
          </div>
        </div>
      )}
      {isDraftMock && ctx.scenario === 'chat-suggestion' && (
        <div className="border-border bg-surface mb-6 flex items-start gap-3 rounded-2xl border p-5">
          <MessageSquare className="text-accent mt-1 shrink-0" size={20} />
          <div>
            <h2 className="text-h2">
              {t('aSuggestionFromYourDemoConversation')}
            </h2>
            <p className="text-fg-muted mt-2">
              {t(
                'theExpenseExplanationTemplateMatchesTheSyntheticConversationChoosingItImportsEditableSuggestionsIntoWorkingInputNothingIsConfirmedAutomatically'
              )}
            </p>
          </div>
        </div>
      )}
      {query.isPending ? (
        <DraftLoading message={t('loadingTemplateVersions')} />
      ) : query.isError ? (
        <DraftError error={query.error} retry={() => void query.refetch()} />
      ) : groups.length ? (
        <div className="flex flex-col gap-4">
          <label
              htmlFor={searchId}
              className="bg-surface border-border focus-within:border-border-control flex h-10 w-full max-w-sm items-center gap-2 rounded-lg border px-3 transition-colors"
            >
              <Search
                size={16}
                aria-hidden="true"
                className="text-text-muted shrink-0"
              />
              <span className="sr-only">{t('searchTemplates')}</span>
              <input
                id={searchId}
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
                placeholder={t('searchTemplatesPlaceholder')}
                className="text-text-strong placeholder:text-text-muted w-full min-w-0 bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:appearance-none"
              />
          </label>
          {visible.length ? (
            <div className="bg-surface border-border rounded-2xl border shadow-xs">
              {/* A new key per page replays the reveal for the new rows.
                  Only the rows clip to the corners: clipping the card would cut off the page-size menu */}
              <MotionStagger
                key={`${currentPage}-${pageSize}`}
                className="divide-border-subtle flex flex-col divide-y overflow-hidden rounded-t-2xl"
              >
                {pageItems.map((group) => (
                  <MotionReveal key={group.templateId} preset="reveal">
                    <TemplateRow group={group} />
                  </MotionReveal>
                ))}
              </MotionStagger>
              <Pagination
                page={currentPage}
                pageSize={pageSize}
                total={visible.length}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                onPageChange={(next) => {
                  setPage(next)
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
                onPageSizeChange={(size) => {
                  setPageSize(size)
                  setPage(1)
                }}
                label={t('templatePagination')}
              />
            </div>
          ) : (
            <p className="text-fg-muted py-8">
              {t('noTemplateMatch', { query: search.trim() })}
            </p>
          )}
        </div>
      ) : (
        <p className="text-fg-muted py-8">{t('noTemplatesInThisCategory')}</p>
      )}
    </>
  )
}
