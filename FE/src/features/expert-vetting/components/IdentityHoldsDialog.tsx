import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  keepPreviousData,
  skipToken,
  useMutation,
  useQuery,
} from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
  FileSearch,
  History,
  IdCard,
  ShieldCheck,
  ShieldOff,
  UserRound,
} from 'lucide-react'
import { useAuthStore } from '@/features/auth'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { ListSearchInput } from '@/components/ui/forms/list-toolbar'
import { Pagination } from '@/components/ui/navigation/pagination'
import { MotionReveal, useMotion } from '@/components/ui/motion'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { ApiError } from '@/lib/api-client'
import { APPLICATION_STATUS } from '@/lib/constants'
import { Toast } from '@/components/ui/feedback/toast'
import { formatDateTime } from '@/lib/utils'
import { searchAssignments } from '../api/assignmentApi'
import { adminKeys } from '../api/queryKeys'
import type { ReviewQueueRow } from '../api/reviewQueueApi'
import {
  changeIdentityHold,
  listIdentityHolds,
  type IdentityHold,
  type IdentityVersion,
} from '../api/identityHolds'

const pageSize = 5
function ApplicationLabel({ row }: { row: ReviewQueueRow }) {
  const { t } = useTranslation('admin', { keyPrefix: 'identityHolds' })
  const status = row.status as keyof typeof APPLICATION_STATUS
  return (
    <>
      <span className="bg-accent/10 text-accent-text grid size-9 shrink-0 place-items-center rounded-full">
        <UserRound size={18} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold break-words">
          {row.displayName || t('unnamed')}
        </span>
        {row.submittedAt && (
          <span className="text-fg-muted block text-sm">
            {t('submitted', { time: formatDateTime(row.submittedAt) })}
          </span>
        )}
      </span>
      {APPLICATION_STATUS[status] && (
        <StatusBadge
          status={{
            ...APPLICATION_STATUS[status],
            tone:
              status === 'SUBMITTED'
                ? 'accent'
                : APPLICATION_STATUS[status].tone,
            label: t(`status.${status}`),
          }}
          className={
            status === 'SUBMITTED' ? 'bg-surface border-accent/20' : undefined
          }
        />
      )}
    </>
  )
}

function DocumentSearch({
  onSelect,
}: {
  onSelect: (row: ReviewQueueRow) => void
}) {
  const { t } = useTranslation('admin', { keyPrefix: 'identityHolds' })
  const [input, setInput] = useState('')
  const [page, setPage] = useState(1)
  const search = useDebouncedValue(input.trim())
  const waiting = search !== input.trim()
  const params = {
    applicationStatuses: Object.keys(APPLICATION_STATUS),
    qualificationStatuses: [],
    claim: 'ALL' as const,
    search,
    page,
    pageSize,
    sortBy: 'submittedAt',
    sortDescending: true,
  }
  const results = useQuery({
    queryKey: adminKeys.queue('identity-search', params),
    queryFn: ({ signal }) => searchAssignments(params, signal),
    enabled: !waiting,
    placeholderData: keepPreviousData,
    retry: false,
    gcTime: 0,
  })
  const updating = waiting || results.isPlaceholderData || results.isPending
  return (
    <div className="mt-5 flex min-h-0 flex-1 flex-col gap-3">
      <div className="shrink-0">
        <ListSearchInput
          autoFocus
          placeholder={t('search')}
          value={input}
          maxLength={100}
          autoComplete="off"
          onChange={(event) => {
            setInput(event.target.value)
            setPage(1)
          }}
        />
      </div>
      <div
        className="min-h-24 flex-1 [scrollbar-gutter:stable] overflow-y-auto"
        aria-busy={updating}
      >
        {!results.data && (waiting || results.isPending) ? (
          <p role="status">{t('loading')}</p>
        ) : !results.data ? (
          <div role="alert">
            {t('failed')}
            <button
              className="btn btn-ghost"
              onClick={() => void results.refetch()}
            >
              {t('retry')}
            </button>
          </div>
        ) : (
          <>
            {!results.data.items.length && (
              <p role="status">{t('noResults')}</p>
            )}
            <MotionReveal
              preset="fade"
              replayKey={results.data.items.map((row) => row.id).join()}
              className="divide-border-subtle divide-y"
            >
              {results.data.items.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  disabled={updating}
                  onClick={() => onSelect(row)}
                  className="enabled:hover:bg-sunken flex w-full flex-wrap items-center gap-3 rounded-lg p-3 text-left transition-colors disabled:cursor-wait"
                >
                  <ApplicationLabel row={row} />
                  <ChevronRight
                    size={16}
                    aria-hidden
                    className="text-fg-muted"
                  />
                </button>
              ))}
            </MotionReveal>
          </>
        )}
      </div>
      <div className="relative @container shrink-0">
        {updating && (
          <div
            role="status"
            className="bg-accent absolute inset-x-0 top-0 h-0.5 motion-safe:animate-pulse"
          >
            <span className="sr-only">{t('loading')}</span>
          </div>
        )}
        {results.data && (
          <div
            inert={updating}
            className="grid min-h-29 @min-[42.5rem]:min-h-[calc(4.75rem+1px)] @max-[42.5rem]:[&_nav]:content-start"
          >
            <Pagination
              page={results.data.page}
              pageSize={pageSize}
              total={results.data.total}
              onPageChange={setPage}
            />
          </div>
        )}
      </div>
    </div>
  )
}

