import { ListSearchInput, ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/pagination'
import { useTranslation } from 'react-i18next'
import { useId, useState } from 'react'
import {
  ArrowRight,
  FilePlus2,
  FileText,
  History,
  FilterX,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { Pagination } from '@/components/ui/navigation/pagination'
import { PageHeader } from '@/components/ui/layout/page-header'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Modal } from '@/components/ui/feedback/modal'
import { StatusBadge } from '@/components/ui/display/status-badge'
import type { StatusMeta } from '@/lib/constants'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { useNavigate } from 'react-router-dom'
import { usePageTitle } from '@/hooks/usePageTitle'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useFormatters } from '@/hooks/useFormatters'
import { cn, foldVietnamese } from '@/lib/utils'
import {
  useWorkspaces,
  useDraftHref,
  useDraftAction,
} from '@/features/drafting/hooks/useDrafting'
import { draftApi } from '@/features/drafting/api/draftApi'
import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'
import {
  DraftLink,
  DraftLoading,
  DraftError,
} from '@/features/drafting/components/DraftUi'
import type { Workspace } from '@/features/drafting/types'


/* Where a draft stands, furthest step first; drives the badge and the main action */
type Stage = 'drafted' | 'generating' | 'confirmed' | 'inProgress' | 'empty'

function stageOf(workspace: Workspace): Stage {
  if (workspace.latestDraftId) return 'drafted'
  if (workspace.latestJobId) return 'generating'
  if (workspace.snapshots.length > 0) return 'confirmed'
  if (workspace.revision > 0) return 'inProgress'
  return 'empty'
}

const STAGE_LABEL = {
  drafted: 'listStageDrafted',
  generating: 'listStageGenerating',
  confirmed: 'listStageConfirmed',
  inProgress: 'listStageInProgress',
  empty: 'listStageEmpty',
} as const satisfies Record<Stage, string>

const STAGE_TONE: Record<Stage, StatusMeta['tone']> = {
  drafted: 'success',
  generating: 'accent',
  confirmed: 'info',
  inProgress: 'warning',
  empty: 'neutral',
}

/** Asks before deleting a draft; the server refuses one a review case uses, and that reason is shown here. */
function DeleteDraftDialog({
  workspace,
  onClose,
}: {
  workspace: Workspace
  onClose: () => void
}) {
  const { t } = useTranslation('drafting')
  const { t: tc } = useTranslation('common')
  const display = useDraftPresentation()
  const remove = useDraftAction((_: void, ctx) =>
    draftApi.remove(workspace.id, ctx)
  )
  return (
    <Modal
      title={t('listDeleteTitle')}
      description={t('listDeleteBody', { title: workspace.title })}
      preventClose={remove.isPending}
      closeOnBackdrop
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={remove.isPending}
            className="btn btn-secondary"
          >
            {tc('actions.cancel')}
          </button>
          <button
            type="button"
            onClick={() => remove.mutate(undefined, { onSuccess: onClose })}
            disabled={remove.isPending}
            aria-busy={remove.isPending}
            className="btn btn-danger"
          >
            <Trash2 size={16} aria-hidden="true" />
            {t('listDeleteConfirm')}
          </button>
        </>
      }
    >
      {remove.error && (
        <p role="alert" className="text-danger mt-3 text-sm">
          {display.error(remove.error)}
        </p>
      )}
    </Modal>
  )
}

