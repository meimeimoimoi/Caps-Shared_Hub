import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ChevronRight, Download, FileText, PencilLine } from 'lucide-react'
import { Pagination } from '@/components/ui/navigation/pagination'
import { useHistory, useWorkspace } from '@/features/drafting/hooks/useDrafting'
import {
  DraftHeading,
  DraftLink,
  DraftLoading,
  DraftError,
  Paper,
  ReadinessBadge,
} from '@/features/drafting/components/DraftUi'


export default function DraftHistoryPage() {
  const display = useDraftPresentation()

  const { t } = useTranslation('drafting')

  const { workspaceId } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const query = useHistory(workspaceId)
  const workspace = useWorkspace(workspaceId)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const total = query.data?.length ?? 0
  const current = Math.min(page, Math.max(1, Math.ceil(total / pageSize)))
  // The list comes newest first, so its first entry is the latest draft
  const latestId = query.data?.[0]?.id
  return (
    <>
      <DraftHeading
        title={t('draftVersionHistory')}
        description={t(
          'eachVersionRetainsItsOriginalSnapshotTemplateAndSourceReferences'
        )}
      >
        <Link
          to={`/drafts/${workspaceId}/input`}
          className="btn btn-press btn-secondary !h-10 !px-4 !text-sm"
        >
          <PencilLine size={16} aria-hidden="true" />
          {t('draftEditInput')}
        </Link>
      </DraftHeading>
      {query.isPending ? (
        <DraftLoading message={t('loadingVersionHistory')} />
      ) : query.isError ? (
        <DraftError error={query.error} retry={() => void query.refetch()} />
      ) : !query.data?.length ? (
        <Paper>
          <h2 className="text-h2">{t('noDraftVersionsYet')}</h2>
          <p className="text-fg-muted mt-3">
            {t('aConfirmedSnapshotCanExistBeforeGenerationSucceeds')}
          </p>
          <DraftLink to={`/drafts/${workspaceId}/input`}>
            {t('continueWorkingInput')}
          </DraftLink>
          {workspace.data?.latestJobId && (
            <DraftLink
              className="ml-4"
              to={`/drafts/${workspaceId}/generations/${workspace.data.latestJobId}`}
            >
              {t('checkGeneration')}
            </DraftLink>
          )}
        </Paper>
      ) : (
        <section className="paper overflow-hidden">
          {/* Which document these drafts belong to, with how many there are */}
          <div className="border-border-subtle flex items-center gap-2 border-b px-5 py-3.5">
            <h2 className="text-fg-strong truncate text-sm font-semibold">
              {workspace.data?.title ?? t('draftVersionHistory')}
            </h2>
            <span className="bg-sunken text-fg-muted rounded-full px-2 py-0.5 text-xs font-semibold">
              {t('historyCount', { count: total })}
            </span>
          </div>
          <ol>
            {query.data
              .slice((current - 1) * pageSize, current * pageSize)
              .map((draft) => {
                const href = `/drafts/${workspaceId}/versions/${draft.id}`
                const latest = draft.id === latestId
                const selected = params.get('selected') === draft.id
                const snapshot =
                  draft.snapshotVersion ??
                  workspace.data?.snapshots.find(
                    (item) => item.id === draft.snapshotId
                  )?.version
                return (
                  <li
                    key={draft.id}
                    className={`border-border-subtle border-t first:border-t-0 ${selected ? 'bg-accent-soft/40' : ''}`}
                  >
                    {/* The whole row opens the draft; the title link keeps it reachable by keyboard */}
                    <div
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('a')) return
                        navigate(href)
                      }}
                      className="group hover:bg-sunken/60 flex cursor-pointer items-center gap-4 px-5 py-4"
                    >
                      <span
                        aria-hidden="true"
                        className={`grid size-10 shrink-0 place-items-center rounded-xl ${latest ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-fg-muted'}`}
                      >
                        <FileText size={18} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={href}
                            className="text-fg-strong font-serif text-lg leading-tight hover:underline"
                          >
                            {t('draftVersion', {
                              version: display.number(draft.version),
                            })}
                          </Link>
                          {latest && (
                            <span className="bg-accent-soft text-accent-text rounded-full px-2 py-0.5 text-xs font-semibold">
                              {t('historyLatest')}
                            </span>
                          )}
                          {selected && (
                            <span className="text-accent-text text-xs font-semibold">
                              {t('selected')}
                            </span>
                          )}
                        </div>
                        <p className="text-fg-muted mt-1 text-sm">
                          {snapshot !== undefined && (
                            <>
                              {t('snapshotVersion', {
                                version: display.number(snapshot),
                              })}
                              {' · '}
                            </>
                          )}
                          {display.timestamp(draft.generatedAt)}
                        </p>
                      </div>
                      <ReadinessBadge assessment={draft.assessment} />
                      <ChevronRight
                        size={18}
                        aria-hidden="true"
                        className="text-fg-muted group-hover:text-fg-strong shrink-0"
                      />
                    </div>
                    {draft.exportEvents.length > 0 && (
                      // Files already made from this draft can be downloaded again without a new export
                      <ul className="flex flex-wrap gap-2 px-5 pb-4 pl-[4.75rem]">
                        {draft.exportEvents.map((event) => (
                          <li key={event.id}>
                            <Link
                              to={`${href}?exportId=${event.id}`}
                              title={t('retrieveArtifact')}
                              className="border-border text-fg hover:border-accent hover:text-accent-text inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
                            >
                              <Download size={13} aria-hidden="true" />
                              <span className="font-semibold">
                                {event.format.toUpperCase()}
                              </span>
                              <span className="text-fg-muted">
                                {display.timestamp(event.createdAt)}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                )
              })}
          </ol>
          {total > 0 && (
            <div className="border-border-subtle border-t px-5">
              <Pagination
                page={current}
                pageSize={pageSize}
                total={total}
                onPageChange={setPage}
                onPageSizeChange={(size) => {setPageSize(size);setPage(1)}}
              />
            </div>
          )}
        </section>
      )}
    </>
  )
}
