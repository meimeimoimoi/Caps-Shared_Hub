import { DraftUiError } from '@/features/drafting/utils/DraftUiError'
import { useDraftPresentation } from '@/features/drafting/hooks/useDraftPresentation'
import { useTranslation } from 'react-i18next'
import { useRef, useState } from 'react'
import {
  ChevronRight,
  CircleAlert,
  TriangleAlert,
  Scale,
  Calculator,
  Lightbulb,
} from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { draftApi } from '../api/draftApi'
import { useDraftAction } from '../hooks/useDrafting'
import { DraftButton, DraftError, DraftLink, ReadinessBadge } from './DraftUi'

import type { DraftIssue, DraftVersion } from '../types'

// Label and guidance per BE issue type (DraftIssueType in workflow)
const issueTypeKeys = {
  GROUNDING_ISSUE: ['issueGrounding', 'issueGroundingGuidance'],
  NUMERICAL_INTEGRITY: ['issueNumbers', 'draftVerifyAgainstInputs'],
  TEMPLATE_COMPLETENESS: ['issueTemplate', 'issueTemplateGuidance'],
  CITATION_TRACEABILITY: ['issueCitation', 'issueCitationGuidance'],
  EXPERT_REVIEW: ['issueExpert', 'issueExpertGuidance'],
} as const
const typeKeys = (issue: DraftIssue) =>
  issue.type && Object.hasOwn(issueTypeKeys, issue.type)
    ? issueTypeKeys[issue.type as keyof typeof issueTypeKeys]
    : undefined

// Only separate lists with known delimiters; preserve every reported value as text.
function issueMessageParts(message: string, type: DraftIssue['type']) {
  const separator = message.indexOf(':')
  if (separator < 0) return { description: message, items: [] as string[] }
  const tail = message.slice(separator + 1).trim()
  const delimiter =
    type === 'GROUNDING_ISSUE'
      ? ';'
      : type === 'NUMERICAL_INTEGRITY'
        ? ','
        : null
  if (!delimiter) return { description: message, items: [] as string[] }
  const items = tail
    .split(type === 'NUMERICAL_INTEGRITY' ? /,\s+/ : delimiter)
    .map((item) => item.trim())
    .filter(Boolean)
  if (items.length < 2) return { description: message, items: [] as string[] }
  return { description: message.slice(0, separator), items }
}