/** One draft per row: title, stage, quiet metadata, one main action, history and delete. */
function DraftRow({
  workspace,
  onDelete,
}: {
  workspace: Workspace
  onDelete: () => void
}) {
  const { t } = useTranslation('drafting')
  const format = useFormatters()
  const stage = stageOf(workspace)
  const navigate = useNavigate()
  const href = useDraftHref()
  const main =
    stage === 'drafted'
      ? {
          to: `/drafts/${workspace.id}/versions/${workspace.latestDraftId}`,
          label: t('listOpenDraft'),
        }
      : stage === 'generating'
        ? {
            to: `/drafts/${workspace.id}/generations/${workspace.latestJobId}`,
            label: t('listFollowGeneration'),
          }
        : { to: `/drafts/${workspace.id}/input`, label: t('listContinueInput') }

  return (
    <tr
      onClick={(event) =>
        activateTableRow(event, () => navigate(href(main.to)))
      }
      className="border-border-subtle hover:bg-sunken/40 cursor-pointer border-t transition-colors max-xl:grid max-xl:grid-cols-2 max-xl:gap-x-4 max-xl:p-4 [&>td]:px-3 [&>td]:py-[18px] max-xl:[&>td]:px-0 max-xl:[&>td]:py-2"
    >
      <td className="max-xl:col-span-2">
        <DraftLink
          to={main.to}
          className="!text-fg-strong hover:!text-accent-text !min-h-0 !font-semibold"
        >
          <span className="line-clamp-2" title={workspace.title}>
            {workspace.title}
          </span>
        </DraftLink>
      </td>
      <td>
        <StatusBadge
          status={{ label: t(STAGE_LABEL[stage]), tone: STAGE_TONE[stage] }}
          showIndicator={false}
          className="rounded px-2.5 py-1.5 text-xs font-medium"
        />
      </td>
      <td className="text-fg-muted max-xl:text-right">
        {workspace.savedAt ? (
          <time dateTime={workspace.savedAt} className="whitespace-nowrap">
            {format.timestamp(workspace.savedAt, 'Asia/Bangkok', {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
            })}
          </time>
        ) : (
          t('notSaved')
        )}
      </td>
      <td>
        <DraftLink
          to={`/drafts/${workspace.id}/history`}
          className="!text-fg-muted hover:!text-fg-strong focus-visible:outline-accent inline-flex min-h-11 items-center gap-1.5 rounded text-[13px] font-medium whitespace-nowrap hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <History size={15} aria-hidden="true" />
          {t('history')}
        </DraftLink>
      </td>
      <td className="max-xl:text-right">
        <div className="inline-flex items-center gap-1">
          <DraftLink
            to={main.to}
            className="focus-visible:outline-accent !min-h-11 gap-2 text-[13px] font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {main.label}
            <ArrowRight size={15} aria-hidden="true" />
          </DraftLink>
          <button
            type="button"
            onClick={onDelete}
            aria-label={t('listDeleteLabel', { title: workspace.title })}
            title={t('listDeleteLabel', { title: workspace.title })}
            className="btn btn-ghost hover:text-danger !min-h-11 shrink-0 !p-2"
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
      </td>
    </tr>
  )
}

