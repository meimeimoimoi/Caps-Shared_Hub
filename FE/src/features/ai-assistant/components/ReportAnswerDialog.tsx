import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Flag, LoaderCircle, ShieldCheck } from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { FormField } from '@/components/ui/forms/form-field'
import { cn } from '@/lib/utils'
import {
  ANSWER_REPORT_REASONS,
  type AnswerReportInput,
  type AnswerReportReason,
  type Citation,
} from '../types'

const fieldClass =
  'bg-paper border-border-control text-fg-strong placeholder:text-fg-muted rounded-control shadow-control aria-[invalid=true]:border-danger w-full border px-3 py-2.5 text-base transition-[border-color] focus:border-accent'

export type AnswerReportTarget = {
  messageId: string
  citations: Citation[]
  citationIndex?: number
  quotedText?: string
}

/** Report a wrong AI answer: the user picks a reason and, if they can, points at the wrong citation or passage. */
export function ReportAnswerDialog({
  target,
  busy = false,
  error,
  onSubmit,
  onClose,
}: {
  target: AnswerReportTarget
  busy?: boolean
  error?: string | null
  onSubmit: (input: AnswerReportInput) => void
  onClose: () => void
}) {
  const { t } = useTranslation(['aiAssistant', 'common'])
  const id = useId()
  const [reason, setReason] = useState<AnswerReportReason | ''>('')
  const [note, setNote] = useState('')
  const [citation, setCitation] = useState(
    target.citationIndex == null ? '' : String(target.citationIndex)
  )
  const [quoted, setQuoted] = useState(target.quotedText ?? '')
  const [source, setSource] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const reasonError = submitted && !reason
  const noteError = submitted && reason === 'OTHER' && !note.trim()

  function submit() {
    if (busy) return
    setSubmitted(true)
    if (!reason || (reason === 'OTHER' && !note.trim())) return
    onSubmit({
      reason,
      reasonNote: note.trim() || undefined,
      citationIndex: citation === '' ? undefined : Number(citation),
      quotedText: quoted.trim() || undefined,
      suggestedSource: source.trim() || undefined,
    })
  }

  return (
    <Modal
      title={t('report.title')}
      titleAddon={
        <HelpTip label={t('report.title')}>{t('report.help')}</HelpTip>
      }
      bodyClassName="[&_h2]:font-sans [&_h2]:text-xl"
      preventClose={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="btn btn-secondary"
          >
            {t('common:actions.cancel')}
          </button>
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className="btn btn-press btn-primary min-w-36 disabled:opacity-60"
          >
            {busy ? (
              <LoaderCircle
                size={16}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Flag size={16} aria-hidden="true" />
            )}
            {t('report.submit')}
          </button>
        </>
      }
    >
      <p className="mb-3 text-sm">Báo cáo lưu riêng câu hỏi, câu trả lời, trích dẫn và phần bạn cung cấp, kể cả khi kết thúc chat tạm hoặc xóa cuộc trò chuyện.</p>
      <CustomSelect
        label={t('report.reason')}
        placeholder={t('report.reasonPlaceholder')}
        value={reason}
        options={ANSWER_REPORT_REASONS.map((value) => ({
          value,
          label: t(`report.reasons.${value}`),
        }))}
        onChange={setReason}
        disabled={busy}
        error={reasonError ? t('report.reasonRequired') : undefined}
        className="[&>span:first-child]:after:text-danger mt-5 mb-5 flex flex-col gap-[7px] text-sm font-semibold [&>span:first-child]:after:ml-1 [&>span:first-child]:after:content-['*']"
      />

      {reason === 'OTHER' && (
        <FormField
          label={t('report.note')}
          htmlFor={`${id}-note`}
          error={noteError ? t('report.noteRequired') : undefined}
          errorId={`${id}-note-error`}
          className="[&_label>span]:after:text-danger mb-5 [&_label>span]:after:ml-1 [&_label>span]:after:content-['*']"
        >
          <textarea
            id={`${id}-note`}
            rows={3}
            maxLength={1000}
            aria-required
            value={note}
            aria-invalid={noteError}
            aria-describedby={noteError ? `${id}-note-error` : undefined}
            onChange={(e) => setNote(e.target.value)}
            className={cn(fieldClass, 'resize-y')}
          />
        </FormField>
      )}

      {target.citations.length > 0 && (
        <CustomSelect
          label={t('report.citation')}
          placeholder={t('report.citationNone')}
          value={citation}
          options={[
            { value: '', label: t('report.citationNone') },
            ...target.citations.map((c, index) => ({
              value: String(index),
              label: `[${index + 1}] ${c.source}`,
            })),
          ]}
          onChange={setCitation}
          disabled={busy}
          className="mb-5 flex flex-col gap-[7px] text-sm font-semibold"
        />
      )}

      <FormField
        label={t('report.quoted')}
        htmlFor={`${id}-quoted`}
        className="mb-5"
      >
        <textarea
          id={`${id}-quoted`}
          rows={2}
          maxLength={2000}
          placeholder={t('report.quotedPlaceholder')}
          value={quoted}
          onChange={(e) => setQuoted(e.target.value)}
          className={cn(fieldClass, 'resize-y')}
        />
      </FormField>

      <FormField
        label={t('report.source')}
        htmlFor={`${id}-source`}
        className="mb-0"
      >
        <input
          id={`${id}-source`}
          maxLength={500}
          placeholder={t('report.sourcePlaceholder')}
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className={fieldClass}
        />
      </FormField>

      <div className="bg-info-soft text-info mt-5 flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium">
        <ShieldCheck size={18} aria-hidden="true" className="shrink-0" />
        {t('report.privacy')}
      </div>

      {error && (
        <p role="alert" className="text-danger mt-3 text-sm">
          {error}
        </p>
      )}
    </Modal>
  )
}