type SelectedAction = { version: IdentityVersion; release?: IdentityHold }

function HoldEditor({
  action,
  documents,
  busy,
  pending,
  onCancel,
  onConfirm,
}: {
  action: SelectedAction
  documents: IdentityVersion[]
  busy: boolean
  pending: boolean
  onCancel: () => void
  onConfirm: (code: string) => void
}) {
  const { t } = useTranslation('admin', { keyPrefix: 'identityHolds' })
  const editorRef = useMotion<HTMLFormElement>({ preset: 'page' })
  const [reason, setReason] = useState('')
  const selected = documents.find(
    (doc) => doc.documentId === action.version.documentId
  )
  const release = action.release
  const active = selected?.holds.filter((hold) => !hold.releasedAt) ?? []
  const value = release?.caseCode ?? reason.trim()
  const duplicate =
    !release &&
    active.some((hold) => hold.reason?.toLowerCase() === value.toLowerCase())
  const stale =
    !selected ||
    !!selected.erasedAt ||
    (release && !active.some((hold) => hold.id === release.id))
  const canSubmit = !!value && !duplicate && !busy && !stale
  return (
    <form
      ref={editorRef}
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault()
        if (canSubmit) onConfirm(value)
      }}
    >
      <DocumentLabel version={action.version} />
      {release ? (
        <div className="bg-sunken rounded-lg p-3 text-sm">
          <strong>{release.caseCode}</strong>
          {release.reason && (
            <p className="mt-1 break-words whitespace-pre-wrap">
              {release.reason}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="hold-reason" className="font-semibold">
              {t('caseType')}
            </label>
            <span className="text-fg-muted text-sm tabular-nums">
              {reason.length}/500
            </span>
          </div>
          <textarea
            id="hold-reason"
            className="border-border-control focus:border-accent focus:ring-accent/20 w-full resize-y rounded-lg border px-3 py-2 outline-none focus:ring-2"
            rows={3}
            required
            maxLength={500}
            placeholder={t('reasonPlaceholder')}
            value={reason}
            disabled={busy}
            aria-invalid={duplicate}
            onChange={(event) => setReason(event.target.value)}
          />
          {duplicate && (
            <p role="alert" className="text-warning">
              {t('duplicate')}
            </p>
          )}
        </div>
      )}
      <p className="bg-accent-soft text-fg flex items-start gap-2 rounded-lg p-3 text-sm">
        <ShieldCheck
          size={18}
          className="text-accent-text shrink-0"
          aria-hidden
        />
        {t(
          !release
            ? 'placeHint'
            : active.length === 1
              ? 'lastHint'
              : 'releaseHint'
        )}
      </p>
      {stale && <p role="alert">{t('conflict')}</p>}
      <div className="border-border-subtle flex flex-wrap justify-between gap-2 border-t pt-4">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={pending}
          onClick={() => onCancel()}
        >
          <ArrowLeft size={16} aria-hidden />
          {t('cancel')}
        </button>
        <button type="submit" disabled={!canSubmit} className="btn btn-primary">
          <ShieldCheck size={16} aria-hidden />
          {t(pending ? 'pending' : release ? 'confirmRelease' : 'confirmPlace')}
        </button>
      </div>
    </form>
  )
}

function DocumentLabel({ version }: { version: IdentityVersion }) {
  const { t } = useTranslation('admin', { keyPrefix: 'identityHolds' })
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="bg-accent-soft text-accent-text grid size-9 shrink-0 place-items-center rounded-lg">
        <IdCard size={19} aria-hidden />
      </span>
      <div>
        <h3 className="font-semibold">{t(version.kind)}</h3>
        <p className="text-fg-muted text-sm">
          {version.erasedAt
            ? t('erased', { time: formatDateTime(version.erasedAt) })
            : t('uploaded', { time: formatDateTime(version.uploadedAt) })}
        </p>
      </div>
    </div>
  )
}

