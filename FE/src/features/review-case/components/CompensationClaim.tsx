import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { FormField } from '@/components/ui/forms/form-field'
import { StatusBadge } from '@/components/ui/display/status-badge'
import type { Tone } from '@/lib/constants'
import {
  claimActions,
  downloadCaseAttachment,
  getCaseClaim,
} from '../api/reviewCaseApi'
import {
  reviewCaseKeys,
  useCaseError,
  useCaseRun,
} from '../hooks/useReviewCases'
import { caseCode } from '../mapper'
import type { ClaimDto, ClaimStatus } from '../types'
import { fieldClass, useCaseFormat } from '../ui'
import { save } from './CaseAttachments'
import { CaseEvidence } from './CaseEvidence'
import { FilePreview } from './FilePreview'

export const claimTone: Record<ClaimStatus, Tone> = {
  SUBMITTED: 'info',
  REJECTED: 'danger',
  AWAITING_EXPERT: 'warning',
  NEGOTIATING: 'accent',
  CLOSED: 'neutral',
}
type Role = 'client' | 'expert' | 'admin'
const AMOUNTS = [
  'fineAmount',
  'lateInterestAmount',
  'fixingCostAmount',
] as const
const totalOf = (claim: ClaimDto) =>
  AMOUNTS.reduce((sum, key) => sum + claim[key], 0)
const FILE_TYPES = '.pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx'

/**
 * The compensation claim of a case that ended with a result: the client sends it, the expert answers it, an admin
 * moves it on. Shows nothing to an expert without a claim to answer.
 */
export function CompensationClaim({
  caseId,
  role,
  withEvidence = false,
}: {
  caseId: string
  role: Role
  /** The page does not show the locked versions on its own */
  withEvidence?: boolean
}) {
  const { t } = useTranslation('reviewCase')
  const [claiming, setClaiming] = useState(false)
  const scope = role === 'admin' ? 'admin' : 'party'
  const {
    data: claim,
    isPending,
    isError,
    refetch,
  } = useQuery({
    queryKey: reviewCaseKeys.claim(caseId, scope),
    queryFn: ({ signal }) => getCaseClaim(caseId, scope, signal),
  })
  if (isPending) return null
  if (isError)
    return (
      <section role="alert" className="paper space-y-3 p-5 text-sm">
        <p className="text-danger">{t('claim.loadFailed')}</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="btn btn-secondary"
        >
          {t('retry')}
        </button>
      </section>
    )
  if (!claim && role !== 'client') return null
  // After the last allowed refusal the form would only be refused on sending: say so instead
  const usedUp =
    role === 'client' &&
    claim?.status === 'REJECTED' &&
    claim.canSendAgain === false
  const canClaim =
    role === 'client' && (!claim || claim.status === 'REJECTED') && !usedUp
  return (
    <>
      <section
        id="case-claim"
        aria-labelledby="case-claim-title"
        className="paper scroll-mt-24 space-y-4 p-5 text-sm md:p-6"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2
            id="case-claim-title"
            className="text-fg-strong text-xl font-semibold"
          >
            {t('claim.title')}
          </h2>
          <HelpTip label={t('claim.title')}>{t('claim.help')}</HelpTip>
          {claim && (
            <StatusBadge
              className="ml-auto"
              showIndicator={false}
              status={{
                label: t(`claim.status.${claim.status}`),
                tone: claimTone[claim.status],
              }}
            />
          )}
        </div>
        {claim && <ClaimDetails caseId={caseId} role={role} claim={claim} />}
        {usedUp && (
          <p className="text-fg-strong">{t('errors.CLAIM_LIMIT_REACHED')}</p>
        )}
        {canClaim &&
          (claiming ? (
            <ClaimForm caseId={caseId} onDone={() => setClaiming(false)} />
          ) : (
            <button
              type="button"
              onClick={() => setClaiming(true)}
              className="btn btn-secondary"
            >
              {t(claim ? 'claim.again' : 'claim.start')}
            </button>
          ))}
        {role === 'expert' &&
          claim &&
          // A late answer still counts while the parties negotiate
          ['AWAITING_EXPERT', 'NEGOTIATING'].includes(claim.status) &&
          !claim.expertReply && (
            <TextAction
              label={t('claim.replyLabel')}
              actions={[
                {
                  label: t('claim.sendReply'),
                  run: (text) => claimActions.reply(caseId, text),
                },
              ]}
            />
          )}
        {role === 'admin' && claim && (
          <AdminActions caseId={caseId} claim={claim} />
        )}
      </section>
      {withEvidence && claim && <CaseEvidence caseId={caseId} scope={scope} />}
    </>
  )
}

