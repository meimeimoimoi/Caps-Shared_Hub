import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'
import { useTranslation } from 'react-i18next'
import { useId, useState } from 'react'
import { ArrowRight, FilePlus2, FileText, History, Search } from 'lucide-react'
import { Pagination } from '@/components/ui/navigation/pagination'
import { MotionReveal, MotionStagger } from '@/components/ui/motion'
import { useFormatters } from '@/hooks/useFormatters'
import { cn } from '@/lib/utils'
import { useWorkspaces } from '@/features/drafting/hooks/useDrafting'
import {
  DraftHeading,
  DraftLink,
  DraftLoading,
  DraftError,
  Paper,
} from '@/features/drafting/components/DraftUi'
import type { Workspace } from '@/features/drafting/types'

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const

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

const STAGE_TONE: Record<Stage, string> = {
  drafted: 'bg-success-soft text-success',
  generating: 'bg-accent-soft text-accent-text',
  confirmed: 'bg-accent-soft text-accent-text',
  inProgress: 'bg-warning-soft text-warning',
  empty: 'bg-sunken text-fg-muted',
}

/** One draft per row: title, stage, quiet metadata, one main action and history. */
function DraftRow({ workspace }: { workspace: Workspace }) {
  const { t } = useTranslation('drafting')
  const display = useDraftPresentation()
  const format = useFormatters()
  const stage = stageOf(workspace)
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
    <article className="flex flex-col gap-3 px-5 py-4 transition-colors duration-200 hover:bg-sunken/40 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <span className="bg-accent-soft text-accent-text flex size-10 shrink-0 items-center justify-center rounded-xl">
          <FileText size={20} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2
              title={workspace.title}
              className="text-text-strong min-w-0 truncate text-base leading-snug font-semibold"
            >
              {workspace.title}
            </h2>
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-xs font-medium',
                STAGE_TONE[stage]
              )}
            >
              {t(STAGE_LABEL[stage])}
            </span>
          </div>
          <p className="text-text-muted mt-1.5 flex flex-wrap items-center gap-x-2 text-xs">
            <span>
              {t('listSaves', {
                count: workspace.revision,
                formattedCount: display.number(workspace.revision),
              })}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {t('listSnapshots', {
                count: workspace.snapshots.length,
                formattedCount: display.number(workspace.snapshots.length),
              })}
            </span>
            <span aria-hidden="true">·</span>
            {workspace.savedAt ? (
              <time dateTime={workspace.savedAt} className="font-num">
                {t('updatedOn', {
                  date: format.timestamp(workspace.savedAt, 'Asia/Bangkok', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                  }),
                })}
              </time>
            ) : (
              <span>{t('notSaved')}</span>
            )}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 pl-[3.375rem] sm:pl-0">
        <DraftLink
          to={`/drafts/${workspace.id}/history`}
          className="motion-interactive text-text-muted hover:bg-sunken hover:text-text-strong !min-h-10 rounded-lg px-2.5 text-sm font-medium no-underline hover:no-underline"
        >
          <History size={16} aria-hidden="true" />
          {t('history')}
        </DraftLink>
        <DraftLink
          to={main.to}
          primary
          className="group !min-h-10 gap-1.5 rounded-lg px-4 text-sm"
        >
          {main.label}
          <ArrowRight
            size={15}
            aria-hidden="true"
            className="transition-transform duration-200 group-hover:translate-x-0.5"
          />
        </DraftLink>
      </div>
    </article>
  )
}

export default function DraftListPage() {
  const { t } = useTranslation('drafting')
  const query = useWorkspaces()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE_OPTIONS[0])
  const [search, setSearch] = useState('')
  const searchId = useId()
  const needle = search.trim().toLocaleLowerCase()
  const rows = (query.data ?? []).filter((value) =>
    value.title.toLocaleLowerCase().includes(needle)
  )
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize))
  const current = Math.min(page, pageCount)
  const pageRows = rows.slice((current - 1) * pageSize, current * pageSize)

  return (
    <>
      <DraftHeading
        title={t('yourDraftWorkspaces')}
        description={t(
          'continueASavedInputFollowAGenerationJobOrReturnToAnExactDraftVersion'
        )}
      >
        <DraftLink
          primary
          to="/drafts/templates"
          className="!min-h-10 gap-2 rounded-lg px-4 text-sm"
        >
          <FilePlus2 size={16} aria-hidden="true" />
          {t('newDraft')}
        </DraftLink>
      </DraftHeading>
      {query.isPending ? (
        <DraftLoading />
      ) : query.isError ? (
        <DraftError error={query.error} retry={() => void query.refetch()} />
      ) : !query.data?.length ? (
        <Paper>
          <h2 className="text-h2">{t('startWithATemplate')}</h2>
          <p className="text-fg-muted my-3">
            {t('yourSavedInputsAndDraftVersionsWillAppearHere')}
          </p>
          <DraftLink primary to="/drafts/templates">
            {t('browseTemplates')}
          </DraftLink>
        </Paper>
      ) : (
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
            <span className="sr-only">{t('findAWorkspace')}</span>
            <input
              id={searchId}
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(1)
              }}
              placeholder={t('searchByDocumentTitle')}
              className="text-text-strong placeholder:text-text-muted w-full min-w-0 bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:appearance-none"
            />
          </label>
          {rows.length ? (
            <div className="bg-surface border-border rounded-2xl border shadow-xs">
              {/* A new key per page replays the reveal for the new rows.
                  Only the rows clip to the corners: clipping the card would cut off the page-size menu */}
              <MotionStagger
                key={`${current}-${pageSize}`}
                className="divide-border-subtle flex flex-col divide-y overflow-hidden rounded-t-2xl"
              >
                {pageRows.map((workspace) => (
                  <MotionReveal key={workspace.id} preset="reveal">
                    <DraftRow workspace={workspace} />
                  </MotionReveal>
                ))}
              </MotionStagger>
              <Pagination
                page={current}
                pageSize={pageSize}
                total={rows.length}
                pageSizeOptions={PAGE_SIZE_OPTIONS}
                onPageChange={(next) => {
                  setPage(next)
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
                onPageSizeChange={(size) => {
                  setPageSize(size)
                  setPage(1)
                }}
              />
            </div>
          ) : (
            <p className="text-fg-muted py-8">
              {t('noWorkspacesMatchYourSearch')}
            </p>
          )}
        </div>
      )}
    </>
  )
}