function HoldHistory({ holds }: { holds: IdentityHold[] }) {
  const { t } = useTranslation('admin', { keyPrefix: 'identityHolds' })
  const currentUserId = useAuthStore((state) => state.user?.id)
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  const actor = (id: string | null) =>
    id === currentUserId ? t('you') : t('admin')

  return (
    <div className="border-border-subtle border-t pt-2 text-sm">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded(!expanded)}
        className="text-fg hover:bg-sunken hover:text-accent-text focus-visible:bg-accent-soft focus-visible:text-accent-text flex min-h-10 w-full items-center gap-2 rounded-lg px-2 font-semibold underline-offset-4 transition-colors duration-200 outline-none focus-visible:underline motion-reduce:transition-none"
      >
        <History size={16} className="text-accent-text" aria-hidden />
        {t('history')}
        <span className="bg-sunken rounded-full px-2 text-xs tabular-nums">
          {holds.length}
        </span>
        <ChevronDown
          size={16}
          aria-hidden
          className={`motion-chevron ml-auto ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      <div
        id={panelId}
        inert={!expanded}
        className={`motion-disclosure grid ${expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
      >
        <ol className="min-h-0 min-w-0 overflow-hidden">
          {holds.map((hold) => (
            <li key={hold.id} className="bg-sunken mt-2 rounded-xl px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="break-all">{hold.caseCode}</strong>
                <StatusBadge
                  status={
                    hold.releasedAt
                      ? { label: t('holdEnded'), tone: 'neutral' }
                      : { label: t('holdActive'), tone: 'warning' }
                  }
                />
              </div>
              {hold.reason && (
                <p className="mt-2 [overflow-wrap:anywhere] whitespace-pre-wrap">
                  <span className="font-medium">{t('caseType')}: </span>
                  {hold.reason}
                </p>
              )}
              <ol className="mt-3 space-y-3">
                {[
                  {
                    label: t('placedBy', { actor: actor(hold.placedBy) }),
                    time: hold.placedAt,
                    icon: ShieldCheck,
                  },
                  {
                    label: t('releasedBy', { actor: actor(hold.releasedBy) }),
                    time: hold.releasedAt,
                    icon: ShieldOff,
                  },
                ].map(
                  ({ label, time, icon: Icon }) =>
                    time && (
                      <li
                        key={time + label}
                        className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-0.5 sm:grid-cols-[auto_1fr_auto]"
                      >
                        <Icon
                          size={16}
                          aria-hidden
                          className={
                            Icon === ShieldCheck
                              ? 'text-accent-text'
                              : 'text-fg-muted'
                          }
                        />
                        <span>{label}</span>
                        <time
                          dateTime={time}
                          className="text-fg-muted col-start-2 tabular-nums sm:col-start-3"
                        >
                          {formatDateTime(time)}
                        </time>
                      </li>
                    )
                )}
              </ol>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

function DocumentRow({
  version,
  busy,
  onSelect,
}: {
  version: IdentityVersion
  busy: boolean
  onSelect: (action: SelectedAction) => void
}) {
  const { t } = useTranslation('admin', { keyPrefix: 'identityHolds' })
  const holds = version.holds.filter((hold) => !hold.releasedAt)
  return (
    <section className="space-y-3 py-4 first:pt-0 last:pb-0">
      <div className="grid grid-cols-[1fr_auto] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
        <div className="col-span-2 sm:col-span-1">
          <DocumentLabel version={version} />
        </div>
        {version.erasedAt ? (
          <StatusBadge status={{ label: t('erasedLabel'), tone: 'neutral' }} />
        ) : (
          <>
            {(holds.length > 0 || !version.submittedAt) && (
              <StatusBadge
                status={
                  holds.length
                    ? {
                        label: t('active', { count: holds.length }),
                        tone: 'warning',
                      }
                    : { label: t('draft'), tone: 'neutral' }
                }
              />
            )}
            <button
              type="button"
              className="btn btn-primary col-start-2 justify-self-end sm:col-start-3"
              disabled={busy}
              onClick={() => onSelect({ version })}
            >
              <ShieldCheck size={16} aria-hidden />
              {t('place')}
            </button>
          </>
        )}
      </div>
      {holds.map((hold) => (
        <div
          key={hold.id}
          className="bg-sunken flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-1 text-sm"
        >
          <div className="min-w-0 flex-1 py-2">
            <strong>{hold.caseCode}</strong>
            {hold.reason && (
              <p className="mt-1 break-words whitespace-pre-wrap">
                {hold.reason}
              </p>
            )}
          </div>
          <button
            type="button"
            className="btn btn-ghost text-accent-text"
            disabled={busy}
            onClick={() => onSelect({ version, release: hold })}
          >
            {t('release')}
          </button>
        </div>
      ))}
      {version.holds.length > 0 && <HoldHistory holds={version.holds} />}
    </section>
  )
}

export function IdentityHoldsDialog({
  initialRow,
  onClose,
}: {
  initialRow: ReviewQueueRow | null
  onClose: () => void
}) {
  const { t } = useTranslation('admin', { keyPrefix: 'identityHolds' })
  const [row, setRow] = useState(initialRow)
  const [action, setAction] = useState<SelectedAction | null>(null)
  const versions = useQuery({
    queryKey: [...adminKeys.all, 'identity-holds', row?.id],
    queryFn: row
      ? ({ signal }) => listIdentityHolds(row.id, signal)
      : skipToken,
    gcTime: 0,
    retry: false,
  })
  const change = useMutation({
    mutationFn: ({
      applicationId,
      documentId,
      code,
      releaseId,
    }: {
      applicationId: string
      documentId: string
      code: string
      releaseId?: string
    }) => changeIdentityHold(applicationId, documentId, code, releaseId),
    onSettled: async () => {
      await versions.refetch()
      setAction(null)
    },
    retry: false,
    gcTime: 0,
  })
  const busy = change.isPending || versions.isFetching
  const selectAction = (target: SelectedAction | null) => {
    setAction(target)
    change.reset()
  }
  const documents = versions.data ?? []
  const title = !row
    ? t('searchTitle')
    : !action
      ? t('title')
      : action.release
        ? t('releaseTitle')
        : t('placeTitle')

  return (
    <Modal
      title={title}
      titleAddon={
        <HelpTip label={title}>{row ? t('help') : t('searchHelp')}</HelpTip>
      }
      size="lg"
      bodyClassName={
        !row ? 'flex h-[min(37rem,calc(100dvh-36px))] flex-col' : undefined
      }
      onClose={onClose}
      preventClose={change.isPending}
    >
      {!row ? (
        <DocumentSearch onSelect={setRow} />
      ) : (
        <div className="mt-4 space-y-4">
          <div className="bg-sunken flex flex-wrap items-center gap-3 rounded-xl px-4 py-3">
            <ApplicationLabel row={row} />
            {!initialRow && !action && (
              <button
                type="button"
                className="btn btn-ghost text-accent-text action-hover max-sm:w-full"
                onClick={() => {
                  change.reset()
                  setRow(null)
                }}
              >
                <ArrowRightLeft size={16} aria-hidden />
                {t('other')}
              </button>
            )}
          </div>
          {versions.isPending && <p role="status">{t('loading')}</p>}
          {versions.isError && (
            <div role="alert">
              {t('failed')}
              <button
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => void versions.refetch()}
              >
                {t('retry')}
              </button>
            </div>
          )}
          {change.isError && (
            <Toast
              message={{
                tone: 'error',
                text: t(
                  change.error instanceof ApiError &&
                    change.error.status === 409
                    ? 'conflict'
                    : 'changeFailed'
                ),
              }}
              onDone={change.reset}
            />
          )}
          {change.isSuccess && (
            <Toast
              message={
                change.variables.releaseId
                  ? t('removed', { code: change.variables.code })
                  : t('saved')
              }
              onDone={change.reset}
            />
          )}
          {action ? (
            <HoldEditor
              action={action}
              documents={documents}
              busy={busy || versions.isError}
              pending={change.isPending}
              onCancel={() => selectAction(null)}
              onConfirm={(code) =>
                change.mutate({
                  applicationId: row.id,
                  documentId: action.version.documentId,
                  code,
                  releaseId: action.release?.id,
                })
              }
            />
          ) : (
            versions.isSuccess && (
              <>
                {!documents.length && (
                  <div role="status" className="px-3 py-6 text-center">
                    <span className="bg-accent-soft text-accent-text mx-auto mb-3 grid size-14 place-items-center rounded-full">
                      <FileSearch size={26} aria-hidden />
                    </span>
                    <p className="text-accent-text font-semibold">
                      {t('empty')}
                    </p>
                    {!initialRow && (
                      <p className="text-fg-muted mt-1 text-sm">
                        {t('emptyHelp')}
                      </p>
                    )}
                  </div>
                )}
                <MotionReveal
                  preset="page"
                  className="divide-border-subtle divide-y"
                >
                  {documents.map((version) => (
                    <DocumentRow
                      key={version.documentId}
                      version={version}
                      busy={busy}
                      onSelect={selectAction}
                    />
                  ))}
                </MotionReveal>
              </>
            )
          )}
        </div>
      )}
    </Modal>
  )
}