function ClaimDetails({
  caseId,
  role,
  claim,
}: {
  caseId: string
  role: Role
  claim: ClaimDto
}) {
  const { t } = useTranslation('reviewCase')
  const load = () =>
    downloadCaseAttachment(
      caseId,
      claim.documentId,
      role === 'admin' ? 'admin' : 'party'
    )
  const f = useCaseFormat()
  const [viewing, setViewing] = useState(false)
  // Read once per mount: a deadline shown a minute stale is fine
  const [now] = useState(Date.now)
  const rows: [string, ReactNode][] = [
    [t('claim.submittedAt'), f.at(claim.submittedAt)],
    ...AMOUNTS.map((key): [string, ReactNode] => [
      t(`claim.${key}`),
      f.money(claim[key]),
    ]),
    [t('claim.total'), <strong key="total">{f.money(totalOf(claim))}</strong>],
    [t('claim.description'), claim.description],
    [
      t('claim.document'),
      <button
        key="file"
        type="button"
        onClick={() => setViewing(true)}
        className="text-accent-text text-left break-all underline underline-offset-4"
      >
        {claim.documentName}
      </button>,
    ],
  ]
  // Matched by client: the same damage may come back on another case with the file uploaded again
  if (claim.others?.length)
    rows.push([
      t('claim.admin.others'),
      <ul key="others" className="space-y-2">
        {claim.others.map((x) => (
          <li key={x.claim.id}>
            <Link
              to={`/admin/claims/${x.reviewCaseId}`}
              className="text-accent-text font-semibold underline underline-offset-4"
            >
              {caseCode(x.reviewCaseId)}
            </Link>
            {` · ${f.money(totalOf(x.claim))} · ${x.claim.documentName} · ${t(`claim.status.${x.claim.status}`)}`}
          </li>
        ))}
      </ul>,
    ])
  // Decree 248 art. 7(3): the first response time is published, so both sides see it and when it was missed
  if (claim.checkDueBy)
    rows.push([
      t('claim.check'),
      t(
        Date.parse(claim.checkDueBy) > now
          ? 'claim.checkDue'
          : 'claim.checkMissed',
        { at: f.at(claim.checkDueBy) }
      ),
    ])
  if (claim.checkNote) rows.push([t('claim.checkNote'), claim.checkNote])
  if (claim.replyDueBy)
    rows.push([
      t('claim.expertReply'),
      claim.expertReply ??
        t(
          Date.parse(claim.replyDueBy) > now
            ? 'claim.replyDue'
            : 'claim.replyMissed',
          { at: f.at(claim.replyDueBy) }
        ),
    ])
  if (claim.secondOpinion)
    rows.push([t('claim.secondOpinion'), claim.secondOpinion])
  if (claim.status === 'NEGOTIATING' && claim.negotiateBy)
    rows.push([t('claim.negotiateBy'), f.at(claim.negotiateBy)])
  if (claim.agreed != null)
    rows.push([
      t(claim.agreed ? 'claim.agreed' : 'claim.notAgreed'),
      claim.outcomeNote,
    ])
  return (
    <>
      <dl className="divide-border-subtle divide-y">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="grid gap-1 py-3 sm:grid-cols-[190px_minmax(0,1fr)] sm:gap-5"
          >
            <dt className="text-fg-muted">{label}</dt>
            <dd className="text-fg-strong num break-words whitespace-pre-wrap">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {viewing && (
        <FilePreview
          files={[
            {
              key: claim.documentId,
              name: claim.documentName,
              load,
            },
          ]}
          index={0}
          onIndex={() => {}}
          // An expert may only view the client's files
          canDownload={() => role !== 'expert'}
          onDownload={() =>
            void load().then((blob) => save(blob, claim.documentName))
          }
          onClose={() => setViewing(false)}
        />
      )}
      {claim.agreed === false && (
        <p className="bg-info-soft text-info rounded-lg p-3">
          {t('claim.nextOutside')}
        </p>
      )}
      {(claim.status === 'NEGOTIATING' || claim.agreed === false) && (
        <p className="bg-warning-soft text-warning rounded-lg p-3">
          {t('claim.limitation')}
        </p>
      )}
    </>
  )
}

