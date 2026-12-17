import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowUpRight,
  CircleCheck,
  CircleX,
  LoaderCircle,
} from 'lucide-react'
import { PageHeader } from '@/components/ui/layout/page-header'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { LoadError } from '@/components/ui/feedback/load-error'
import { ApiError } from '@/lib/api-client'
import { cn, formatDateTime } from '@/lib/utils'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { getChatReport, resolveChatReport } from '../api/chatReportsApi'
import { chatReportsKeys } from '../api/queryKeys'
import type { ChatReportSnapshotMessage, ReportedCitation } from '../types'
import { statusTone } from '../status'

const citationLabel = (c: ReportedCitation) =>
  [
    [c.docNumber, c.docTitle].filter(Boolean).join(' — '),
    c.article,
    c.clause,
    c.point,
  ]
    .filter(Boolean)
    .join(', ')

/** Marks the first occurrence of the quoted passage inside the reported answer. */
function Highlighted({ text, quote }: { text: string; quote: string | null }) {
  const at = quote ? text.indexOf(quote) : -1
  if (!quote || at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-warning-soft text-fg-strong rounded px-0.5">
        {quote}
      </mark>
      {text.slice(at + quote.length)}
    </>
  )
}

function SnapshotMessage({
  message,
  reported,
  quote,
  citationIndex,
}: {
  message: ChatReportSnapshotMessage
  reported: boolean
  quote: string | null
  citationIndex: number | null
}) {
  const { t } = useTranslation('admin')
  const fromUser = message.sender === 'USER'
  return (
    <li
      className={cn(
        'rounded-xl border px-4 py-3',
        fromUser
          ? 'bg-sunken/40 border-border-subtle ml-10'
          : 'bg-paper border-border mr-10',
        reported && 'border-warning ring-warning/30 ring-2'
      )}
    >
      <p className="text-fg-muted mb-1 flex items-center justify-between gap-2 text-xs font-semibold">
        <span>
          {t(fromUser ? 'chatReports.user' : 'chatReports.ai')}
          {reported && ` · ${t('chatReports.reportedMessage')}`}
        </span>
        <span className="tabular-nums">
          {formatDateTime(message.createdAt)}
        </span>
      </p>
      <p className="text-fg-strong text-sm leading-6 whitespace-pre-line">
        {reported ? (
          <Highlighted text={message.content} quote={quote} />
        ) : (
          message.content
        )}
      </p>
      {!!message.citations?.length && (
        <ol className="mt-3 space-y-1 text-xs">
          {message.citations.map((c, index) => (
            <li
              key={index}
              className={cn(
                'text-fg-muted rounded px-1.5 py-1',
                reported &&
                  index === citationIndex &&
                  'bg-warning-soft text-fg-strong font-semibold'
              )}
            >
              [{index + 1}] {citationLabel(c)}
            </li>
          ))}
        </ol>
      )}
    </li>
  )
}

