import { ListSearchInput, ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/pagination'
import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'
import { useId, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight,
  FileText,
  History,
  Info,
  MessageSquare,
  FilterX,
} from 'lucide-react'
import {
  useDraftContext,
  useTemplates,
  useDraftHref,
} from '@/features/drafting/hooks/useDrafting'
import {
  DraftButton,
  DraftLink,
  DraftLoading,
  DraftError,
} from '@/features/drafting/components/DraftUi'
import { isDraftMock } from '@/features/drafting/api/dataSource'
import { PageHeader } from '@/components/ui/layout/page-header'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { usePageTitle } from '@/hooks/usePageTitle'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useFormatters } from '@/hooks/useFormatters'
import { Pagination } from '@/components/ui/navigation/pagination'
import { Modal } from '@/components/ui/feedback/modal'
import { cn, foldVietnamese } from '@/lib/utils'
import type { TemplateVersion } from '@/features/drafting/types'

// Translate summaries for the known demo template categories.
const SUMMARY_KEY = {
  Explanation: 'templateSummaryExplanation',
  Finalization: 'templateSummaryFinalization',
} as const satisfies Record<string, string>

interface TemplateGroup {
  templateId: string
  /** Prefer the active version; otherwise display the latest version. */
  current: TemplateVersion
  versions: TemplateVersion[]
}


const isReady = (version: TemplateVersion) =>
  version.status === 'ACTIVE' && version.fields.length > 0