function ClaimForm({ caseId, onDone }: { caseId: string; onDone: () => void }) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const f = useCaseFormat()
  const id = useId()
  const { run, busy } = useCaseRun()
  const toMessage = useCaseError()
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [description, setDescription] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const total = AMOUNTS.reduce((sum, key) => sum + Number(amounts[key] || 0), 0)
  const errors = submitted && {
    amount: total <= 0,
    description: !description.trim(),
    file: !file,
  }
  return (
    <form
      noValidate
      className="border-border-subtle space-y-4 border-t pt-4"
      onSubmit={(e) => {
        e.preventDefault()
        setSubmitted(true)
        if (busy || total <= 0 || !description.trim() || !file) return
        setError(null)
        const form = new FormData()
        for (const key of AMOUNTS) form.append(key, amounts[key] || '0')
        form.append('description', description.trim())
        form.append('file', file)
        run(() => claimActions.submit(caseId, form), {
          onSuccess: onDone,
          onError: (e) => setError(toMessage(e)),
        })
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        {AMOUNTS.map((key) => (
          <FormField key={key} label={t(`claim.${key}`)} htmlFor={id + key}>
            <input
              id={id + key}
              // Digits only: a decimal point or a minus sign is never part of an amount in VND
              inputMode="numeric"
              maxLength={12}
              value={amounts[key] ?? ''}
              aria-invalid={Boolean(errors && errors.amount)}
              onChange={(e) =>
                setAmounts({
                  ...amounts,
                  [key]: e.target.value.replace(/\D/g, ''),
                })
              }
              className={`${fieldClass} num`}
            />
          </FormField>
        ))}
      </div>
      <p className="text-fg-strong num font-semibold" aria-live="polite">
        {t('claim.total')}: {f.money(total)}
      </p>
      {errors && errors.amount && (
        <p role="alert" className="text-danger">
          {t('claim.amountRequired')}
        </p>
      )}
      <FormField
        label={t('claim.description')}
        htmlFor={`${id}-description`}
        error={
          errors && errors.description
            ? t('claim.descriptionRequired')
            : undefined
        }
      >
        <textarea
          id={`${id}-description`}
          rows={4}
          maxLength={4000}
          value={description}
          aria-invalid={Boolean(errors && errors.description)}
          onChange={(e) => setDescription(e.target.value)}
          className={fieldClass}
        />
      </FormField>
      <FormField
        label={t('claim.document')}
        htmlFor={`${id}-file`}
        help={t('claim.documentHelp')}
        error={errors && errors.file ? t('claim.documentRequired') : undefined}
      >
        <input
          id={`${id}-file`}
          type="file"
          accept={FILE_TYPES}
          aria-invalid={Boolean(errors && errors.file)}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className={fieldClass}
        />
      </FormField>
      <p className="bg-warning-soft text-warning rounded-lg p-3">
        {t('claim.limitation')}
      </p>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={onDone}
          className="btn btn-secondary"
        >
          {t('common:actions.cancel')}
        </button>
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="btn btn-primary disabled:opacity-60"
        >
          {t('claim.submit')}
        </button>
      </div>
    </form>
  )
}

function AdminActions({ caseId, claim }: { caseId: string; claim: ClaimDto }) {
  const { t } = useTranslation('reviewCase')
  if (claim.status === 'SUBMITTED')
    return (
      <TextAction
        key="check"
        label={t(
          claim.others?.length
            ? 'claim.admin.checkLabelOthers'
            : 'claim.admin.checkLabel'
        )}
        actions={[
          {
            label: t('claim.admin.reject'),
            secondary: true,
            run: (text) => claimActions.check(caseId, false, text),
          },
          {
            label: t('claim.admin.accept'),
            optional: !claim.others?.length,
            run: (text) => claimActions.check(caseId, true, text),
          },
        ]}
      />
    )
  // The negotiation starts by itself: with the expert's answer, or when their time to answer ends
  if (claim.status !== 'NEGOTIATING') return null
  return (
    <TextAction
      key="close"
      label={t('claim.admin.outcomeLabel')}
      actions={[
        {
          label: t('claim.admin.notAgreed'),
          secondary: true,
          run: (text) => claimActions.close(caseId, false, text),
        },
        {
          label: t('claim.admin.agreed'),
          run: (text) => claimActions.close(caseId, true, text),
        },
      ]}
    />
  )
}

/** One text box and the buttons that send it: every step after the claim is sent works this way. */
export function TextAction({
  label,
  actions,
}: {
  label: string
  actions: {
    label: string
    run: (text: string) => Promise<unknown>
    secondary?: boolean
    /** The step can go without a text */
    optional?: boolean
    /** What is still missing outside the text box */
    blocked?: string
  }[]
}) {
  const { t } = useTranslation('reviewCase')
  const id = useId()
  const { run, busy } = useCaseRun()
  const toMessage = useCaseError()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="border-border-subtle space-y-3 border-t pt-4 print:hidden">
      <FormField label={label} htmlFor={id} error={error ?? undefined}>
        <textarea
          id={id}
          rows={4}
          maxLength={4000}
          value={text}
          aria-invalid={Boolean(error)}
          onChange={(e) => setText(e.target.value)}
          className={fieldClass}
        />
      </FormField>
      <div className="flex flex-wrap justify-end gap-3">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            disabled={busy}
            onClick={() => {
              if (action.blocked) {
                setError(action.blocked)
                return
              }
              if (!text.trim() && !action.optional) {
                setError(t('claim.textRequired'))
                return
              }
              setError(null)
              run(() => action.run(text.trim()), {
                onSuccess: () => setText(''),
                onError: (e) => setError(toMessage(e)),
              })
            }}
            className={`btn disabled:opacity-60 ${action.secondary ? 'btn-secondary' : 'btn-primary'}`}
          >
            {action.label}
          </button>
        ))}
      </div>
    </div>
  )
}