export default function DraftListPage() {
  const { t } = useTranslation('drafting')
  usePageTitle(t('yourDraftWorkspaces'))
  const query = useWorkspaces()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE)
  const [search, setSearch] = useState('')
  const [stage, setStage] = useState('all')
  // Outside the table, so a click inside the dialog never reaches the row's open-on-click
  const [deleting, setDeleting] = useState<Workspace | null>(null)
  const searchId = useId()
  const needle = foldVietnamese(search.trim())
  const filtered = (query.data ?? []).filter(
    (value) =>
      foldVietnamese(value.title).includes(needle) &&
      (stage === 'all' || stageOf(value) === stage)
  )
  const sorting = useTableSort(
    filtered,
    {
      newest: (row) => row.savedAt ?? '',
      oldest: (row) => row.savedAt ?? '',
      name: (row) => row.title,
      status: (row) => t(STAGE_LABEL[stageOf(row)]),
    },
    { key: 'newest', direction: 'desc' }
  )
  // The selected toolbar sort applies to the full filtered list before pagination.
  const sort =
    sorting.sort.key === 'newest' && sorting.sort.direction === 'asc'
      ? 'oldest'
      : sorting.sort.key
  const rows = sorting.rows
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)))
  const pageRows = rows.slice((current - 1) * pageSize, current * pageSize)
  const hasFilters = Boolean(
    needle ||
    stage !== 'all' ||
    sorting.sort.key !== 'newest' ||
    sorting.sort.direction !== 'desc'
  )
  const reset = () => {
    setSearch('')
    setStage('all')
    sorting.setSort({ key: 'newest', direction: 'desc' })
    setPage(1)
  }

  return (
    <div className="tabular-nums [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[24px]!">
      <PageHeader
        title={t('yourDraftWorkspaces')}
        help={t(
          'continueASavedInputFollowAGenerationJobOrReturnToAnExactDraftVersion'
        )}
        badge={
          query.data ? (
            <span
              className="bg-sunken text-fg-muted rounded-lg px-2.5 py-1 text-xs font-medium"
              role="status"
            >
              {t('listUiDraftCount', { count: rows.length })}
            </span>
          ) : undefined
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
              aria-busy={query.isFetching}
              className="btn btn-secondary min-w-32"
            >
              <RefreshCw
                size={16}
                aria-hidden="true"
                className={
                  query.isFetching
                    ? 'animate-spin motion-reduce:animate-none'
                    : undefined
                }
              />
              {t('listUiRefresh')}
            </button>
            <DraftLink
              primary
              to="/drafts/templates"
              className="btn btn-primary"
            >
              <FilePlus2 size={16} aria-hidden="true" />
              {t('newDraft')}
            </DraftLink>
          </>
        }
      />
      {/* Shown while loading too, so the list does not jump down when the toolbar appears */}
      {(query.isPending || Boolean(query.data?.length)) && (
        <ListToolbar className="mt-6 mb-5">
          <ListSearchInput label={t('findAWorkspace')} className="min-w-56 flex-1"
              id={searchId}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
              placeholder={t('searchByDocumentTitle')}
             />
          <ListFilter
            label={t('listUiStatus')}
            value={stage}
            options={[
              { value: 'all', label: t('listUiAllStages') },
              ...Object.entries(STAGE_LABEL).map(([value, label]) => ({
                value,
                label: t(label),
              })),
            ]}
            onChange={(value) => {
              setStage(value)
              setPage(1)
            }}
            className="w-full sm:w-56 [&>span]:sr-only"
          />
          <ListFilter
            label={t('listUiSort')}
            value={sort}
            options={(['newest', 'oldest', 'name', 'status'] as const).map(
              (value) => ({
                value,
                label: t(
                  (
                    {
                      newest: 'listUiNewest',
                      oldest: 'listUiOldest',
                      name: 'listUiName',
                      status: 'listUiStatus',
                    } as const
                  )[value]
                ),
              })
            )}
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
          <DraftLoading />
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
                      className="w-[35%]"
                    >
                      {t('listUiNameColumn')}
                    </SortableTh>
                    <SortableTh
                      column="status"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[20%]"
                    >
                      {t('listUiStatus')}
                    </SortableTh>
                    <SortableTh
                      column="newest"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[17%]"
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
                  {!rows.length ? (
                    <tr className="border-border-subtle border-t max-xl:block">
                      <td colSpan={5} className="py-6 max-xl:block">
                        {!query.data?.length ? (
                          <EmptyState
                            title={t('startWithATemplate')}
                            icon={
                              <FileText
                                size={28}
                                className="text-accent-text"
                                aria-hidden="true"
                              />
                            }
                            actions={
                              <DraftLink primary to="/drafts/templates">
                                {t('browseTemplates')}
                              </DraftLink>
                            }
                          />
                        ) : (
                          <EmptyState
                            title={t(
                              needle
                                ? 'noWorkspacesMatchYourSearch'
                                : 'listUiNoDrafts'
                            )}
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
                    pageRows.map((workspace) => (
                      <DraftRow
                        key={workspace.id}
                        workspace={workspace}
                        onDelete={() => setDeleting(workspace)}
                      />
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {rows.length > 0 && (
              <Pagination
                page={current}
                pageSize={pageSize}
                total={rows.length}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size)
                  setPage(1)
                }}
                label={t('listUiDraftPagination')}
              />
            )}
          </>
        )}
      </div>
      {deleting && (
        <DeleteDraftDialog
          workspace={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  )
}