export function ReadinessPanel({
  draft,
  onCitation,
}: {
  draft: DraftVersion
  onCitation: (id: string) => void
}) {
  const display = useDraftPresentation()

  const { t } = useTranslation('drafting')

  const issueCopy = (value?: string) => {
    const text = display.demoCopy(value)
    if (display.language !== 'vi') return text
    return text
      .replace(/\s*\(input snapshot\)/gi, '')
      .replace(/\binput snapshot\b|\bsnapshot\b/gi, t('confirmedInput'))
  }

  const [selectedSeverity, setSelectedSeverity] = useState<
    'blocking' | 'warning' | null
  >(null)
  const [page, setPage] = useState(0)
  const selectedIssues = draft.assessment.issues.filter(
    (issue) => issue.severity === selectedSeverity
  )
  const pageSize = 5
  const totalPages = Math.ceil(selectedIssues.length / pageSize)
  const modalTitle = t(
    selectedSeverity === 'blocking'
      ? 'readinessNeedsFixing'
      : 'readinessNeedsChecking'
  )
  const key = useRef(crypto.randomUUID())
  const retry = useDraftAction((_: void, ctx) =>
    draftApi.assess(draft.id, key.current, ctx)
  )
  return (
    <section aria-labelledby="readiness-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="readiness-heading"
          className="text-fg-strong mr-auto font-sans text-lg leading-7 font-semibold"
        >
          {t('readiness')}
        </h2>
        <HelpTip label={t('readiness')}>
          {t('readinessIsNotExpertApproval')}
          {draft.assessment.assessedAt &&
            t('assessedTime', {
              time: display.timestamp(draft.assessment.assessedAt),
            })}
        </HelpTip>
        <ReadinessBadge assessment={draft.assessment} />
      </div>
      {draft.assessment.status === 'PENDING' && (
        <div
          role="status"
          className="rounded-control bg-warning-soft text-warning mt-4 p-4 text-sm"
        >
          {t(
            'assessmentIsPendingControlledActionsRemainUnavailableReturnLaterOrRefreshThisVersionToCheckItsStatus'
          )}
        </div>
      )}
      {draft.assessment.status === 'FAILED' && (
        <div className="mt-4 space-y-3">
          <DraftError error={new DraftUiError('assessmentFailed')} />
          <DraftButton
            secondary
            disabled={retry.isPending}
            onClick={() => retry.mutate(undefined)}
          >
            {t('retryAssessment')}
          </DraftButton>
          {retry.isError && <DraftError error={retry.error} />}
        </div>
      )}
      <dl className="divide-border mt-3 max-h-48 divide-y overflow-auto overscroll-auto">
        {draft.assessment.checks.map((check) => (
          <div key={check.label} className="py-2 text-sm">
            <dt className="font-medium">{issueCopy(check.label)}</dt>
            <dd className="text-fg-muted">{issueCopy(check.result)}</dd>
          </div>
        ))}
      </dl>
      {(['blocking', 'warning'] as const).map((severity) => {
        const issues = draft.assessment.issues.filter(
          (issue) => issue.severity === severity
        )
        if (!issues.length) return null
        return (
          <button
            key={severity}
            type="button"
            aria-haspopup="dialog"
            onClick={() => {
              setSelectedSeverity(severity)
              setPage(0)
            }}
            className="bg-sunken text-fg-strong hover:bg-accent-soft focus-visible:bg-accent-soft mt-3 flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium focus-visible:!outline-none"
          >
            <span
              className={
                severity === 'blocking' ? 'text-danger' : 'text-warning'
              }
              aria-hidden="true"
            >
              {severity === 'blocking' ? (
                <CircleAlert size={18} />
              ) : (
                <TriangleAlert size={18} />
              )}
            </span>
            <span>
              {t(
                severity === 'blocking'
                  ? 'readinessNeedsFixing'
                  : 'readinessNeedsChecking'
              )}
            </span>
            <span className="bg-accent-soft text-accent-text ml-auto min-w-7 rounded-md px-2 py-1 text-center text-xs font-semibold tabular-nums">
              {display.number(issues.length)}
            </span>
            <ChevronRight
              size={16}
              className="text-fg-muted shrink-0"
              aria-hidden="true"
            />
          </button>
        )
      })}
      {selectedSeverity && (
        <Modal
          size="lg"
          title={modalTitle}
          titleAddon={
            <HelpTip label={modalTitle}>
              {t(
                selectedSeverity === 'blocking'
                  ? 'readinessBlockingHelp'
                  : 'readinessWarningHelp'
              )}
            </HelpTip>
          }
          closeLabel={t('close')}
          onClose={() => setSelectedSeverity(null)}
          footer={
            totalPages > 1 ? (
              <nav
                aria-label={t('readinessIssuePages')}
                className="flex w-full items-center justify-between gap-3"
              >
                <DraftButton
                  secondary
                  disabled={page === 0}
                  onClick={() => setPage((value) => value - 1)}
                >
                  {t('readinessPrevious')}
                </DraftButton>
                <span className="text-fg-muted text-sm tabular-nums">
                  {t('readinessPage', { current: page + 1, total: totalPages })}
                </span>
                <DraftButton
                  secondary
                  disabled={page >= totalPages - 1}
                  onClick={() => setPage((value) => value + 1)}
                >
                  {t('readinessNext')}
                </DraftButton>
              </nav>
            ) : undefined
          }
        >
          <div
            key={page}
            className="mt-5"
            ref={(element) => {
              element?.parentElement?.scrollTo({ top: 0 })
            }}
          >
            <div className="mb-1 flex items-center justify-between gap-3">
              <span className="bg-accent-soft text-accent-text rounded-lg px-3 py-1.5 text-sm font-semibold">
                {t('readinessIssueTotal', { count: selectedIssues.length })}
              </span>
              <ReadinessBadge assessment={draft.assessment} />
            </div>
            {selectedIssues
              .slice(page * pageSize, (page + 1) * pageSize)
              .map((issue) => {
                const keys = typeKeys(issue)
                const message =
                  issue.id === 'unverified-numbers'
                    ? t('draftUnverifiedNumbers')
                    : issueCopy(issue.message)
                const { description, items } = issueMessageParts(
                  message,
                  issue.type
                )
                return (
                  <article
                    key={issue.id}
                    className="border-border text-fg border-b py-5 text-base leading-7 last:border-b-0"
                  >
                    <h3 className="text-fg-strong flex items-center gap-3 font-sans text-lg font-semibold">
                      <span
                        className="bg-accent-soft text-accent-text inline-flex size-10 shrink-0 items-center justify-center rounded-xl"
                        aria-hidden="true"
                      >
                        {issue.type === 'GROUNDING_ISSUE' ? (
                          <Scale size={20} />
                        ) : issue.type === 'NUMERICAL_INTEGRITY' ? (
                          <Calculator size={20} />
                        ) : (
                          <CircleAlert size={20} />
                        )}
                      </span>
                      {keys
                        ? t(keys[0])
                        : t(
                            issue.severity === 'blocking'
                              ? 'readinessNeedsFixing'
                              : 'readinessNeedsChecking'
                          )}
                    </h3>
                    <p className="mt-4 text-[15px] leading-7 [text-wrap:pretty] break-words whitespace-pre-wrap">
                      {description}
                    </p>
                    {items.length > 0 && (
                      <div className="mt-4">
                        <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                          <span>{t('readinessReportedItems')}</span>
                          <HelpTip label={t('readinessReportedItems')}>
                            {t('readinessReportedItemsHelp')}
                          </HelpTip>
                        </div>
                        <ul
                          className={
                            issue.type === 'NUMERICAL_INTEGRITY'
                              ? 'flex flex-wrap gap-2'
                              : 'space-y-2'
                          }
                        >
                          {items.map((item, index) => (
                            <li
                              key={index}
                              className="bg-accent-soft text-accent-text rounded-lg px-3 py-2 text-sm leading-6 font-medium break-words tabular-nums"
                            >
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="bg-sunken mt-5 rounded-xl p-4">
                      <h4 className="text-fg-strong mb-2 flex items-center gap-2 text-sm font-semibold">
                        <Lightbulb
                          size={17}
                          className="text-accent-text shrink-0"
                          aria-hidden="true"
                        />
                        {t('readinessSuggestedAction')}
                      </h4>
                      <p className="text-fg text-sm leading-6 break-words">
                        {issue.id === 'unverified-numbers'
                          ? t('draftVerifyAgainstInputs')
                          : keys
                            ? t(keys[1])
                            : issueCopy(issue.guidance)}
                      </p>
                    </div>
                    {issue.fieldId && (
                      <DraftLink
                        to={`/drafts/${draft.workspaceId}/input?fromVersion=${draft.id}&field=${issue.fieldId}`}
                      >
                        {t('reviseRelatedInput')}
                      </DraftLink>
                    )}
                    {issue.citationId && (
                      <button
                        type="button"
                        className="text-accent-text hover:bg-accent-soft mt-3 min-h-11 rounded-lg px-3 text-sm font-medium"
                        onClick={() => {
                          setSelectedSeverity(null)
                          onCitation(issue.citationId!)
                        }}
                      >
                        {t('inspectCitation')}
                      </button>
                    )}
                  </article>
                )
              })}
          </div>
        </Modal>
      )}
    </section>
  )
}
