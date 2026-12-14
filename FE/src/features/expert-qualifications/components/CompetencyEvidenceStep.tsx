import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, CircleAlert, FileText, Link2, LockKeyhole, Trash2, Save, Loader2 } from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { Button } from '@/components/ui/actions/button'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { FileUploader } from '@/features/expert-registration/components/FileUploader'
import { COMPETENCY_CODES } from '../constants'
import type { Qualification, QualificationFile } from '../types'

type CompetencyCode = (typeof COMPETENCY_CODES)[number]

interface Mutation<T> {
  mutateAsync: (input: T) => Promise<unknown>
  isPending: boolean
}

/**
 * Competency evidence by competency (U2), used while preparing and while more information is requested: the
 * five competencies on the left with how many files each has; on the right the selected competency with
 * guidance (what it is, what to send, what not to send), upload, the files tied to it and a short
 * description. Every file is tied to the competency it was added under and can support others too.
 */
export function CompetencyEvidenceStep({
  data,
  onCompetencySelected,
  upload,
  tie,
  describe,
  remove,
  submit,
  onOpen,
  onError,
  onReadinessChange,
}: {
  data: Qualification
  onCompetencySelected?: () => void
  upload: Mutation<{ file: File; competencies: string[] }>
  tie: Mutation<{ evidenceId: string; competencies: string[] }>
  describe: Mutation<{ code: string; text: string }>
  remove: Mutation<string>
  /** Sends the prepared evidence for review; only while preparing */
  submit?: Mutation<void>
  onOpen: (file: QualificationFile) => void
  onError: (error: unknown) => void
  onReadinessChange?: (state: { dirty: boolean; pending: boolean }) => void
}) {
  const { t } = useTranslation('expert')
  // More information requested: only the competencies the reviewer did not pass are open, with their note.
  // A re-registration after FAIL has no decision of its own yet, so nothing is locked there
  const requested =
    data.status === 'NEED_MORE_INFORMATION' && data.competencies.length > 0
      ? new Map(data.competencies.filter((c) => c.result !== 'PASS').map((c) => [c.code, c.note]))
      : null
  const isLocked = (c: string) => !!requested && !requested.has(c)
  const [code, setCode] = useState<CompetencyCode>(
    () =>
      ((requested ? [...requested.keys()][0] : data.newEvidenceRequiredFor[0]) as
        | CompetencyCode
        | undefined) ?? 'C1'
  )
  const [confirming, setConfirming] = useState(false)
  const operationLock = useRef(false)
  const [operating, setOperating] = useState(false)
  const [pendingFiles, setPendingFiles] = useState<{ name: string; size: number; id: string; canRemove: boolean; uploading: boolean }[]>([])
  const [localError, setLocalError] = useState('')
  const [savedCodes, setSavedCodes] = useState<Partial<Record<CompetencyCode, boolean>>>({})
  const [drafts, setDrafts] = useState<Partial<Record<CompetencyCode, string>>>({})
  const name = (c: string) => t(`qualifications.competencies.${c as CompetencyCode}`)
  const own = data.evidence.filter((e) => e.code === 'COMPETENCY')
  // Gate 1 application files can be reused as competency evidence instead of uploading them again
  const fromApplication = data.evidence.filter((e) => e.code !== 'COMPETENCY')
  const isGate1File = (file: QualificationFile) => file.code !== 'COMPETENCY'
  const tiedTo = (c: string) => data.submitted.find((s) => s.code === c)?.evidenceIds ?? []
  const competenciesOf = (evidenceId: string) =>
    data.submitted.filter((s) => s.evidenceIds.includes(evidenceId)).map((s) => s.code)
  const covered = COMPETENCY_CODES.filter((c) => tiedTo(c).length > 0).length
  const busy =
    operating || pendingFiles.length > 0 || upload.isPending || tie.isPending || describe.isPending || remove.isPending || !!submit?.isPending
  const files = data.evidence.filter((e) => tiedTo(code).includes(e.id))
  const reusable = fromApplication.filter((e) => !tiedTo(code).includes(e.id))
  const others = own.filter((e) => !tiedTo(code).includes(e.id))
  const savedText = data.submitted.find((s) => s.code === code)?.description ?? ''
  const text = drafts[code] ?? savedText
  const dirtyCodes = COMPETENCY_CODES.filter((c) => drafts[c] !== undefined && drafts[c] !== (data.submitted.find((entry) => entry.code === c)?.description ?? ''))
  const readyToSubmit = data.canSubmit && dirtyCodes.length === 0
  const submitReason = dirtyCodes.length ? 'unsaved' : data.newEvidenceRequiredFor.length ? 'newEvidence' : !data.canSubmit ? 'missing' : 'ready'
  const requestKey = requested ? [...requested.keys()].join(',') : ''
  useEffect(() => {
    if (!requestKey) return
    setCode((current) => requestKey.split(',').includes(current) ? current : requestKey.split(',')[0] as CompetencyCode)
  }, [data.id, data.status, requestKey])
  useEffect(() => {
    onReadinessChange?.({ dirty: dirtyCodes.length > 0, pending: busy })
  }, [dirtyCodes.length, busy, onReadinessChange])
  useEffect(() => {
    if (!dirtyCodes.length && !busy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirtyCodes.length, busy])
  // Resolves true on success; a failure is reported through onError
  const run = async <T,>(m: Mutation<T>, input: T) => {
    if (operationLock.current) return false
    operationLock.current = true
    setOperating(true)
    setLocalError('')
    try {
      await m.mutateAsync(input)
      return true
    } catch (error) {
      setLocalError(t('gate2Ux.actionFailed'))
      onError(error)
      return false
    } finally {
      operationLock.current = false
      setOperating(false)
    }
  }

  const toggle = (file: QualificationFile, c: string, on: boolean) => {
    const current = competenciesOf(file.id)
    const next = on ? [...current, c] : current.filter((x) => x !== c)
    // Only a reused Gate 1 file can be untied from every competency; the expert's own files keep one
    if (next.length === 0 && !isGate1File(file)) return
    void run(tie, { evidenceId: file.id, competencies: next })
  }

  const fileRow = (file: QualificationFile, inOthers = false) => {
    const isLink = !!file.sourceUrl
    return (
      <li key={file.id} className="rounded-lg border border-border-subtle bg-paper p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => onOpen(file)} className="inline-flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium text-fg-strong hover:text-accent-text">
            {isLink ? <Link2 size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
            <span className="truncate" title={file.sourceUrl || file.fileName}>{file.sourceUrl || file.fileName}</span>
            {isLink && <span className="shrink-0 rounded bg-[var(--ep-bg)] px-1.5 py-0.5 text-xs text-[var(--ep-muted)]">{t('qualifications.evidence.linkLabel')}</span>}
          </button>
          {inOthers && !isLocked(code) && (
            <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => toggle(file, code, true)}>
              {t('qualifications.evidence.tieHere')}
            </Button>
          )}
          {file.canRemove && (
            <button
              type="button"
              className="grid size-10 shrink-0 place-items-center rounded-lg text-fg-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-50"
              disabled={busy}
              aria-label={t('qualifications.removeFile', { name: file.sourceUrl || file.fileName })}
              onClick={() => void run(remove, file.id)}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          )}
        </div>

      </li>
    )
  }

  return (
    <section className="mt-6 overflow-hidden rounded-xl border border-border-subtle bg-paper">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--ep-border)] px-5 py-4">
        <h2 className="font-semibold text-[var(--ep-ink)]">{t('qualifications.evidence.title')}</h2>
        <HelpTip label={t('qualifications.evidence.title')}>{t('qualifications.evidence.help')} {t('qualifications.evidence.mask')}</HelpTip>
      </div>
      {localError && <p role="alert" className="mx-5 mt-4 rounded-lg bg-danger-soft p-3 text-sm text-danger">{localError}</p>}
      {data.newEvidenceRequiredFor.length > 0 && (
        <p role="alert" className="mx-5 mt-3 flex items-start gap-2 rounded-lg bg-[var(--ep-danger-bg)] p-3 text-sm text-[var(--ep-danger)]">
          <CircleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          {t('qualifications.evidence.newRequired', {
            names: data.newEvidenceRequiredFor.map(name).join('; '),
          })}
        </p>
      )}

      <div className="mt-4 lg:grid lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="border-b border-[var(--ep-border)] lg:border-r lg:border-b-0">
          <nav id="qualification-competencies" tabIndex={-1} className="scroll-mt-24 p-4 outline-none" aria-label={t('qualifications.evidence.competencies')}>
            <h3 className="px-3.5 pt-1 pb-4 text-left font-semibold">{t('qualificationFlow.steps.choose')}</h3>
            <ul role="tablist" aria-label={t('qualifications.evidence.competencies')} className="flex flex-col gap-2">
              {COMPETENCY_CODES.map((c) => {
                const count = tiedTo(c).length
                const active = c === code
                const required = data.newEvidenceRequiredFor.includes(c)
                return (
                  <li key={c}>
                    <button
                      type="button"
                      role="tab"
                      id={`competency-tab-${c}`}
                      aria-controls="qualification-evidence-editor"
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      aria-label={`${name(c)} · ${t('qualifications.evidence.fileCount', { count })}`}
                      disabled={busy}
                      onClick={() => { setCode(c); onCompetencySelected?.() }}
                      onKeyDown={(event) => {
                        const index = COMPETENCY_CODES.indexOf(c)
                        const next = event.key === 'Home' ? 0 : event.key === 'End' ? 4 : ['ArrowDown', 'ArrowRight'].includes(event.key) ? (index + 1) % 5 : ['ArrowUp', 'ArrowLeft'].includes(event.key) ? (index + 4) % 5 : null
                        if (next === null || busy) return
                        event.preventDefault()
                        const target = COMPETENCY_CODES[next]!
                        setCode(target)
                        document.getElementById(`competency-tab-${target}`)?.focus()
                      }}
                      className={`flex min-h-[76px] w-full items-center gap-2.5 rounded-lg px-3.5 py-3 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg-muted ${active ? 'bg-accent-soft font-semibold text-accent-text' : 'bg-sunken/70 text-fg-strong hover:bg-sunken'}`}
                    >
                      {isLocked(c) ? (
                        <LockKeyhole size={16} aria-hidden="true" className="shrink-0" />
                      ) : requested ? (
                        <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-[var(--ep-warning)]" />
                      ) : count > 0 ? (
                        <Check size={16} aria-hidden="true" className={`shrink-0 text-accent-text`} />
                      ) : required ? (
                        <CircleAlert size={16} aria-hidden="true" className="shrink-0 text-[var(--ep-danger)]" />
                      ) : null}
                      <span className="order-first min-w-0 flex-1 leading-relaxed"><span className="mr-2 inline-block text-xs font-semibold text-accent-text">{c}</span>{name(c)}<span className="mt-1 block text-xs font-normal">{required ? t('gate2Ux.newRequired') : requested?.has(c) ? t('gate2Ux.requested') : t('qualifications.evidence.fileCount', { count })}</span></span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </nav>
        </div>

        <div id="qualification-evidence-editor" role="tabpanel" aria-labelledby={`competency-tab-${code}`} tabIndex={-1} className="scroll-mt-24 space-y-5 p-5 outline-none">
          <div className="flex items-center gap-1.5">
            <h3 className="font-semibold text-[var(--ep-ink)]">{name(code)}</h3>
            <HelpTip label={name(code)}>
              <p className="font-semibold">{t('qualifications.evidence.whatIs')}</p>
              <p>{t(`qualifications.guide.${code}.what`)}</p>
              <p className="mt-2 font-semibold">{t('qualifications.evidence.send')}</p>
              <p>{t(`qualifications.guide.${code}.send`)}</p>
              <p className="mt-2 font-semibold">{t('qualifications.evidence.avoid')}</p>
              <p>{t(`qualifications.guide.${code}.avoid`)}</p>
            </HelpTip>
          </div>

          {requested?.has(code) && (
            <p role="note" className="rounded-lg bg-accent-soft p-3 text-sm text-fg-strong">
              {t('qualifications.evidence.supplementNote', { note: requested.get(code) })}
            </p>
          )}
          {isLocked(code) && (
            <p className="text-sm text-[var(--ep-muted)]">{t('qualifications.evidence.lockedCompetency')}</p>
          )}
          {data.canUpload && !isLocked(code) && (
            <FileUploader
              id={`competency-${code}`}
              centered
              categoryLabel={name(code)}
              files={pendingFiles}
              quota={{ used: own.length, max: data.maxFiles }}
              disabled={busy}
              keepVisibleWhenDisabled
              onFilesSelected={(list) => {
                if (busy || operationLock.current) return
                const selectedCode = code
                const selected = Array.from(list ?? [])
                if (selected.some((file) => !/\.(pdf|jpe?g|png)$/i.test(file.name) || file.size > 10 * 1024 * 1024)) {
                  setLocalError(t('gate2Ux.invalidFile'))
                  return
                }
                setPendingFiles(selected.map((file) => ({ name: file.name, size: file.size, id: '', canRemove: false, uploading: true })))
                void (async () => {
                  try {
                    for (const file of selected) {
                      if (!await run(upload, { file, competencies: [selectedCode] })) break
                      setPendingFiles((current) => current.slice(1))
                    }
                  } finally {
                    setPendingFiles([])
                  }
                })()
              }}
              onRemoveFile={() => undefined}
            />
          )}

          <div className="mt-6!">
            <div className="flex items-center gap-2"><h4 className="text-sm font-semibold text-fg-strong">{t('qualifications.evidence.tiedTitle')}</h4>{files.length > 0 && <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-text tabular-nums">{files.length}</span>}</div>
            <div className="min-h-24">
            {files.length === 0 ? (
              <div className="mt-3 flex items-center gap-3 rounded-lg bg-sunken px-4 py-4" role="status">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-paper text-accent-text"><FileText size={18} aria-hidden="true" /></span>
                <p className="text-sm text-fg-muted">{t('qualifications.evidence.none')}</p>
              </div>
            ) : (
              <ul className="mt-3 space-y-3 text-sm">{files.map((f) => fileRow(f))}</ul>
            )}
            </div>
            {others.length > 0 && (
              <details className="motion-details mt-3 text-sm">
                <summary className="cursor-pointer text-[var(--ep-accent-text)]">
                  {t('qualifications.evidence.others', { count: others.length })}
                </summary>
                <ul className="mt-3 space-y-3">{others.map((f) => fileRow(f, true))}</ul>
              </details>
            )}
            {reusable.length > 0 && (
              <details className="motion-details mt-3 text-sm">
                <summary className="cursor-pointer text-[var(--ep-accent-text)]">
                  {t('qualifications.evidence.fromApplication', { count: reusable.length })}
                </summary>
                <ul className="mt-3 space-y-3">{reusable.map((f) => fileRow(f, true))}</ul>
              </details>
            )}
          </div>

          <div>
            <label htmlFor={`description-${code}`} className="flex items-center gap-1.5 text-sm font-semibold text-[var(--ep-ink)]">
              {t('qualifications.evidence.description')}
              <HelpTip label={t('qualifications.evidence.description')}>{t('qualifications.evidence.descriptionPlaceholder')}</HelpTip>
            </label>
            <div className="mt-2 overflow-hidden rounded-lg border border-border-control bg-paper">
            <textarea
              id={`description-${code}`}
              rows={2}
              maxLength={1000}
              value={text}
              disabled={busy || isLocked(code)}
              onChange={(e) => {
                setDrafts((d) => ({ ...d, [code]: e.target.value }))
                setSavedCodes((previous) => ({ ...previous, [code]: false }))
              }}
              className="block min-h-16 w-full resize-y border-0 bg-transparent px-3.5 py-2.5 text-sm leading-relaxed outline-none! disabled:opacity-60"
            />
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle bg-sunken/50 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="min-w-[7ch] text-xs text-fg-muted tabular-nums">{text.length}/1000</span>
                <span role="status" className="inline-flex min-w-[5rem] items-center gap-1.5 text-xs text-accent-text">
                  {savedCodes[code] && text === savedText ? <><Check size={14} aria-hidden="true" />{t('qualifications.evidence.descriptionSaved')}</> : text !== savedText ? t('qualifications.evidence.descriptionUnsaved') : null}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary min-h-10 min-w-36 text-sm"
                disabled={busy || text === savedText || isLocked(code)}
                aria-busy={describe.isPending}
                onClick={() => void run(describe, { code, text }).then((saved) => {
                  if (saved) {
                    setDrafts(({ [code]: _, ...rest }) => rest)
                    setSavedCodes((previous) => ({ ...previous, [code]: true }))
                  }
                })}
              >
                {describe.isPending ? <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Save size={16} aria-hidden="true" />}
                {t(describe.isPending ? 'qualifications.evidence.descriptionSaving' : 'qualifications.evidence.saveDescription')}
              </button>
            </div>
            </div>
          </div>
        </div>
      </div>
      {submit && <footer id="qualification-submit" tabIndex={-1} className="scroll-mt-24 outline-none flex flex-col gap-5 border-t border-border-subtle bg-paper px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex items-center gap-2"><h3 className="text-sm font-semibold">{t('qualificationFlow.submitTitle')}</h3><HelpTip label={t('qualificationFlow.submitTitle')}>{t('qualificationFlow.minimum')} {t('qualificationFlow.coverageHelp')}</HelpTip></div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p role="status" className="flex items-center gap-2 text-sm text-fg-strong!">
              <span className={`grid size-6 shrink-0 place-items-center rounded-full ${readyToSubmit ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-fg-muted'}`}>{readyToSubmit ? <Check size={14} aria-hidden="true" /> : <CircleAlert size={14} aria-hidden="true" />}</span>
              {t(`qualificationFlow.${submitReason}`)}
            </p>
            <span className="text-sm text-fg-muted tabular-nums">{t('qualifications.evidence.covered', { count: covered, total: COMPETENCY_CODES.length })}</span>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3 max-sm:[&>button]:w-full">
          <button type="button" disabled={busy || !readyToSubmit} onClick={() => setConfirming(true)} className="btn btn-primary btn-press min-w-40 disabled:opacity-50">{t('qualifications.evidence.submit')}</button>
        </div>
      </footer>}
      {confirming && submit && <Modal
        title={t('qualificationFlow.confirmTitle')}
        titleAddon={<HelpTip label={t('qualificationFlow.confirmTitle')}>{t('qualificationFlow.confirmBody')}</HelpTip>}
        onClose={() => setConfirming(false)}
        preventClose={busy}
        size="md"
        bodyClassName="[&_h2]:font-sans [&_h2]:text-xl"
        footer={<button type="button" disabled={busy || !readyToSubmit} aria-busy={submit.isPending} onClick={() => void run(submit, undefined).then((saved) => { if (saved) setConfirming(false) })} className="btn btn-primary min-w-56 max-sm:w-full">
          {submit.isPending ? <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Check size={16} aria-hidden="true" />}
          {t(submit.isPending ? 'qualificationFlow.sending' : 'qualificationFlow.confirmSend')}
        </button>}
      >
        {localError && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger">{localError}</p>}
        <dl className="mt-5 divide-y divide-border-subtle text-sm">
          <div className="flex items-center justify-between gap-4 py-3"><dt className="flex items-center gap-2 text-fg-muted"><FileText size={16} aria-hidden="true" />{t('qualificationFlow.evidenceCount')}</dt><dd className="font-semibold text-fg-strong tabular-nums">{new Set(data.submitted.flatMap((entry) => entry.evidenceIds)).size}</dd></div>
          <div className="flex items-center justify-between gap-4 py-3"><dt className="flex items-center gap-2 text-fg-muted"><Check size={16} aria-hidden="true" />{t('qualifications.evidence.competencies')}</dt><dd className="font-semibold text-fg-strong tabular-nums">{covered}/{COMPETENCY_CODES.length}</dd></div>
        </dl>
        <div className="mt-3 flex items-start gap-2.5 rounded-lg bg-accent-soft px-3 py-3 text-sm leading-relaxed text-accent-text"><LockKeyhole size={16} aria-hidden="true" className="mt-0.5 shrink-0" />{t('qualificationFlow.lockNotice')}</div>
      </Modal>}
    </section>
  )
}
