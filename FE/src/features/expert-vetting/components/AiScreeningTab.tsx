import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Check,
  ChevronDown,
  Clock,
  Eye,
  FileText,
  RotateCcw,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useEvidenceGroupLabel, useFieldLabel } from '../hooks/useLabels'
import type {
  ApplicationDocument,
  ScreeningPoint,
  ScreeningRun,
  ScreeningRunStatus,
} from '../types'
import { documentKey, formatDateTime } from '../utils/applications'

interface AiScreeningTabProps {
  compact?: boolean
  screening: ScreeningRun
  documents: ApplicationDocument[]
  canResolve: boolean
  busy: boolean
  /** Resolves to false when saving failed, so the typed reason is kept */
  onResolveChecked: (pointId: string, reason: string) => Promise<boolean>
  onUseForSupplement: (point: ScreeningPoint) => Promise<unknown>
  onReopenPoint: (pointId: string) => Promise<unknown>
  onRetry: () => Promise<unknown>
  onAssignSupplementGroup: (
    evidenceId: string,
    groupCode: string | null
  ) => Promise<unknown>
  onOpenDocument: (key: string) => void
}

const runStatusTone: Record<ScreeningRunStatus, string> = {
  RUNNING: 'bg-accent/10 text-accent-text',
  COMPLETED: 'bg-success/10 text-success',
  FAILED: 'bg-danger/10 text-danger',
  SKIPPED: 'bg-surface-muted text-text-muted',
}

const extractionStatusKey = {
  PENDING: 'detail.aiScreening.extractionStatus.PENDING',
  PROCESSING: 'detail.aiScreening.extractionStatus.PROCESSING',
  EXTRACTED: 'detail.aiScreening.extractionStatus.EXTRACTED',
  UNREADABLE: 'detail.aiScreening.extractionStatus.UNREADABLE',
  FAILED: 'detail.aiScreening.extractionStatus.FAILED',
} as const

const docTypeKey = {
  CV: 'detail.aiScreening.docTypes.CV',
  TAX_CERTIFICATE: 'detail.aiScreening.docTypes.TAX_CERTIFICATE',
  TRAINING_CERTIFICATE: 'detail.aiScreening.docTypes.TRAINING_CERTIFICATE',
  OTHER: 'detail.aiScreening.docTypes.OTHER',
} as const

const isKnownKey = <T extends Record<string, string>>(
  map: T,
  key: string
): key is keyof T & string => Object.hasOwn(map, key)

const GROUP_OPTIONS = ['CV', 'EV-01', 'EV-02', 'EV-03', 'EV-04', 'EV-05'] as const

