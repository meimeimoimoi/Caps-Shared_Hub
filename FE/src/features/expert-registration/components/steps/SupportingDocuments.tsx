import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Modal } from '@/components/ui/feedback/modal'
import type { Declaration } from '../../api/applicationApi'
import { DocumentText, PrintDocument } from '../DocumentText'
import { Trans, useTranslation } from 'react-i18next'
import {
  Check,
  Loader2,
  CircleCheck,
  ShieldCheck,
  ArrowUpRight,
  LockKeyhole,
} from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useFormatters } from '@/hooks/useFormatters'
import { criteria, criterionKey, DECLARED_CRITERIA } from '../../constants'
import { evidenceCode } from '../../api/applicationApi'
import { FileUploader } from '../FileUploader'
import type { EvidenceFile, UploadQuota } from '../../types'

/** Plain-language meaning of each evidence group (EV-01…EV-05, business overview) */
const CRITERION_HELP = {
  'criteria.legal': 'criteriaHelp.legal',
  'criteria.qualifications': 'criteriaHelp.qualifications',
  'criteria.development': 'criteriaHelp.development',
  'criteria.ethics': 'criteriaHelp.ethics',
  'criteria.confidentiality': 'criteriaHelp.confidentiality',
} as const

export interface SupportingDocumentsProps {
  heading: ReactNode
  /** Server codes of the groups that must hold a file or link before submitting (e.g. EV-01) */
  requiredEvidence: string[]
  /** Supplementing: the groups the reviewer asked for, with their note; every other group is locked */
  requested?: Record<string, string>
  declarations: Declaration[]
  agreed: string[]
  onAgreedChange: (code: string, value: boolean) => void
  activeCriterion: string
  formErrors: Record<string, string>
  files: Record<string, EvidenceFile[]>
  uploadQuota?: UploadQuota
  onCriterionSelect: (criterion: string) => void
  onFilesSelected: (criterion: string, files: FileList | null) => void
  onRemoveFile: (criterion: string, index: number) => void
  /** Replaces the file uploader of EV-01: identity images go to their own store */
  identityPanel?: ReactNode
}