/** Group versions by template, newest first. */
function groupTemplates(list: TemplateVersion[]): TemplateGroup[] {
  const byId = new Map<string, TemplateVersion[]>()
  for (const item of list) {
    byId.set(item.templateId, [...(byId.get(item.templateId) ?? []), item])
  }
  return (
    [...byId.entries()]
      .map(([templateId, items]) => {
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
  )
}

/** The title and main action open the template; history remains an independent action. */
function TemplateRow({
  group,
  onHistory,
}: {
  group: TemplateGroup
  onHistory: () => void
}) {
  const { t } = useTranslation('drafting')
  const { current, versions } = group
  const navigate = useNavigate()
  const href = useDraftHref()
  const format = useFormatters()
  const ready = isReady(current)
  const summaryKey =
    current.category in SUMMARY_KEY
      ? SUMMARY_KEY[current.category as keyof typeof SUMMARY_KEY]
      : undefined
  const summary = summaryKey ? t(summaryKey) : current.description
  return (
    <tr
      onClick={(event) =>
        activateTableRow(event, () =>
          navigate(href(`/drafts/templates/${current.id}`))
        )
      }
      className="border-border-subtle hover:bg-sunken/40 cursor-pointer border-t transition-colors max-xl:grid max-xl:grid-cols-2 max-xl:gap-x-4 max-xl:p-4 [&>td]:px-3 [&>td]:py-[18px] max-xl:[&>td]:px-0 max-xl:[&>td]:py-2"
    >
      <td className="max-xl:col-span-2">
        <div className="flex items-center gap-2">
          <DraftLink
            to={`/drafts/templates/${current.id}`}
            className="!text-fg-strong hover:!text-accent-text !min-h-0 !font-semibold"
          >
            <span className="line-clamp-2" title={current.title}>
              {current.title}
            </span>
          </DraftLink>
          {summary && summary !== current.title && (
            <HelpTip label={current.title}>{summary}</HelpTip>
          )}
        </div>
      </td>
      <td>
        <span
          className={cn(
            'inline-flex rounded px-2.5 py-1.5 text-xs font-medium',
            ready
              ? 'bg-success-soft text-success'
              : current.status === 'ACTIVE'
                ? 'bg-warning-soft text-warning'
                : 'bg-danger-soft text-danger'
          )}
        >
          {ready
            ? t('listUiReady')
            : current.status === 'ACTIVE'
              ? t('inputFormNotAvailable')
              : t('noActiveVersion')}
        </span>
      </td>
      <td className="text-fg-muted max-xl:text-right">
        {t('versionNumber', { n: current.version })}
      </td>
      <td className="text-fg-muted">
        <time dateTime={current.updatedAt} className="whitespace-nowrap">
          {format.timestamp(current.updatedAt, 'Asia/Bangkok', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          })}
        </time>
      </td>
      <td>
        <button
          type="button"
          onClick={onHistory}
          title={t('versionHistory', { count: versions.length })}
          aria-label={t('versionHistory', { count: versions.length })}
          className="!text-fg-muted hover:!text-fg-strong focus-visible:outline-accent inline-flex min-h-11 items-center gap-1.5 rounded text-[13px] font-medium whitespace-nowrap hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <History size={16} aria-hidden="true" />
          {t('history')}
        </button>
      </td>
      <td className="max-xl:text-right">
        <DraftLink
          to={`/drafts/templates/${current.id}`}
          className="focus-visible:outline-accent !min-h-11 gap-2 text-[13px] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {ready ? t('startDrafting') : t('viewTemplate')}
          <ArrowRight size={15} aria-hidden="true" />
        </DraftLink>
      </td>
    </tr>
  )
}

function TemplateHistory({
  group,
  onClose,
}: {
  group: TemplateGroup
  onClose: () => void
}) {
  const { t } = useTranslation('drafting')
  const { t: tCommon } = useTranslation('common')
  const display = useDraftPresentation()
  const { current, versions } = group
  return (
    <Modal
      size="lg"
      title={t('versionHistoryTitle')}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <p className="text-text-muted flex items-start gap-2 text-xs leading-relaxed">
            <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            {t('versionHistoryNote')}
          </p>
          <DraftButton secondary className="shrink-0" onClick={onClose}>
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

      {/* Version timeline: newest first, with the active version marked. */}
      <ol className="relative">
        {versions.map((version, index) => {
          const inUse = version.status === 'ACTIVE'
          const last = index === versions.length - 1
          return (
            <li key={version.id} className="relative flex gap-4 pb-5 last:pb-0">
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
                        'rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap',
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
  const href = useDraftHref()
  const groups = query.data ? groupTemplates(query.data) : []
  const display = useDraftPresentation()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE)
  const searchId = useId()
  usePageTitle(t('listUiTitle'))
  const [availability, setAvailability] = useState('all')
  const [historyGroup, setHistoryGroup] = useState<TemplateGroup | null>(null)
  const needle = foldVietnamese(search.trim())
  const matched = needle
    ? groups.filter(({ current }) =>
        [current.title, current.description, display.category(current.category)]
          .filter(Boolean)
          .some((text) => foldVietnamese(text!).includes(needle))
      )
    : groups
  const available = matched.filter(
    ({ current }) =>
      availability === 'all' ||
      (availability === 'ready' ? isReady(current) : !isReady(current))
  )
  const sorting = useTableSort(
    available,
    {
      newest: (row) => row.current.updatedAt,
      oldest: (row) => row.current.updatedAt,
      name: (row) => row.current.title,
      version: (row) => row.current.version,
      availability: (row) =>
        isReady(row.current) ? t('listUiReady') : t('listUiUnavailable'),
    },
    { key: 'newest', direction: 'desc' }
  )
  const sort =
    sorting.sort.key === 'newest' && sorting.sort.direction === 'asc'
      ? 'oldest'
      : sorting.sort.key
  const visible = sorting.rows
  const hasFilters = Boolean(
    needle || availability !== 'all' || sort !== 'newest'
  )
  const reset = () => {
    setSearch('')
    setAvailability('all')
    sorting.setSort({ key: 'newest', direction: 'desc' })
    setPage(1)
  }
  // Clamp after the list shrinks (search or deletes) so the pager never points past the end
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize))
  const currentPage = Math.min(page, pageCount)
  const pageItems = visible.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  )

  return (
    <div className="tabular-nums [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[24px]!">
      <PageHeader
        title={t('listUiTitle')}
        help={t('listUiTemplateHelp')}
        badge={
          query.data ? (
            <span
              role="status"
              className="bg-sunken text-fg-muted rounded-lg px-2.5 py-1 text-xs font-medium"
            >
              {t('listUiTemplateCount', { count: visible.length })}
            </span>
          ) : undefined
        }
        actions={
          <Link
            to={href('/drafts')}
            className="btn btn-primary !text-on-accent focus-visible:outline-accent !no-underline hover:!no-underline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <FileText size={17} aria-hidden="true" />
            {t('listUiDraftsLink')}
          </Link>
        }
      />
      {chatTransfer && (
        <div className="border-border bg-paper mt-5 flex items-start gap-3 rounded-2xl border p-5">
          <MessageSquare className="text-accent mt-1 shrink-0" size={20} />
          <div>
            <h2 className="text-h2">
              {t('aiAssistant:draftSuggestion.title')}
            </h2>
            <HelpTip label={t('aiAssistant:draftSuggestion.title')}>
              {t('aiAssistant:draftSuggestion.detail', {
                title: chatTransfer.suggestedTitle ?? '',
              })}
            </HelpTip>
          </div>
        </div>
      )}
      {isDraftMock && ctx.scenario === 'chat-suggestion' && (
        <div className="border-border bg-paper mt-5 flex items-start gap-3 rounded-2xl border p-5">
          <MessageSquare className="text-accent mt-1 shrink-0" size={20} />
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-h2">
              {t('aSuggestionFromYourDemoConversation')}
            </h2>
            <HelpTip label={t('aSuggestionFromYourDemoConversation')}>
              {t(
                'theExpenseExplanationTemplateMatchesTheSyntheticConversationChoosingItImportsEditableSuggestionsIntoWorkingInputNothingIsConfirmedAutomatically'
              )}
            </HelpTip>
          </div>
        </div>
      )}
      {/* Shown while loading too, so the list does not jump down when the toolbar appears */}
      {(query.isPending || groups.length > 0) && (
        <ListToolbar className="mt-6 mb-5">
          <ListSearchInput label={t('searchTemplates')} className="min-w-56 flex-1"
              id={searchId}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
              placeholder={t('searchTemplatesPlaceholder')}
             />
          <ListFilter
            label={t('listUiAvailability')}
            value={availability}
            options={[
              { value: 'all', label: t('listUiAllTemplates') },
              { value: 'ready', label: t('listUiReady') },
              { value: 'unavailable', label: t('listUiUnavailable') },
            ]}
            onChange={(value) => {
              setAvailability(value)
              setPage(1)
            }}
            className="w-full sm:w-56 [&>span]:sr-only"
          />
          <ListFilter
            label={t('listUiSort')}
            value={sort}
            options={(
              ['newest', 'oldest', 'name', 'version', 'availability'] as const
            ).map((value) => ({
              value,
              label: t(
                (
                  {
                    newest: 'listUiNewest',
                    oldest: 'listUiOldest',
                    name: 'listUiName',
                    version: 'listUiVersion',
                    availability: 'listUiAvailability',
                  } as const
                )[value]
              ),
            }))}
            onChange={(value) => {
              sorting.setSort({
                key: value,
                direction: value === 'newest' ? 'desc' : 'asc',
              })
              setPage(1)
            }}
            className="w-full sm:w-56 xl:hidden [&>span]:sr-only"
          />
          {hasFilters && (
            <button
              type="button"
              onClick={reset}
              aria-label={t('listUiReset')}
              title={t('listUiReset')}
              className="text-fg-muted hover:bg-accent-soft hover:text-accent-text focus-visible:outline-accent grid size-11 shrink-0 place-items-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <FilterX size={19} aria-hidden="true" />
            </button>
          )}
        </ListToolbar>
      )}
      <div
        className={cn(
          'border-border-subtle bg-paper rounded-xl border',
          !query.data?.length && 'mt-6'
        )}
      >
        {query.isPending ? (
          <DraftLoading message={t('loadingTemplateVersions')} />
        ) : query.isError && !query.data ? (
          <DraftError error={query.error} retry={() => void query.refetch()} />
        ) : (
          <>
            {query.isError && (
              <DraftError
                error={query.error}
                retry={() => void query.refetch()}
              />
            )}
            <div className="overflow-x-auto rounded-t-xl">
              <table className="w-full table-fixed text-[13px] max-xl:block">
                <thead className="bg-sunken text-fg-muted text-left max-xl:sr-only">
                  <tr className="[&>th]:px-3 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                    <SortableTh
                      column="name"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[30%]"
                    >
                      {t('listUiTitle')}
                    </SortableTh>
                    <SortableTh
                      column="availability"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[18%]"
                    >
                      {t('listUiStatus')}
                    </SortableTh>
                    <SortableTh
                      column="version"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[10%]"
                    >
                      {t('listUiVersion')}
                    </SortableTh>
                    <SortableTh
                      column="newest"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[14%]"
                    >
                      {t('listUiUpdated')}
                    </SortableTh>
                    <th scope="col" className="w-[12%]">
                      {t('history')}
                    </th>
                    <th scope="col" className="w-[16%]">
                      {t('listUiActions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="max-xl:block">
                  {!visible.length ? (
                    <tr className="border-border-subtle border-t max-xl:block">
                      <td colSpan={6} className="py-6 max-xl:block">
                        {!groups.length ? (
                          <EmptyState
                            title={t('noTemplatesInThisCategory')}
                            icon={
                              <FileText
                                size={28}
                                aria-hidden="true"
                                className="text-accent-text"
                              />
                            }
                          />
                        ) : (
                          <EmptyState
                            title={
                              needle
                                ? t('noTemplateMatch', { query: search.trim() })
                                : t('listUiNoTemplates')
                            }
                            actions={
                              <button
                                type="button"
                                className="btn btn-primary"
                                onClick={reset}
                              >
                                {t('listUiReset')}
                              </button>
                            }
                          />
                        )}
                      </td>
                    </tr>
                  ) : (
                    pageItems.map((group) => (
                      <TemplateRow
                        key={group.templateId}
                        group={group}
                        onHistory={() => setHistoryGroup(group)}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {visible.length > 0 && (
              <Pagination
                page={currentPage}
                pageSize={pageSize}
                total={visible.length}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size)
                  setPage(1)
                }}
                label={t('templatePagination')}
              />
            )}
          </>
        )}
      </div>
      {historyGroup && (
        <TemplateHistory
          group={historyGroup}
          onClose={() => setHistoryGroup(null)}
        />
      )}
    </div>
  )
}