/** One report: what the user flagged, the conversation as it was, and the admin's decision. */
export function ChatReportDetail({
  id,
  onBack,
}: {
  id: string
  onBack: () => void
}) {
  const { t } = useTranslation(['admin', 'aiAssistant', 'common'])
  const user = useAuthStore((s) => s.user)
  const canManageKnowledge = hasAnyPermission(user, [
    Permission.KnowledgeManage,
  ])
  const formId = useId()
  const client = useQueryClient()
  const [reply, setReply] = useState('')
  const detail = useQuery({
    queryKey: chatReportsKeys.detail(id),
    queryFn: ({ signal }) => getChatReport(id, signal),
  })
  const resolve = useMutation({
    mutationFn: (status: 'CONFIRMED' | 'NOT_AN_ERROR') =>
      resolveChatReport(id, status, reply),
    onSuccess: (data) => {
      client.setQueryData(chatReportsKeys.detail(id), data)
      void client.invalidateQueries({
        queryKey: [...chatReportsKeys.all, 'list'],
      })
    },
  })

  const back = (
    <button
      type="button"
      onClick={onBack}
      className="text-fg-muted hover:text-accent-text mb-5 inline-flex items-center gap-2 text-sm"
    >
      <ArrowLeft size={16} aria-hidden="true" />
      {t('disputes.back')}
    </button>
  )
  if (!detail.data)
    return (
      <>
        {back}
        <div className="paper p-6">
          {detail.error ? (
            <LoadError error={detail.error} />
          ) : (
            <p role="status">{t('common:loading')}</p>
          )}
        </div>
      </>
    )

  const { report, snapshot, suggestedSource, adminReply } = detail.data
  const open = report.status === 'OPEN'
  const reportedMessage = snapshot.find((m) => m.id === report.messageId)
  const citation =
    report.citationIndex != null
      ? reportedMessage?.citations?.[report.citationIndex]
      : undefined
  const collectionTargets: { docNumber: string; article: string | null }[] = []
  if (citation?.docNumber?.trim()) {
    collectionTargets.push({
      docNumber: citation.docNumber.trim(),
      article: citation.article?.trim() || null,
    })
  } else {
    const seenDocs = new Map<string, string | null>()
    for (const item of reportedMessage?.citations ?? []) {
      const docNumber = item.docNumber?.trim()
      if (!docNumber) continue
      const article = item.article?.trim() || null
      if (!seenDocs.has(docNumber)) {
        seenDocs.set(docNumber, article)
      } else if (!seenDocs.get(docNumber) && article) {
        seenDocs.set(docNumber, article)
      }
    }
    for (const [docNumber, article] of seenDocs.entries()) {
      collectionTargets.push({ docNumber, article })
    }
  }
  const showCollectionJump =
    report.status === 'CONFIRMED' && canManageKnowledge
  const collectionJumpUrl = (target: {
    docNumber: string
    article: string | null
  }) =>
    `/knowledge/collection?q=${encodeURIComponent(target.docNumber)}&autoOpen=1${target.article ? `&article=${encodeURIComponent(target.article)}` : ''}&fromReport=${encodeURIComponent(report.id)}`
  const resolveError =
    resolve.error instanceof ApiError &&
    resolve.error.code === 'WORKFLOW_CHAT_REPORT_ALREADY_RESOLVED'
      ? t('chatReports.alreadyResolved')
      : resolve.error
        ? t('chatReports.resolveFailed')
        : null
  const facts: [string, string | null | undefined][] = [
    [t('chatReports.reason'), t(`aiAssistant:report.reasons.${report.reason}`)],
    [t('chatReports.created'), formatDateTime(report.createdAt)],
    [t('aiAssistant:report.note'), report.reasonNote],
    [
      t('aiAssistant:report.citation'),
      citation && `[${report.citationIndex! + 1}] ${citationLabel(citation)}`,
    ],
    [t('aiAssistant:report.quoted'), report.quotedText],
    [t('aiAssistant:report.source'), suggestedSource],
  ]

  return (
    <div className="mx-auto w-full max-w-[1440px] min-w-0">
      {back}
      <PageHeader
        title={t('chatReports.detailTitle')}
        help={t('chatReports.help')}
        badge={
          <StatusBadge
            showIndicator={false}
            variant="solid"
            status={{
              label: t(`chatReports.status.${report.status}`),
              tone: statusTone(report.status),
            }}
          />
        }
      />
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-6">
          <section className="paper p-5 md:p-6">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              {facts
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-fg-muted">{label}</dt>
                    <dd className="text-fg-strong mt-1 font-medium break-words whitespace-pre-line">
                      {value}
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
          <section className="paper p-5 md:p-6">
            <h2 className="mb-4 font-serif text-xl font-semibold">
              {t('chatReports.conversation')}
            </h2>
            <ol className="space-y-3">
              {snapshot.map((message) => (
                <SnapshotMessage
                  key={message.id}
                  message={message}
                  reported={message.id === report.messageId}
                  quote={report.quotedText}
                  citationIndex={report.citationIndex}
                />
              ))}
            </ol>
          </section>
        </div>

        <aside className="paper min-w-0 overflow-hidden xl:sticky xl:top-24">
          <div className="border-border-subtle bg-sunken/50 flex items-center gap-2 border-b p-5 md:px-6">
            <h2 className="font-serif text-xl font-semibold">
              {t('chatReports.decision')}
            </h2>
            <HelpTip label={t('chatReports.decision')}>
              {t('chatReports.decisionHelp')}
            </HelpTip>
          </div>
          {open ? (
            <div className="p-5 md:p-6">
              <label
                htmlFor={`${formId}-reply`}
                className="text-fg-strong mb-2 block text-sm font-semibold"
              >
                {t('chatReports.reply')}
              </label>
              <textarea
                id={`${formId}-reply`}
                rows={5}
                maxLength={2000}
                value={reply}
                disabled={resolve.isPending}
                onChange={(event) => setReply(event.target.value)}
                placeholder={t('chatReports.replyPlaceholder')}
                className="border-border-control rounded-control bg-paper text-fg-strong placeholder:text-fg-muted focus-visible:border-accent block w-full resize-none border px-3 py-3 text-sm focus-visible:outline-none"
              />
              {resolveError && (
                <p role="alert" className="text-danger mt-2 text-sm">
                  {resolveError}
                </p>
              )}
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {(['CONFIRMED', 'NOT_AN_ERROR'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    disabled={resolve.isPending}
                    aria-busy={
                      resolve.isPending && resolve.variables === status
                    }
                    onClick={() => resolve.mutate(status)}
                    className={cn(
                      'btn',
                      status === 'CONFIRMED' ? 'btn-primary' : 'btn-secondary'
                    )}
                  >
                    {resolve.isPending && resolve.variables === status ? (
                      <LoaderCircle
                        size={16}
                        aria-hidden="true"
                        className="animate-spin motion-reduce:animate-none"
                      />
                    ) : status === 'CONFIRMED' ? (
                      <CircleCheck size={16} aria-hidden="true" />
                    ) : (
                      <CircleX size={16} aria-hidden="true" />
                    )}
                    {t(`chatReports.resolveAs.${status}`)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <dl className="space-y-4 p-5 text-sm md:p-6">
              <div>
                <dt className="text-fg-muted">{t('chatReports.resolvedAt')}</dt>
                <dd className="text-fg-strong mt-1 font-medium">
                  {report.resolvedAt && formatDateTime(report.resolvedAt)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">{t('chatReports.reply')}</dt>
                <dd className="text-fg-strong mt-1 font-medium whitespace-pre-line">
                  {adminReply ?? t('chatReports.noReply')}
                </dd>
              </div>
            </dl>
            {showCollectionJump && (
              <div className="border-border-subtle space-y-2 border-t px-5 py-4 md:px-6">
                {collectionTargets.length > 0 ? (
                  collectionTargets.map((target) => (
                    <Link
                      key={target.docNumber}
                      to={collectionJumpUrl(target)}
                      className="btn btn-primary w-full justify-between no-underline"
                    >
                      <span className="truncate">
                        {collectionTargets.length > 1
                          ? t('chatReports.openDocInCollection', {
                              docNumber: target.docNumber,
                            })
                          : t('chatReports.openInCollection')}
                      </span>
                      <ArrowUpRight
                        size={16}
                        aria-hidden="true"
                        className="shrink-0"
                      />
                    </Link>
                  ))
                ) : (
                  <Link
                    to="/knowledge/collection"
                    className="btn btn-secondary w-full justify-between no-underline"
                  >
                    <span>{t('chatReports.openCollection')}</span>
                    <ArrowUpRight
                      size={16}
                      aria-hidden="true"
                      className="shrink-0"
                    />
                  </Link>
                )}
              </div>
            )}
          </>
          )}
        </aside>
      </div>
    </div>
  )
}