export function SupportingDocuments({
  heading,
  requiredEvidence,
  requested,
  declarations,
  agreed,
  onAgreedChange,
  activeCriterion,
  formErrors,
  files,
  uploadQuota,
  onCriterionSelect,
  onFilesSelected,
  onRemoveFile,
  identityPanel,
}: SupportingDocumentsProps) {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()
  const [showCommitment, setShowCommitment] = useState(false)
  const openCommitment = () => setShowCommitment(true)
  const conduct = declarations.find((d) => d.code === 'PROFESSIONAL_CONDUCT')
  const sections = conduct?.text.split(/\r?\n\r?\n/) ?? []
  const grouped = sections.length === 2
  const printText = grouped
    ? [
        t('criteria.ethics'),
        sections[0],
        '',
        t('criteria.confidentiality'),
        sections[1],
      ].join('\n')
    : (conduct?.text ?? '')
  const conductAgreed = !!conduct && agreed.includes(conduct.code)
  const documentCriteria = criteria.filter(
    (c) => !DECLARED_CRITERIA.includes(evidenceCode(c))
  )
  const selectedCriterion = documentCriteria.includes(activeCriterion)
    ? activeCriterion
    : documentCriteria[0]!
  const key = criterionKey(selectedCriterion)
  const showIdentity =
    !!identityPanel && evidenceCode(selectedCriterion) === 'EV-01'
  const compactPanel = showIdentity || !!files[selectedCriterion]?.length
  const title = key ? t(key) : selectedCriterion
  const helpKey = key ? CRITERION_HELP[key] : undefined
  const requiredGroups = criteria.filter((c) =>
    requiredEvidence.includes(evidenceCode(c))
  )
  // The shared commitment is one requirement on screen, though it covers two groups
  const completedGroups =
    requiredGroups.filter((c) => files[c]?.some((f) => !f.uploading)).length +
    (conductAgreed ? 1 : 0)
  const requiredTotal = requiredGroups.length + 1
  const isRequired = (criterion: string) =>
    requiredEvidence.includes(evidenceCode(criterion))
  // Ethics and confidentiality share one commitment accepted through the modal
  const isDeclared = (criterion: string) =>
    DECLARED_CRITERIA.includes(evidenceCode(criterion))
  const isLocked = (criterion: string) =>
    !!requested && !(criterion in requested)

  const root = useRef<HTMLDivElement>(null)
  const scrollSnapshot = useRef<
    { element: Element; top: number; left: number }[]
  >([])
  const selectCriterion = (criterion: string) => {
    if (criterion === selectedCriterion) return
    // Preserve every scrolling ancestor, including the document, before changing panel content.
    const elements = new Set<Element>()
    if (document.scrollingElement) elements.add(document.scrollingElement)
    for (
      let element: HTMLElement | null = root.current;
      element;
      element = element.parentElement
    ) {
      if (element.scrollHeight > element.clientHeight) elements.add(element)
    }
    scrollSnapshot.current = [...elements].map((element) => ({
      element,
      top: element.scrollTop,
      left: element.scrollLeft,
    }))
    onCriterionSelect(criterion)
  }
  useLayoutEffect(() => {
    for (const { element, top, left } of scrollSnapshot.current) {
      element.scrollTop = top
      element.scrollLeft = left
    }
    scrollSnapshot.current = []
  }, [selectedCriterion])

  return (
    <div ref={root} className="expert-pro-documents">
      {heading && (
        <div className="expert-documents-heading expert-registration-title-row">
          {heading}
          <HelpTip
            className="expert-registration-title-help"
            label={t('helpFor', { label: t('documents.sectionTitle') })}
          >
            {t('documents.lead')}
          </HelpTip>
        </div>
      )}

      <div className="expert-evidence-progress">
        <p className="expert-doc-nav-summary" role="status">
          {t('documents.groupsDone', {
            done: format.number(completedGroups),
            total: format.number(requiredTotal),
          })}
        </p>
        <progress
          className="expert-doc-nav-progress"
          value={completedGroups}
          max={requiredTotal}
          aria-label={t('documents.categories')}
        />
      </div>
      <div className="expert-pro-tabs-container">
        {/* Group navigation: one panel, a status mark and file count per group */}
        <nav className="expert-doc-nav" aria-label={t('documents.categories')}>
          <div
            className="expert-pro-tab-list"
            role="tablist"
            aria-label={t('documents.categories')}
          >
            {documentCriteria.map((c) => {
              const count = files[c]?.filter((f) => !f.uploading).length ?? 0
              const uploading = files[c]?.some((f) => f.uploading)
              const done = isDeclared(c) ? conductAgreed : count > 0
              const optional = !isRequired(c) && !isDeclared(c)
              return (
                <button
                  type="button"
                  key={c}
                  role="tab"
                  id={`evidence-tab-${criteria.indexOf(c)}`}
                  aria-controls="evidence-panel"
                  aria-selected={selectedCriterion === c}
                  tabIndex={selectedCriterion === c ? 0 : -1}
                  onKeyDown={(event) => {
                    const index = documentCriteria.indexOf(c)
                    const next =
                      event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? documentCriteria.length - 1
                          : ['ArrowRight', 'ArrowDown'].includes(event.key)
                            ? (index + 1) % documentCriteria.length
                            : ['ArrowLeft', 'ArrowUp'].includes(event.key)
                              ? (index - 1 + documentCriteria.length) %
                                documentCriteria.length
                              : null
                    if (next === null) return
                    event.preventDefault()
                    const criterion = documentCriteria[next]!
                    selectCriterion(criterion)
                    document
                      .getElementById(
                        `evidence-tab-${criteria.indexOf(criterion)}`
                      )
                      ?.focus({ preventScroll: true })
                  }}
                  className="expert-pro-tab"
                  data-has-files={done || undefined}
                  data-optional={optional || undefined}
                  aria-invalid={
                    !!formErrors[c] || (isDeclared(c) && !!formErrors.conduct)
                  }
                  onClick={() => selectCriterion(c)}
                >
                  <span
                    className="expert-doc-nav-label"
                    title={t(criterionKey(c)!)}
                  >
                    {evidenceCode(c) === 'EV-03'
                      ? t('documents.developmentTab')
                      : t(criterionKey(c)!)}
                    {(isRequired(c) || isDeclared(c)) && (
                      <span className="text-danger" aria-hidden="true">
                        {' '}
                        *
                      </span>
                    )}
                    {(isRequired(c) || isDeclared(c)) && (
                      <span className="sr-only">
                        {' '}
                        ({t('documents.required')})
                      </span>
                    )}
                  </span>
                  <span className="expert-doc-nav-count">
                    {uploading ? (
                      <Loader2
                        size={13}
                        aria-hidden="true"
                        className="animate-spin motion-reduce:animate-none"
                      />
                    ) : done ? (
                      <CircleCheck size={13} aria-hidden="true" />
                    ) : null}
                    {uploading
                      ? t('files.uploading')
                      : requested && !isLocked(c)
                        ? t('documents.supplementRequested')
                        : isDeclared(c)
                          ? t(
                              conductAgreed
                                ? 'commitment.accepted'
                                : 'commitment.pending'
                            )
                          : count > 0
                            ? t('counts.file', { count })
                            : t(
                                isRequired(c)
                                  ? 'documents.none'
                                  : 'documents.optional'
                              )}
                  </span>
                </button>
              )
            })}
          </div>
        </nav>

        {/* Main Content Area */}
        <section
          id="evidence-panel"
          className={`expert-pro-section expert-evidence-panel ${compactPanel ? '!min-h-0 self-start' : ''}`}
          role="tabpanel"
          aria-labelledby={`evidence-tab-${criteria.indexOf(selectedCriterion)}`}
        >
          <div className="expert-pro-section-header">
            <h3 className="expert-pro-section-title">
              {title}
              {!showIdentity && isRequired(selectedCriterion) && (
                <span className="text-danger ml-1" aria-hidden="true">
                  *
                </span>
              )}
            </h3>
            <span
              className={`registration-evidence-badge ${showIdentity ? 'order-last ml-auto first-letter:uppercase' : ''} ${isRequired(selectedCriterion) ? 'text-accent-text bg-accent-soft' : 'text-fg-muted bg-sunken'}`}
            >
              {t(
                isRequired(selectedCriterion)
                  ? 'documents.required'
                  : 'documents.optional'
              )}
            </span>
            {/* What this group needs (EV-01…EV-05); accepted document types follow the approved policy */}
            <HelpTip label={t('helpFor', { label: title })}>
              {helpKey && <p className="!text-ex-ink !mb-2">{t(helpKey)}</p>}
              <p className="text-ex-muted !mb-0">
                {t(showIdentity ? 'identity.help' : 'documents.evidence')}
              </p>
              <p className="!mt-2 !mb-0">
                {t(
                  isRequired(selectedCriterion)
                    ? 'documents.requiredGroup'
                    : 'documents.optionalGroup'
                )}
              </p>
            </HelpTip>
          </div>

          {requested && !isLocked(selectedCriterion) && (
            <p
              role="note"
              className="border-warning text-ex-ink !mb-3 rounded-md border p-3 text-[13px]"
            >
              {requested[selectedCriterion]
                ? t('documents.supplementNote', {
                    note: requested[selectedCriterion],
                  })
                : t('documents.supplementRequested')}
            </p>
          )}
          {isLocked(selectedCriterion) && (
            <p className="text-ex-muted !mb-3 text-[13px]">
              {t('documents.lockedGroup')}
            </p>
          )}
          {showIdentity ? (
            identityPanel
          ) : (
            <FileUploader
              id={selectedCriterion}
              centered
              showFilePreview
              categoryLabel={title}
              error={formErrors[selectedCriterion]}
              files={files[selectedCriterion] ?? []}
              quota={uploadQuota}
              disabled={isLocked(selectedCriterion)}
              onFilesSelected={(f) => onFilesSelected(selectedCriterion, f)}
              onRemoveFile={(i) => onRemoveFile(selectedCriterion, i)}
            />
          )}
        </section>
      </div>
      <section
        className="expert-evidence-commitment"
        aria-labelledby="evidence-commitment-heading"
        data-accepted={conductAgreed || undefined}
      >
        <div className="expert-evidence-commitment-heading">
          <ShieldCheck size={22} aria-hidden="true" />
          <div className="flex items-center gap-1.5">
            <h3 id="evidence-commitment-heading">
              {t('commitment.sectionTitle')}
              <span className="text-danger" aria-hidden="true">
                {' '}
                *
              </span>
              <span className="sr-only"> ({t('documents.required')})</span>
            </h3>
            <HelpTip
              label={t('helpFor', { label: t('commitment.sectionTitle') })}
            >
              <p className="!text-ex-ink !mt-0 !mb-2 !text-[13px]">
                {t('commitment.sectionHint')}
              </p>
              <p className="!text-ex-muted !m-0 !text-[13px]">
                {t('commitment.checkboxHint')}
              </p>
            </HelpTip>
          </div>
          {conductAgreed && (
            <span className="expert-commitment-done">
              <CircleCheck size={16} aria-hidden="true" />
              {t('commitment.accepted')}
            </span>
          )}
          {/* No checkbox: the commitment is accepted only from the dialog, after reading it */}
          <button
            type="button"
            className="expert-commitment-read"
            data-primary={!conductAgreed || undefined}
            disabled={!conduct}
            aria-invalid={!!formErrors.conduct}
            aria-describedby={formErrors.conduct ? 'error-conduct' : undefined}
            onClick={openCommitment}
          >
            {conductAgreed ? (
              <span>
                {t('commitment.reviewAgain')}
                <span className="sr-only"> {t('commitment.read')}</span>
              </span>
            ) : (
              <>
                {t('commitment.open')}
                <ArrowUpRight size={16} aria-hidden="true" />
              </>
            )}
          </button>
        </div>
        {formErrors.conduct && (
          <p
            id="error-conduct"
            role="alert"
            className="expert-review-confirmation-error expert-commitment-error"
          >
            {formErrors.conduct}
          </p>
        )}
      </section>
      {showCommitment && conduct && (
        <div className="expert-commitment-modal">
          <Modal
            size="lg"
            bodyClassName="expert-commitment-body hide-scrollbar"
            title={t('commitment.sectionTitle')}
            onClose={() => setShowCommitment(false)}
            footer={
              <div className="flex w-full flex-wrap items-center justify-end gap-2 max-sm:gap-1.5">
                <button
                  type="button"
                  className={`btn btn-ghost !min-h-11 !px-4 !text-sm ring-1 ring-(--ui-border) ring-inset max-sm:!px-2 ${conductAgreed ? 'text-danger' : ''}`}
                  onClick={() => {
                    if (conductAgreed) onAgreedChange(conduct.code, false)
                    setShowCommitment(false)
                  }}
                >
                  {t(
                    conductAgreed ? 'commitment.withdraw' : 'commitment.later'
                  )}
                </button>
                <PrintDocument
                  compact
                  title={t('commitment.sectionTitle')}
                  text={printText}
                />
                <button
                  type="button"
                  className="btn btn-primary !min-h-11 !px-5 !text-sm max-sm:grow max-sm:!px-2"
                  onClick={() => {
                    if (!conductAgreed) onAgreedChange(conduct.code, true)
                    setShowCommitment(false)
                  }}
                >
                  {!conductAgreed && (
                    <Check
                      size={17}
                      className="max-[380px]:hidden"
                      aria-hidden="true"
                    />
                  )}
                  {t(conductAgreed ? 'commitment.close' : 'commitment.accept')}
                </button>
              </div>
            }
          >
            {!grouped ? (
              <DocumentText text={conduct.text} />
            ) : (
              <div className="expert-commitment-full">
                <div className="expert-commitment-details">
                  <section>
                    <div className="expert-commitment-section-heading">
                      <h3>
                        <ShieldCheck size={20} aria-hidden="true" />
                        {t('criteria.ethics')}
                      </h3>
                      <HelpTip
                        label={t('helpFor', { label: t('criteria.ethics') })}
                      >
                        {t('commitment.ethicsIntro')}
                      </HelpTip>
                    </div>
                    <ul className="list-disc space-y-2 pl-5">
                      {sections[0].split(/\r?\n/).map((line, index) => {
                        const item = ([1, 2, 3, 4, 5] as const)[index]
                        const label =
                          item && (`commitment.ethics${item}` as const)
                        return (
                          <li key={index}>
                            {label &&
                            t(label).replace(/<\/?b>/g, '') === line ? (
                              <Trans
                                t={t}
                                i18nKey={label}
                                components={{ b: <strong /> }}
                              />
                            ) : (
                              line
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                  <section>
                    <div className="expert-commitment-section-heading">
                      <h3>
                        <LockKeyhole size={20} aria-hidden="true" />
                        {t('criteria.confidentiality')}
                      </h3>
                      <HelpTip
                        label={t('helpFor', {
                          label: t('criteria.confidentiality'),
                        })}
                      >
                        {t('commitment.privacyIntro')}
                      </HelpTip>
                    </div>
                    <ul className="list-disc space-y-2 pl-5">
                      {sections[1].split(/\r?\n/).map((line, index) => {
                        const item = ([1, 2, 3, 4, 5] as const)[index]
                        const label =
                          item && (`commitment.privacy${item}` as const)
                        return (
                          <li key={index}>
                            {label &&
                            t(label).replace(/<\/?b>/g, '') === line ? (
                              <Trans
                                t={t}
                                i18nKey={label}
                                components={{ b: <strong /> }}
                              />
                            ) : (
                              line
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                </div>
              </div>
            )}
          </Modal>
        </div>
      )}
    </div>
  )
}
