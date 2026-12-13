import { useTranslation } from 'react-i18next'
import { ChevronDown, Eye, FileCheck2, FileText } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { ApplicationDetail } from '../types'
import { documentKey, formatDate } from '../utils/applications'
import { useFieldLabel } from '../hooks/useLabels'

interface ProfileTabProps {
  directOpen?: boolean
  showEligibilityThreshold?: boolean
  detail: ApplicationDetail
  /** Takes the document key (evidence id or code) */
  onOpenDocument: (key: string) => void
}

function Block({ title, children, collapsible = false, metadata }: { title: string; children: ReactNode; collapsible?: boolean; metadata?: ReactNode }) {
  if (collapsible) return (
    <details className="motion-details !m-0 border-t border-border-subtle !py-1">
      <summary className="!m-0 !flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 !rounded-md !border-0 !bg-transparent !px-1 !py-2 text-sm font-semibold !shadow-none !outline-none focus-visible:!ring-2 focus-visible:!ring-border-subtle [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">{title}</span>{metadata}<ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-muted" />
      </summary>
      <div className="pt-1">{children}</div>
    </details>
  )
  return (
    <section className="min-w-0">
      <h2 className="text-text-strong !mb-3 !font-sans !text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

/** Label/value rows; fields the applicant left empty are skipped */
function InfoRows({ rows, empty }: { rows: { label: string; value: string }[]; empty: string }) {
  const filled = rows.filter((row) => row.value.trim())
  if (filled.length === 0) return <p className="text-text-muted text-sm">{empty}</p>
  return (
    <dl className="divide-border divide-y">
      {filled.map(({ label, value }) => (
        <div key={label} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-3 py-2.5">
          <dt className="text-text-muted text-sm">{label}</dt>
          <dd className="text-text-strong min-w-0 text-sm break-words whitespace-pre-line">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function ProfileTab({ detail, onOpenDocument, directOpen = false, showEligibilityThreshold = true }: ProfileTabProps) {
  const { t } = useTranslation('admin')
  const fieldLabel = useFieldLabel()
  const cv = detail.documents.find((d) => d.code === 'CV')
  const submissions = detail.submissions ?? []
  const latest = submissions.at(-1)
  const birthDate = detail.birthDate && !Number.isNaN(Date.parse(detail.birthDate)) ? formatDate(detail.birthDate) : ''
  const role = [detail.jobTitle, detail.company].filter(Boolean).join(' · ')
  const meetsMinimum = detail.years >= detail.minYearsExperience
  const personalRows = [
    { label: t('detail.profile.dob'), value: birthDate },
    { label: t('detail.profile.location'), value: detail.location },
    { label: t('detail.profile.title'), value: role },
    { label: t('detail.profile.bio'), value: detail.bio },
    { label: t('detail.profile.highlights'), value: detail.highlights },
  ]

  return (
    <div className={cn(directOpen ? 'flex flex-col gap-0 [&>dl]:mb-3 [&>details>summary:focus:not(:focus-visible)]:!ring-0' : 'space-y-6')}>

      {directOpen ? (
        <dl className="divide-y divide-border-subtle text-sm">
          <div className="flex items-start justify-between gap-5 py-3">
            <dt className="text-text-muted">{t('detail.profile.years')}</dt>
            <dd className="min-w-0 text-right">
              <strong className="text-text-strong font-semibold tabular-nums">{t('detail.meta.years', { count: detail.years })}</strong>
              {showEligibilityThreshold && !meetsMinimum && <p className="mt-1 text-xs text-danger">{t('detail.profile.belowMinimum', { min: detail.minYearsExperience })}</p>}
            </dd>
          </div>
          {detail.fields.length > 0 && <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-start gap-5 py-3">
            <dt className="text-text-muted">{t('detail.profile.fields')}</dt>
            <dd className="min-w-0 text-right text-text-strong">{detail.fields.map((field) => fieldLabel(field)).join(' · ')}</dd>
          </div>}
        </dl>
      ) : <div className="grid gap-3 sm:grid-cols-2">
        <div className={cn('rounded-lg p-3', directOpen ? 'bg-surface-muted' : 'border-border border')}>
          <p className="text-text-muted text-xs">{t('detail.profile.years')}</p>
          <p className="text-text-strong mt-1 text-lg font-semibold tabular-nums">{t('detail.meta.years', { count: detail.years })}</p>
          {showEligibilityThreshold && <p className={cn('mt-0.5 text-xs', meetsMinimum ? 'text-success' : 'text-danger')}>
            {t(meetsMinimum ? 'detail.profile.aboveMinimum' : 'detail.profile.belowMinimum', { min: detail.minYearsExperience })}
          </p>}
        </div>
        <div className={cn('min-w-0 rounded-lg p-3', directOpen ? 'bg-surface-muted' : 'border-border border')}>
          <p className="text-text-muted text-xs">{t('detail.profile.fields')}</p>
          {detail.fields.length ? (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {detail.fields.map((f) => (
                <li key={f} className="bg-surface-muted text-text-strong max-w-full rounded-md px-2 py-1 text-xs leading-4 font-medium break-words">{fieldLabel(f)}</li>
              ))}
            </ul>
          ) : (
            <p className="text-text-muted mt-1 text-sm">—</p>
          )}
        </div>
      </div>}

      {!directOpen && <Block title={t('detail.profile.cv')}>
        {cv ? (
          <div className="border-border-subtle flex items-center gap-3 rounded-lg border px-3 py-3">
            <span aria-hidden="true" className="bg-accent-soft text-accent-text flex size-9 shrink-0 items-center justify-center rounded-lg"><FileText size={17} /></span>
            {directOpen ? (
              <button type="button" onClick={() => onOpenDocument(documentKey(cv))} title={cv.name} className="text-text-strong hover:text-accent-text min-w-0 flex-1 break-words rounded-sm text-left text-sm font-semibold !bg-transparent !border-0 !shadow-none !min-h-0 !p-0 focus-visible:outline-2 focus-visible:outline-border-subtle">{cv.name}</button>
            ) : <p className="text-text-strong min-w-0 flex-1 truncate text-sm font-medium" title={cv.name}>{cv.name}</p>}
            {!directOpen && <button type="button" onClick={() => onOpenDocument(documentKey(cv))} className="border-border text-text-strong hover:bg-surface-muted focus-visible:ring-[var(--ui-border-strong)] inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium focus-visible:ring-2 focus-visible:outline-none">
              <Eye size={14} aria-hidden="true" />
              {t('detail.documents.view')}
            </button>}
          </div>
        ) : (
          <p className="border-border text-text-muted rounded-md border border-dashed px-3 py-3 text-sm">{t('detail.profile.noCv')}</p>
        )}
      </Block>}

      {(!directOpen || personalRows.some((row) => row.value.trim())) && <Block title={t('detail.profile.personal')} collapsible={directOpen}>
        <InfoRows
          empty={t('detail.profile.noPersonal')}
          rows={personalRows}
        />
      </Block>}

      {/* Details above are the latest submission's snapshot; each submission keeps its own statements */}
      {latest && (
        <Block
          title={directOpen ? t('detail.submission.compactTitle') : t('detail.submission.title', { number: latest.number, date: formatDate(latest.submittedAt) })}
          collapsible={directOpen}
          metadata={directOpen ? <span className="shrink-0 text-xs font-normal tabular-nums text-text-muted">{formatDate(latest.submittedAt)}</span> : undefined}
        >
          {directOpen && <p className="!mb-2 text-xs text-text-muted">{t('detail.submission.version', { number: latest.number })}</p>}
          <ul className="divide-y divide-border-subtle">
            {latest.declarations.map((d) => (
              <li key={d.code} className="text-text flex gap-3 py-3 text-sm leading-relaxed">
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-success/10 text-success"><FileCheck2 size={14} aria-hidden="true" /></span>
                <span className="min-w-0 whitespace-pre-line [text-wrap:pretty]">{d.text}</span>
              </li>
            ))}
          </ul>
          {submissions.length > 1 && (
            <p className="text-text-muted mt-2 text-xs">
              {t('detail.submission.earlier', {
                dates: submissions.slice(0, -1).map((x) => formatDate(x.submittedAt)).join(', '),
              })}
            </p>
          )}
        </Block>
      )}
    </div>
  )
}
