import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronRight, CircleAlert, Eye, ExternalLink, FileText, Link2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { COMPETENCY_RESULTS } from '../constants'
import { useCompetencyLabel } from '../hooks/useLabels'
import { isComplete } from '../hooks/useQualificationReview'
import { documentKey } from '../utils/applications'
import type {
  ApplicationDocument,
  CompetencyAssessment,
  CompetencyCheck,
  CompetencyResult,
  CompetencySubmission,
  InformationRounds,
} from '../types'

interface CompetencyReviewProps {
  reviewer?: boolean
  assessments: CompetencyAssessment[]
  /** Files the reviewer may cite: eligibility documents and those added for the service */
  documents: ApplicationDocument[]
  /** Results of the previous decision (the expert has supplemented since) */
  previous: CompetencyCheck[]
  /** What the expert sent per competency: description and the files tied to it */
  submitted: CompetencySubmission[]
  rounds?: InformationRounds
  disabled: boolean
  onResult: (code: string, result: CompetencyResult) => void
  onNote: (code: string, note: string) => void
  onToggleEvidence: (code: string, evidenceId: string) => void
  /** Shows a file in the document viewer beside the form */
  onShowDocument: (key: string) => void
  /** Opens the conclusion dialog once every competency is complete */
  onConclude: () => void
  canConclude: boolean
  /** Why concluding is unavailable to this reviewer, shown above the button */
  lockedReason?: string
}

const resultStyle = {
  PASS: { Icon: Check, selected: 'border-success bg-success/10 text-success' },
  NEED_MORE_INFORMATION: { Icon: CircleAlert, selected: 'border-warning bg-warning/10 text-warning' },
  FAIL: { Icon: X, selected: 'border-danger bg-danger/10 text-danger' },
}

const ring = 'focus-visible:ring-accent/40 focus-visible:ring-2 focus-visible:outline-none'
const MAX_NOTE = 2000

/**
 * Gate 2 form, one competency at a time (U3): the competency list with progress and the conclusion button on
 * the left; on the right three steps — what the expert sent for this competency, the result with guidance on
 * when to choose each level, and the note for the expert. Pass or Fail must cite at least one file.
 */