export function AiScreeningTab({
  screening,
  documents,
  canResolve,
  busy,
  onResolveChecked,
  onUseForSupplement,
  onReopenPoint,
  onRetry,
  onAssignSupplementGroup,
  onOpenDocument,
  compact = false,
}: AiScreeningTabProps) {
  const { t } = useTranslation('admin')
  const fieldLabel = useFieldLabel()
  const groupLabel = useEvidenceGroupLabel()
  const [checkingPointId, setCheckingPointId] = useState<string | null>(null)
  const [reasonDraft, setReasonDraft] = useState('')
  const [reasonError, setReasonError] = useState<string | null>(null)
  const [showResolved, setShowResolved] = useState(false)

  const totalPoints = screening.points.length
  const resolvedCount = screening.points.filter((p) => p.status !== 'OPEN').length
  const visiblePoints = compact
    ? [...screening.points.filter((point) => point.status === 'OPEN'), ...(showResolved ? screening.points.filter((point) => point.status !== 'OPEN') : [])]
    : screening.points

  const findDocKey = (evidenceId: string | null) => {
    if (!evidenceId) return null
    const doc = documents.find((d) => d.evidenceId === evidenceId)
    return doc ? documentKey(doc) : null
  }

  const startChecking = (pointId: string) => {
    setCheckingPointId(pointId)
    setReasonDraft('')
    setReasonError(null)
  }

  const submitChecked = async (pointId: string) => {
    const trimmed = reasonDraft.trim()
    if (!trimmed) {
      setReasonError(t('detail.aiScreening.reasonRequired'))
      return
    }
    setReasonError(null)
    if (!(await onResolveChecked(pointId, trimmed))) return
    setCheckingPointId(null)
    setReasonDraft('')
  }

  return (
    <div className={compact ? 'flex flex-col gap-4' : 'space-y-6'}>
      {compact && <header className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
        <div className="flex items-center gap-2"><h2 className="!m-0 !font-sans !text-base font-semibold">{t('detail.aiScreening.reviewFocus')}</h2><span className="rounded-md bg-accent-soft px-2 py-0.5 text-sm font-semibold tabular-nums text-accent-text">{screening.points.filter((point) => point.status === 'OPEN').length}</span><HelpTip label={t('detail.aiScreening.reviewFocus')}>{t('detail.aiScreening.help')}</HelpTip></div>
        <span className={cn('shrink-0 rounded-md px-2 py-1 text-xs', screening.status === 'FAILED' ? 'bg-surface-muted text-text-muted' : runStatusTone[screening.status])}>{t(screening.status === 'FAILED' ? 'detail.aiScreening.manualReview' : `detail.aiScreening.runStatus.${screening.status}`)}</span>
      </header>}
      {(!compact || (screening.canRetry && canResolve) || screening.status === 'RUNNING' || screening.status === 'SKIPPED') && <section className={compact ? '' : 'border-border border-b pb-4'}>
        <div className={compact ? '' : 'para-ai'}>
          <div className={cn('flex flex-wrap items-start justify-between gap-3', compact && '[&>div]:hidden')}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-fg-strong !font-sans text-base font-semibold">{t('detail.aiScreening.results')}</h2>
              <HelpTip label={t('detail.aiScreening.helpLabel')}>
                {t('detail.aiScreening.help')}
              </HelpTip>
              {!compact && <span className="badge-ai">{t('detail.aiScreening.suggestionBadge')}</span>}
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs font-medium',
                  runStatusTone[screening.status]
                )}
              >
                {t(`detail.aiScreening.runStatus.${screening.status}`)}
              </span>
            </div>
            {screening.canRetry && canResolve && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onRetry()}
                className="border-border-control text-text-strong action-hover inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
              >
                <RotateCcw size={13} aria-hidden="true" />
                {t('detail.aiScreening.retry')}
              </button>
            )}
          </div>

          {!compact && <details open className="motion-details mt-2">
          <summary className="!flex min-h-8 cursor-pointer list-none items-center gap-2 !border-0 !bg-transparent !p-0 text-xs text-text-muted !shadow-none !outline-none [&::-webkit-details-marker]:hidden">{t('detail.aiScreening.runDetails')}<ChevronDown size={14} aria-hidden="true" /></summary>
          <div className="text-fg-muted mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <span className="num">
              {t('detail.aiScreening.runMeta', {
                submission: screening.submissionNumber,
                run: screening.runNumber,
                time: formatDateTime(screening.startedAt),
              })}
            </span>
            {screening.completedAt && (
              <span className="num">
                {t('detail.aiScreening.finishedAt', {
                  time: formatDateTime(screening.completedAt),
                })}
              </span>
            )}
          </div>
          </details>}

          {screening.status === 'RUNNING' && (
            <p className="bg-surface-muted text-text mt-3 flex items-center gap-2 rounded-md px-3 py-2 text-xs">
              <Clock size={14} aria-hidden="true" className="shrink-0" />
              {t('detail.aiScreening.runningNotice')}
            </p>
          )}
          {screening.status === 'FAILED' && !compact && (
            <p className="border-danger/30 bg-danger/10 text-danger mt-3 flex items-center gap-2 rounded-md border px-3 py-2 text-xs">
              <TriangleAlert size={14} aria-hidden="true" className="shrink-0" />
              {t('detail.aiScreening.failedNotice')}
            </p>
          )}
          {screening.status === 'SKIPPED' && (
            <p className="bg-surface-muted text-text-muted mt-3 rounded-md px-3 py-2 text-xs">
              {t('detail.aiScreening.skippedNotice')}
            </p>
          )}

          {!compact && <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <span>
              {t('detail.aiScreening.checked', {
                count: screening.checkedFileCount,
              })}
            </span>
            {screening.openPointCount > 0 && (
              <span className="text-warning inline-flex items-center gap-1.5 font-medium">
                <TriangleAlert size={13} aria-hidden="true" />
                {t('detail.aiScreening.flags', {
                  count: screening.openPointCount,
                })}
              </span>
            )}
            <span className="text-fg-muted">
              {t('detail.aiScreening.reviewedCount', {
                done: resolvedCount,
                total: totalPoints,
              })}
            </span>
          </div>}
        </div>
      </section>}

      <section aria-label={compact ? t('detail.aiScreening.reviewFocus') : undefined} aria-labelledby={compact ? undefined : 'screening-points-heading'} className="space-y-3">
        {!compact && <div className="flex items-center gap-1.5">
          <h3 id="screening-points-heading" className="text-fg-strong text-sm font-semibold">
            {t('detail.aiScreening.pointsTitle')}
          </h3>
          <HelpTip label={t('detail.aiScreening.pointsTitle')}>
            {t('detail.aiScreening.pointsHelp')}
          </HelpTip>
        </div>}

        {screening.points.length === 0 ? (
          <p className="border-border text-text-muted rounded-lg border border-dashed px-4 py-4 text-sm">
            {t('detail.aiScreening.noPoints')}
          </p>
        ) : (
          <>
          {compact && screening.points.every((point) => point.status !== 'OPEN') && <p role="status" className="flex items-center gap-2 py-2 text-sm text-success"><Check size={16} aria-hidden="true" />{t('detail.aiScreening.noOpenPoints')}</p>}
          <ul className={compact ? '!m-0 flex list-none flex-col gap-3 !p-0' : 'divide-border divide-y'}>
            {visiblePoints.map((point) => {
              const docKey = findDocKey(point.evidenceId)
              const isOpen = point.status === 'OPEN'
              const isEditingReason = checkingPointId === point.id

              return (
                <li
                  key={point.id}
                  className={cn(
                    compact ? 'flex flex-col rounded-2xl border border-border-subtle p-4 [&>div]:order-3 [&>div]:!pl-0 [&>div]:!ml-0' : 'py-4',
                    isOpen
                      ? 'text-text-strong'
                      : 'text-text-muted'
                  )}
                >
                  {compact && <div className="!order-0 flex flex-wrap items-start justify-between gap-2"><h3 className="!m-0 min-w-0 flex-1 !font-sans !text-sm font-semibold leading-relaxed text-text-strong">{point.code === 'SYS_AI_SCREENING_FAILED' ? t('detail.aiScreening.manualTitle') : point.code === 'SYS_UNREADABLE_OR_SCAN' ? t('detail.aiScreening.inspectOriginal') : point.title}</h3>{!isOpen && <span className="inline-flex items-center gap-1 text-xs text-success"><Check size={14} aria-hidden="true" />{t(`detail.aiScreening.pointStatus.${point.status}`)}</span>}</div>}
                  <div className={cn('flex flex-wrap items-center justify-between gap-2', compact && '!order-2 mt-2', compact && !docKey && 'hidden')}>
                    <div className={cn('flex flex-wrap items-center gap-2', compact && 'hidden')}>
                      {!compact && <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-xs font-semibold',
                          point.source === 'AI'
                            ? 'badge-ai'
                            : 'bg-surface-muted text-text-strong'
                        )}
                      >
                        {t(`detail.aiScreening.source.${point.source}`)}
                      </span>}
                      {!compact && point.evidenceCode && groupLabel(point.evidenceCode) && (
                        <span className="bg-surface-muted text-text-muted rounded px-1.5 py-0.5 text-xs font-medium">
                          {groupLabel(point.evidenceCode)}
                        </span>
                      )}
                      {!compact && point.targetCriterion &&
                        point.targetCriterion !== point.evidenceCode && (
                          <span className="bg-surface-muted text-text-muted rounded px-1.5 py-0.5 text-xs font-medium">
                            {groupLabel(point.targetCriterion)}
                          </span>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                      {docKey && (
                        <button
                          type="button"
                          onClick={() => onOpenDocument(docKey)}
                          className="text-text-muted action-hover inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent"
                        >
                          <Eye size={13} aria-hidden="true" />
                          {compact ? documents.find((file) => documentKey(file) === docKey)?.name ?? t('detail.documents.view') : t('detail.documents.view')}
                        </button>
                      )}
                      {!compact && <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-xs font-medium',
                          isOpen
                            ? 'bg-warning/15 text-warning'
                            : 'bg-success/10 text-success'
                        )}
                      >
                        {t(`detail.aiScreening.pointStatus.${point.status}`)}
                      </span>}
                    </div>
                  </div>

                  {!compact && <p className="text-text-strong mt-2 flex items-center gap-2 text-sm font-semibold">
                    {isOpen ? (
                      <TriangleAlert
                        size={15}
                        aria-hidden="true"
                        className="text-warning shrink-0"
                      />
                    ) : (
                      <Check
                        size={15}
                        aria-hidden="true"
                        className="text-success shrink-0"
                      />
                    )}
                    {point.title}
                  </p>}
                  <p className={compact ? 'order-1 !mt-2 !mb-0 text-sm leading-relaxed text-text-muted [text-wrap:pretty]' : 'text-text mt-1 pl-6 text-sm leading-6'}>
                    {compact && point.code === 'SYS_AI_SCREENING_FAILED' ? t('detail.aiScreening.manualBody') : point.detail}
                  </p>

                  {point.code === 'SYS_UNCLASSIFIED_SUPPLEMENT' &&
                    point.evidenceId &&
                    canResolve &&
                    isOpen && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 pl-6">
                        <label className="text-text-muted text-xs font-medium">
                          {t('detail.aiScreening.assignGroupLabel')}
                          <select
                            defaultValue=""
                            disabled={busy}
                            onChange={(e) => {
                              const value = e.target.value
                              if (value)
                                void onAssignSupplementGroup(
                                  point.evidenceId!,
                                  value
                                )
                            }}
                            className="border-border-control bg-paper text-text-strong ml-2 rounded-md border px-2 py-1 text-xs focus-visible:ring-accent/40 focus-visible:ring-2 focus-visible:outline-none"
                          >
                            <option value="">
                              {t('detail.aiScreening.chooseGroup')}
                            </option>
                            {GROUP_OPTIONS.map((code) => (
                              <option key={code} value={code}>
                                {groupLabel(code)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}

                  {!isOpen && point.resolutionReason && (
                    <div className={compact ? 'mt-3 border-t border-border-subtle pt-3 text-sm leading-relaxed' : 'bg-surface-muted mt-3 ml-6 rounded-md px-3 py-2 text-xs leading-5'}>
                      <span className={compact ? 'mb-1 block text-xs font-medium text-text-muted' : 'text-text-strong font-medium'}>
                        {t('detail.aiScreening.resolutionReason')}:{' '}
                      </span>
                      <span className="text-text whitespace-pre-line">
                        {point.resolutionReason}
                      </span>
                    </div>
                  )}

                  {canResolve && isOpen && !isEditingReason && (
                    <div className="mt-3 flex flex-wrap gap-2 pl-6">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => startChecking(point.id)}
                        className="bg-surface-muted text-text-strong action-hover inline-flex min-h-9 items-center rounded-md px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
                      >
                        {t('detail.aiScreening.markChecked')}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onUseForSupplement(point)}
                        className="text-accent-text action-hover inline-flex min-h-9 items-center rounded-md px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
                      >
                        {t('detail.aiScreening.useForSupplement')}
                      </button>
                    </div>
                  )}

                  {canResolve && isOpen && isEditingReason && (
                    <div className="mt-3 space-y-2 pl-6">
                      <label className="text-text-strong block text-xs font-medium">
                        <span>{t('detail.aiScreening.reasonLabel')}<RequiredMark /></span>
                        <textarea
                          autoFocus
                          required
                          aria-invalid={!!reasonError}
                          rows={2}
                          maxLength={1000}
                          value={reasonDraft}
                          onChange={(e) => setReasonDraft(e.target.value)}
                          placeholder={t('detail.aiScreening.reasonPlaceholder')}
                          className="border-border-control bg-paper text-text mt-1 block w-full resize-y rounded-md border px-3 py-2 text-sm focus-visible:ring-accent/40 focus-visible:ring-2 focus-visible:outline-none"
                        />
                      </label>
                      {reasonError && (
                        <p role="alert" className="text-danger text-xs">{reasonError}</p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void submitChecked(point.id)}
                          className="bg-accent text-paper hover:bg-accent-hover inline-flex min-h-8 items-center rounded-md px-3 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2 disabled:opacity-40"
                        >
                          {t('detail.aiScreening.confirmChecked')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setCheckingPointId(null)}
                          className="text-text-muted hover:bg-surface-muted hover:text-text-strong inline-flex min-h-8 items-center rounded-md px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40"
                        >
                          {t('detail.aiScreening.cancelAction')}
                        </button>
                      </div>
                    </div>
                  )}

                  {canResolve && !isOpen && (
                    <div className="mt-3 pl-6">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onReopenPoint(point.id)}
                        className="text-text-muted hover:text-text-strong inline-flex min-h-6 items-center gap-1 text-xs underline underline-offset-4"
                      >
                        <Undo2 size={12} aria-hidden="true" />
                        {t('detail.aiScreening.reopenPoint')}
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          </>
        )}
        {compact && resolvedCount > 0 && <button type="button" onClick={() => setShowResolved((value) => !value)} aria-expanded={showResolved} className="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-2 text-sm text-text-muted hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-border-subtle">{t('detail.aiScreening.resolvedToggle', { count: resolvedCount })}<ChevronDown size={16} aria-hidden="true" className={showResolved ? 'rotate-180' : ''} /></button>}
      </section>

      <details open={!compact || undefined} className="motion-details !m-0 !pb-0 border-t border-border-subtle pt-2">
        <summary className="!m-0 !flex min-h-10 cursor-pointer list-none items-center gap-1.5 !border-0 !bg-transparent !p-0 !shadow-none !outline-none [&::-webkit-details-marker]:hidden">
          <h3 id="extracted-facts-heading" className="!m-0 text-fg-strong !font-sans !text-sm font-semibold">
            {t('detail.aiScreening.extractedTitle')}
          </h3>
          <HelpTip label={t('detail.aiScreening.extractedTitle')}>
            {t('detail.aiScreening.extractedHelp')}
          </HelpTip>
          <ChevronDown size={16} aria-hidden="true" className="ml-auto text-text-muted" />
        </summary>
        <div className="pt-3">
        {screening.extractions.length === 0 ? (
          <p className="border-border text-text-muted rounded-lg border border-dashed px-4 py-4 text-sm">
            {t('detail.aiScreening.noExtractions')}
          </p>
        ) : (
          <div className="space-y-3">
            {screening.extractions.map((ext) => {
              const docKey = findDocKey(ext.evidenceId)
              return (
                <article
                  key={ext.evidenceId}
                  className="border-border bg-surface rounded-2xl border p-4 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText
                        size={15}
                        aria-hidden="true"
                        className="text-text-muted shrink-0"
                      />
                      <span className="bg-surface-muted text-text-strong rounded px-1.5 py-0.5 text-xs font-medium">
                        {groupLabel(ext.evidenceCode)}
                      </span>
                      {ext.assignedGroup && (
                        <span className="bg-accent/10 text-accent-text rounded px-1.5 py-0.5 text-xs font-medium">
                          → {groupLabel(ext.assignedGroup)}
                        </span>
                      )}
                      <span className="text-text-strong truncate font-medium">
                        {ext.fileName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {docKey && (
                        <button
                          type="button"
                          onClick={() => onOpenDocument(docKey)}
                          className="text-text-strong min-h-6 text-xs underline underline-offset-4"
                        >
                          {t('detail.documents.view')}
                        </button>
                      )}
                      <span className="bg-surface-muted text-text-muted rounded-full px-2 py-0.5 text-xs font-medium">
                        {isKnownKey(extractionStatusKey, ext.extractionStatus)
                          ? t(extractionStatusKey[ext.extractionStatus])
                          : ext.extractionStatus}
                      </span>
                    </div>
                  </div>

                  {ext.isUnreadable && (
                    <p className="text-warning mt-2 text-xs">
                      {t('detail.aiScreening.unreadableDetail')}
                    </p>
                  )}

                  {ext.extractionStatus === 'EXTRACTED' && (
                    <dl className="divide-border-subtle mt-3 divide-y text-xs">
                      <div className="grid grid-cols-[130px_1fr] gap-3 py-1.5">
                        <dt className="text-fg-muted">
                          {t('detail.aiScreening.fieldFullName')}
                        </dt>
                        <dd className="text-text-strong">
                          {ext.fullName || '—'}
                        </dd>
                      </div>
                      <div className="grid grid-cols-[130px_1fr] gap-3 py-1.5">
                        <dt className="text-fg-muted">
                          {t('detail.aiScreening.fieldDocType')}
                        </dt>
                        <dd className="text-text-strong">
                          {ext.documentType
                            ? isKnownKey(docTypeKey, ext.documentType)
                              ? t(docTypeKey[ext.documentType])
                              : ext.documentType
                            : '—'}
                        </dd>
                      </div>
                      {ext.derivedTaxYears != null && (
                        <div className="grid grid-cols-[130px_1fr] gap-3 py-1.5">
                          <dt className="text-fg-muted">
                            {t('detail.aiScreening.fieldDerivedYears')}
                          </dt>
                          <dd className="text-text-strong num font-medium">
                            {t('detail.meta.years', {
                              count: ext.derivedTaxYears,
                            })}
                          </dd>
                        </div>
                      )}
                      <div className="grid grid-cols-[130px_1fr] gap-3 py-1.5">
                        <dt className="text-fg-muted">
                          {t('detail.aiScreening.fieldDomains')}
                        </dt>
                        <dd className="text-text-strong">
                          {ext.fieldCodes.length
                            ? ext.fieldCodes.map(fieldLabel).join(', ')
                            : '—'}
                        </dd>
                      </div>
                      <div className="grid grid-cols-[130px_1fr] gap-3 py-1.5">
                        <dt className="text-fg-muted">
                          {t('detail.aiScreening.fieldMilestones')}
                        </dt>
                        <dd className="text-text-strong">
                          {ext.workMilestones.length ? (
                            <ul className="space-y-1">
                              {ext.workMilestones.map((m, idx) => (
                                <li key={idx}>
                                  {[m.role, m.company].filter(Boolean).join(' · ') || '—'}{' '}
                                  <span className="text-fg-muted num">
                                    (
                                    {m.startMonth ? `${m.startMonth}/` : ''}
                                    {m.startYear ?? '?'} –{' '}
                                    {m.isCurrent
                                      ? t('detail.aiScreening.presentPeriod')
                                      : `${m.endMonth ? `${m.endMonth}/` : ''}${m.endYear ?? '?'}`}
                                    )
                                  </span>
                                  {m.isTaxAccounting && (
                                    <span className="bg-success/10 text-success ml-1.5 rounded px-1.5 py-0.5 text-[11px]">
                                      {t('detail.aiScreening.taxRelated')}
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            '—'
                          )}
                        </dd>
                      </div>
                      <div className="grid grid-cols-[130px_1fr] gap-3 py-1.5">
                        <dt className="text-fg-muted">
                          {t('detail.aiScreening.fieldCertificates')}
                        </dt>
                        <dd className="text-text-strong">
                          {ext.certificates.length ? (
                            <ul className="space-y-1">
                              {ext.certificates.map((c, idx) => (
                                <li key={idx}>
                                  <span className="font-medium">
                                    {c.name || '—'}
                                  </span>
                                  {c.issuer && ` · ${c.issuer}`}
                                  {(c.issuedDate || c.expiryDate) && (
                                    <span className="text-fg-muted num ml-1">
                                      ({c.issuedDate ?? '?'} →{' '}
                                      {c.expiryDate ?? '—'})
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            '—'
                          )}
                        </dd>
                      </div>
                    </dl>
                  )}
                </article>
              )
            })}
          </div>
        )}
        </div>
      </details>
    </div>
  )
}
