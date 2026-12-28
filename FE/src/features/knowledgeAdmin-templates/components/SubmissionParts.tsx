import type { ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import { cn } from '@/lib/utils'
import type { ManagedTemplateVersion } from '../types'

/** What one submission carries; the server refuses to submit or approve while a part is missing (TemplateVersion.Submit). */
export function submissionParts(version: ManagedTemplateVersion) {
  const p = version.proposal
  return {
    file: !!version.hasFile,
    fields: version.fields.length > 0,
    expertFields: !!p?.expertFields.length,
    papers:
      p?.requiresChecklist === false ||
      (p?.requiresChecklist === true &&
        !!p.items?.some((x) => x.level === 'REQUIRED')),
  }
}

/** The four parts a version is sent and approved with, so nobody reads the submission as fields and papers only. */
export function SubmissionParts({
  version,
  title,
  action,
}: {
  version: ManagedTemplateVersion
  title: string
  action?: ReactNode
}) {
  const { t } = useTranslation('admin')
  const fieldLabel = useFieldLabel()
  const p = version.proposal
  const ok = submissionParts(version)
  const groups = new Set(version.fields.map((f) => f.group)).size
  const items = p?.items ?? []
  const rows = [
    {
      key: 'file',
      detail: t(
        ok.file
          ? 'templateApproval.parts.fileOk'
          : 'templateApproval.parts.fileMissing'
      ),
    },
    {
      key: 'fields',
      detail: t('templateApproval.parts.fieldsCount', {
        count: version.fields.length,
        groups,
      }),
    },
    {
      key: 'expertFields',
      detail: ok.expertFields
        ? p!.expertFields.map(fieldLabel).join(' · ')
        : t('templateApproval.parts.expertFieldsMissing'),
    },
    {
      key: 'papers',
      detail:
        p?.requiresChecklist == null
          ? t('templateApproval.unknown')
          : !p.requiresChecklist
            ? t('templateApproval.no')
            : ok.papers
              ? t('templateApproval.parts.papersCount', {
                  count: items.length,
                  required: items.filter((x) => x.level === 'REQUIRED').length,
                })
              : t('templateApproval.parts.papersNoRequired'),
    },
  ] as const
  return (
    <section className="paper mt-6 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-h2">{title}</h2>
        {action}
      </div>
      <ul className="divide-border-subtle mt-3 divide-y">
        {rows.map(({ key, detail }, i) => (
          <li
            key={key}
            className="grid grid-cols-[1.5rem_minmax(10rem,1fr)_minmax(0,2fr)] items-center gap-3 py-3"
          >
            <span
              className={cn(
                'grid size-6 place-items-center rounded-full',
                ok[key]
                  ? 'bg-success-soft text-success'
                  : 'bg-danger-soft text-danger'
              )}
            >
              {ok[key] ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <X size={14} aria-hidden="true" />
              )}
              <span className="sr-only">
                {t(
                  ok[key]
                    ? 'templateApproval.parts.ready'
                    : 'templateApproval.parts.missingOne'
                )}
              </span>
            </span>
            <span className="font-semibold">
              {i + 1}. {t(`templateApproval.parts.${key}`)}
            </span>
            <span className={cn('break-words', !ok[key] && 'text-danger')}>
              {detail}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