export function CompetencyReview({
  reviewer = false,
  assessments,
  documents,
  previous,
  submitted,
  rounds,
  disabled,
  onResult,
  onNote,
  onToggleEvidence,
  onShowDocument,
  onConclude,
  canConclude,
  lockedReason,
}: CompetencyReviewProps) {
  const { t } = useTranslation(['admin', 'reviewer'])
  const label = useCompetencyLabel()
  const [activeCode, setActiveCode] = useState(() => assessments.find((a) => !isComplete(a))?.code)
  const heading = useRef<HTMLHeadingElement>(null)
  const current = Math.max(0, assessments.findIndex((a) => a.code === activeCode))
  const a = assessments[current]
  const completed = assessments.filter(isComplete).length
  const files = documents.filter((d) => d.evidenceId)

  if (!a) return null

  const sent = submitted.find((s) => s.code === a.code)
  const tiedIds = new Set(sent?.evidenceIds ?? [])
  // Files the expert tied to this competency come first; the rest of the record stays one click away (E8)
  const tied = files.filter((d) => tiedIds.has(d.evidenceId!))
  const others = files.filter((d) => !tiedIds.has(d.evidenceId!))
  const last = previous.find((c) => c.code === a.code)
  const lastRound = !!rounds && !rounds.canRequestMore
  // M4: on the last allowed round the reviewer passes or fails; a result already chosen stays visible
  const results = COMPETENCY_RESULTS.filter(
    (result) => result !== 'NEED_MORE_INFORMATION' || !lastRound || a.result === result
  )
  const citeRequired = !!a.result && a.result !== 'NEED_MORE_INFORMATION'
  const missingNote = !!a.result && !a.note.trim()
  const missingFile = citeRequired && a.evidenceIds.length === 0
  const moveTo = (code: string) => {
    setActiveCode(code)
    requestAnimationFrame(() => heading.current?.focus())
  }
  const status = (x: CompetencyAssessment) =>
    isComplete(x) && x.result
      ? t(`eligibility.results.${x.result}`)
      : x.result
        ? t('competency.incomplete')
        : t('reviewWorkspace.notAssessed')

  const fileRow = (d: ApplicationDocument) => {
    const id = d.evidenceId!
    const checked = a.evidenceIds.includes(id)
    const link = !!d.sourceUrl && /^https?:\/\//i.test(d.sourceUrl)
    return (
      <li key={id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 transition-colors', checked && 'bg-surface-muted')}>
        {link ? <Link2 size={15} aria-hidden="true" className="text-text-muted shrink-0" /> : <FileText size={15} aria-hidden="true" className="text-text-muted shrink-0" />}
        {reviewer ? (
          link ? <a href={d.sourceUrl!} target="_blank" rel="noopener noreferrer" title={d.name} className={cn('text-accent-text min-w-0 flex-1 truncate text-sm action-compact', ring)}>{d.name}</a>
          : <button type="button" onClick={() => onShowDocument(documentKey(d))} title={d.name} className={cn('text-accent-text min-w-0 flex-1 truncate text-left text-sm action-compact', ring)}>{d.name}</button>
        ) : (
        <span className="text-text-strong min-w-0 flex-1 truncate text-sm" title={d.name}>
          {d.name}
          {link && <span className="bg-surface-muted text-text-muted ml-2 rounded px-1.5 py-0.5 text-xs">{t('competency.linkLabel')}</span>}
        </span>
        )}
        {!reviewer && (link ? (
          <a href={d.sourceUrl!} target="_blank" rel="noopener noreferrer" className={cn('border-border text-text-strong hover:bg-surface-muted inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium', ring)}>
            <ExternalLink size={14} aria-hidden="true" />
            {t('competency.open')}
          </a>
        ) : (
          <button type="button" onClick={() => onShowDocument(documentKey(d))} className={cn('border-border text-text-strong hover:bg-surface-muted inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium', ring)}>
            <Eye size={14} aria-hidden="true" />
            {t('competency.open')}
          </button>
        ))}
        {/* Marks the file the result relies on; saved with the result */}
        <label className={cn('inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md px-2 text-sm transition-colors', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-surface-muted', checked ? 'font-medium text-accent-text' : 'text-text-muted')}>
          <input type="checkbox" className="app-custom-checkbox" checked={checked} disabled={disabled} aria-label={t('competency.selectNamedEvidence', { name: d.name })} onChange={() => onToggleEvidence(a.code, id)} />
          {checked ? t('competency.cited') : t('competency.cite')}
        </label>
      </li>
    )
  }

  return (
    <>
    <section aria-labelledby="competency-title" className="border-border bg-surface overflow-hidden rounded-2xl border">
      <header className="border-border border-b px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h2 id="competency-title" className="text-text-strong !font-sans !text-base font-semibold">{t(reviewer ? 'reviewer:gate2' : 'competency.title')}</h2>
            <HelpTip label={t(reviewer ? 'reviewer:gate2' : 'competency.title')}>{t(reviewer ? 'reviewer:gate2Intro' : 'competency.subtitle')}</HelpTip>
          </div>
          {reviewer && <span role="status" className="text-sm tabular-nums text-text-muted">{t('competency.graded', { done: completed, total: assessments.length })}</span>}
          {!!rounds?.used && (
            <span className="bg-surface-muted text-text-muted rounded px-1.5 py-0.5 text-xs tabular-nums">
              {t('rounds.label', { used: rounds.used, max: rounds.max })}
            </span>
          )}
        </div>
        {lastRound && (
          <p role="note" className="text-warning mt-2 flex items-center gap-1.5 text-sm">
            {t('rounds.last')}
            <HelpTip label={t('rounds.last')}>{t('rounds.lastHelp', { max: rounds?.max })}</HelpTip>
          </p>
        )}
        {reviewer && <progress value={completed} max={assessments.length} aria-label={t('reviewWorkspace.progress')} className="mt-3 block h-1 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-[var(--ui-surface-muted)] [&::-webkit-progress-value]:bg-[var(--ui-accent)] [&::-moz-progress-bar]:bg-[var(--ui-accent)]" />}
      </header>

      <div className={reviewer ? '' : 'lg:grid lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]'}>
        {/* Competencies with their state, progress and the conclusion */}
        <aside className={cn('border-border border-b', reviewer ? 'p-3' : 'lg:border-r lg:border-b-0')}>
          <nav aria-label={t('reviewWorkspace.criteriaNavigation')}>
            <ul className={reviewer ? 'grid grid-cols-2 gap-1' : undefined}>
              {assessments.map((x, index) => {
                const done = isComplete(x)
                const active = x.code === a.code
                const Icon = done ? (x.result === 'PASS' ? Check : x.result === 'FAIL' ? X : CircleAlert) : x.result ? CircleAlert : null
                const tone = done ? (x.result === 'PASS' ? 'text-success' : x.result === 'FAIL' ? 'text-danger' : 'text-warning') : x.result ? 'text-warning' : ''
                return (
                  <li key={x.code}>
                    <button type="button" aria-current={active ? 'step' : undefined} aria-controls="competency-editor" onClick={() => moveTo(x.code)} className={cn('relative flex min-h-14 w-full items-start gap-3 px-3 py-2.5 text-left duration-150 focus-visible:ring-inset', ring, reviewer && 'min-h-12 items-center rounded-lg', active ? reviewer ? 'bg-surface-muted text-accent-text' : 'bg-accent-soft text-accent-text' : 'data-row')}>
                      <span aria-hidden="true" className={cn('mt-px flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums', reviewer && active ? 'border-transparent bg-accent text-white' : Icon ? cn('border-current', tone) : active ? 'border-accent text-accent-text' : 'border-border-control text-text-muted')}>
                        {Icon ? <Icon size={13} strokeWidth={2.5} /> : index + 1}
                      </span>
                      <span className={cn('min-w-0', reviewer && 'flex-1')}>
                        <span title={label.name(x.code)} className={cn('text-text-strong block text-sm leading-5', reviewer && '[text-wrap:balance]', active && 'font-semibold', reviewer && active && '!text-accent-text')}>{reviewer ? label.shortName(x.code) : label.name(x.code)}</span>
                        {(!reviewer || x.result) && <span className={cn('mt-0.5 block text-xs', tone || 'text-text-muted')}>{status(x)}</span>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </nav>
          {!reviewer && <div className="border-border space-y-3 border-t p-4">
            <p role="status" className="text-text-strong text-sm font-medium tabular-nums">{t('competency.graded', { done: completed, total: assessments.length })}</p>
            <progress value={completed} max={assessments.length} aria-label={t('reviewWorkspace.progress')} className="block h-1 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-[var(--ui-surface-muted)] [&::-webkit-progress-value]:bg-[var(--ui-accent)] [&::-moz-progress-bar]:bg-[var(--ui-accent)]" />
            {lockedReason && <p className="text-warning text-sm">{lockedReason}</p>}
            {!reviewer && <button type="button" disabled={!canConclude} onClick={onConclude} className="btn btn-press btn-primary w-full">
              {t('competency.conclude')}
            </button>}
          </div>}
        </aside>

        <div>
          <div id="competency-editor" className={reviewer ? 'space-y-5 p-5' : 'space-y-6 p-4'}>
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-center gap-1.5">
                  <h3 ref={heading} tabIndex={-1} className="text-text-strong scroll-mt-24 text-base font-semibold outline-none">{label.name(a.code)}</h3>
                  <HelpTip label={label.name(a.code)}>
                    <p>{t(`competency.definitions.${a.code}` as 'competency.definitions.C1')}</p>
                    <p className="mt-2">{label.hint(a.code)}</p>
                  </HelpTip>
                </div>
                <span className="text-text-muted shrink-0 text-sm tabular-nums">{current + 1}/{assessments.length}</span>
              </div>
              {last && (
                <p className="text-text-muted mt-1 text-sm">
                  {t('competency.previous', { result: t(`eligibility.results.${last.result}`) })}
                  {last.note && ` · ${last.note}`}
                </p>
              )}
            </div>

            {/* Step 1: what the expert sent for this competency */}
            <section aria-labelledby="competency-step-evidence">
              <div className="flex items-center gap-1.5">
                <h4 id="competency-step-evidence" className="text-text-strong text-sm font-semibold">{t(reviewer ? 'competency.evidenceSection' : 'competency.steps.evidence')}</h4>
                <HelpTip label={t('competency.cite')}>{t('competency.citeHelp')}</HelpTip>
                {reviewer && <span className="ml-auto text-xs tabular-nums text-text-muted">{t('competency.citedCount', { count: a.evidenceIds.length })}</span>}
              </div>
              {(!reviewer || sent?.description) && <blockquote className="border-border text-text mt-2 border-l-2 pl-3 text-sm whitespace-pre-line">
                {sent?.description ?? <span className="text-text-muted">{t('competency.noDescription')}</span>}
              </blockquote>}
              {tied.length === 0 ? (
                <p className="border-border text-text-muted mt-3 rounded-md border border-dashed px-3 py-3 text-sm">{t('competency.noTiedFiles')}</p>
              ) : (
                <ul className={cn('divide-border mt-3 divide-y overflow-hidden rounded-md border', missingFile ? 'border-warning' : 'border-border')}>
                  {tied.map(fileRow)}
                </ul>
              )}
              {others.length > 0 && (
                <details className="group motion-details mt-3">
                  <summary className="text-text-strong hover:!bg-surface-muted !flex min-h-10 cursor-pointer list-none items-center gap-1.5 !rounded-lg !border-0 !bg-transparent !px-2 text-sm font-medium !shadow-none !outline-none [&::-webkit-details-marker]:hidden">
                    <ChevronRight size={15} aria-hidden="true" className="transition-transform group-open:rotate-90" />
                    {t('competency.otherFiles', { count: others.length })}
                  </summary>
                  <ul className="border-border divide-border mt-2 divide-y overflow-hidden rounded-md border">{others.map(fileRow)}</ul>
                </details>
              )}
              {missingFile && <p className="text-warning mt-1.5 text-xs">{t('competency.evidenceHint')}</p>}
            </section>

            {/* Step 2: the result, with guidance on when to choose each level (M2) */}
            <fieldset disabled={disabled}>
              <legend className="text-text-strong flex items-center gap-1.5 text-sm font-semibold">
                {t(reviewer ? 'reviewWorkspace.assessmentResult' : 'competency.steps.result')}
                <HelpTip label={t('competency.guideTitle')}>
                  <p className="font-semibold">{t('competency.guideTitle')}</p>
                  <dl className="mt-2 space-y-2">
                    {COMPETENCY_RESULTS.map((result) => (
                      <div key={result}>
                        <dt className="font-medium">{t(`eligibility.results.${result}`)}</dt>
                        <dd>{t(`competency.guide.${a.code}.${result}` as 'competency.guide.C1.PASS')}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-2">{t('competency.guideNote')}</p>
                </HelpTip>
              </legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {results.map((result) => {
                  const selected = a.result === result
                  const { Icon, selected: selectedStyle } = resultStyle[result]
                  return (
                    <label key={result} className={cn('flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm leading-5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40', disabled && 'cursor-not-allowed opacity-60', selected ? `${selectedStyle} font-semibold` : 'border-border text-text-strong hover:bg-surface-muted')}>
                      <input type="radio" name={`competency-${a.code}`} checked={selected} onChange={() => onResult(a.code, result)} className="sr-only" />
                      <Icon size={16} aria-hidden="true" className={selected ? undefined : 'text-text-muted'} />
                      {t(`eligibility.results.${result}`)}
                    </label>
                  )
                })}
              </div>
              {a.result && (
                <p className="text-text-muted mt-2 text-sm">
                  {t('competency.whenLabel', {
                    result: t(`eligibility.results.${a.result}`),
                    text: t(`competency.guide.${a.code}.${a.result}` as 'competency.guide.C1.PASS'),
                  })}
                </p>
              )}
            </fieldset>

            {/* Step 3: the note the expert reads */}
            <div>
              <label htmlFor={`note-${a.code}`} className="text-text-strong block text-sm font-semibold">{t(reviewer ? 'eligibility.noteRequired' : 'competency.steps.note')}<RequiredMark /></label>
              <textarea key={a.code} id={`note-${a.code}`} required disabled={disabled} rows={3} maxLength={MAX_NOTE} value={a.note} onChange={(e) => onNote(a.code, e.target.value)} placeholder={t('competency.notePlaceholder')} className={cn('bg-surface text-text placeholder:text-text-muted mt-1.5 min-h-24 w-full resize-y rounded-lg border px-3 py-3 text-sm leading-6 disabled:bg-surface-muted focus-visible:ring-border-subtle focus-visible:ring-2 focus-visible:outline-none', missingNote ? 'border-warning' : 'border-border')} />
              <div className="mt-1.5 flex items-start justify-between gap-3 text-xs leading-5">
                <span className={missingNote ? 'text-warning' : 'text-text-muted'}>
                  {missingNote ? t('reviewWorkspace.noteHint') : reviewer ? null : t('competency.citedCount', { count: a.evidenceIds.length })}
                </span>
                <span className="text-text-muted shrink-0 tabular-nums">{a.note.length}/{MAX_NOTE}</span>
              </div>
            </div>
          </div>

          <footer className="border-border flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5">
            <button type="button" disabled={current === 0} onClick={() => moveTo(assessments[current - 1].code)} className={cn('text-text-muted hover:text-text-strong flex min-h-11 items-center gap-2 rounded-md px-2 text-sm disabled:cursor-not-allowed disabled:opacity-40', ring)}><ArrowLeft size={16} aria-hidden="true" />{t('reviewWorkspace.previousCriterion')}</button>
            {current === assessments.length - 1 && canConclude && !reviewer ? (
              <button type="button" disabled={!canConclude} onClick={onConclude} className="btn btn-press btn-primary h-9 gap-1.5 px-3.5 text-sm">
                {t('competency.conclude')}
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            ) : (
              <button type="button" disabled={current === assessments.length - 1} onClick={() => moveTo(assessments[current + 1].code)} className={cn('text-text-strong hover:text-accent-text flex min-h-11 items-center gap-2 rounded-md px-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40', ring)}>{t('competency.nextCompetency')}<ArrowRight size={16} aria-hidden="true" /></button>
            )}
          </footer>
        </div>
      </div>
    </section>
    {reviewer && <section aria-label={t('eligibility.outcomeLabel')} className="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface px-5 py-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span aria-hidden="true" className={cn('grid size-10 shrink-0 place-items-center rounded-lg', canConclude ? 'bg-success/10 text-success' : 'bg-surface-muted text-text-muted')}>{canConclude ? <Check size={19} /> : <CircleAlert size={19} />}</span>
        <div className="min-w-0">
          <h3 className="!m-0 !font-sans !text-sm font-semibold text-text-strong">{t(canConclude ? 'eligibility.outcomeLabel' : 'eligibility.awaitingConclusion')}</h3>
          <p className="!mb-0 !mt-1 text-xs leading-relaxed text-text-muted">{lockedReason || t(canConclude ? 'eligibility.readyShort' : 'competency.graded', { done: completed, total: assessments.length })}</p>
        </div>
      </div>
      <button type="button" disabled={!canConclude} onClick={onConclude} className="btn btn-primary min-h-10 gap-2 text-sm">{t('eligibility.confirmConclusion')}<ArrowRight size={15} aria-hidden="true" /></button>
    </section>}
    </>
  )
}
