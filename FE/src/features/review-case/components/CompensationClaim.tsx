import { Toast } from '@/components/ui/feedback/toast'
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
import { useFileDrop } from '../hooks/useFileDrop'
import { cn } from '@/lib/utils'
import { CircleCheck, Clock, Upload } from 'lucide-react'
import { useFormatters } from '@/hooks/useFormatters'
import { caretAfterDigits } from '@/features/drafting/utils/moneyInput'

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

/** One question of the claim form, in the order the client can answer it. */
function ClaimSection({
  title,
  htmlFor,
  help,
  error,
  children,
}: {
  title: string
  /** The one field the title names; left out when the fields have their own labels */
  htmlFor?: string
  help: string
  error?: string | false
  children: ReactNode
}) {
  const Title = htmlFor ? 'label' : 'h3'
  return (
    <div className="border-border-subtle space-y-3 border-t pt-5">
      <div className="flex items-center gap-2">
        <Title
          htmlFor={htmlFor}
          className="text-fg-strong text-lg font-semibold"
        >
          {title}
        </Title>
        <HelpTip label={title}>{help}</HelpTip>
      </div>
      {children}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

const linkButton = 'btn-ghost !px-2 underline underline-offset-4'

function ClaimForm({ caseId, onDone }: { caseId: string; onDone: () => void }) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const f = useCaseFormat()
  const { number } = useFormatters()
  const id = useId()
  const { run, busy } = useCaseRun()
  const toMessage = useCaseError()
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [description, setDescription] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const drop = useFileDrop((files) => files[0] && setFile(files[0]))
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const total = AMOUNTS.reduce((sum, key) => sum + Number(amounts[key] || 0), 0)
  const missing = {
    file: !file,
    amount: total <= 0,
    description: !description.trim(),
  }
  const missingKeys = (['file', 'amount', 'description'] as const).filter(
    (key) => missing[key]
  )
  const errors = submitted && missing
  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault()
        setSubmitted(true)
        if (busy || missingKeys.length || !file) return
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
      <ClaimSection
        title={t('claim.document')}
        htmlFor={`${id}-file`}
        help={t('claim.documentHelp')}
        error={errors && errors.file && t('claim.documentRequired')}
      >
        <div
          {...drop.props}
          className={cn(
            'border-border-control flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-xl border px-4 py-3',
            !file && 'border-dashed',
            drop.over && 'bg-accent-soft',
            errors && errors.file && 'border-danger'
          )}
        >
          <span className="flex min-w-0 flex-[1_1_15rem] items-center gap-3">
            {file ? (
              <CircleCheck
                size={22}
                className="text-success shrink-0"
                aria-hidden="true"
              />
            ) : (
              <Upload
                size={22}
                className="text-accent-text shrink-0"
                aria-hidden="true"
              />
            )}
            <span className="min-w-0">
              <span className="text-fg-strong block text-base font-semibold break-words">
                {drop.over
                  ? t('live.files.dropHere')
                  : (file?.name ?? t('claim.drop'))}
              </span>
              {!file && t('claim.fileHint')}
            </span>
          </span>
          <span className="flex gap-2">
            <label
              className={cn(
                'btn focus-within:outline-accent cursor-pointer focus-within:outline-2 focus-within:outline-offset-2',
                file ? linkButton : 'btn-secondary'
              )}
            >
              {t(file ? 'claim.changeFile' : 'request.upload.pickShort')}
              <input
                id={`${id}-file`}
                type="file"
                accept={FILE_TYPES}
                aria-invalid={Boolean(errors && errors.file)}
                onChange={(e) => {
                  // Cancelling the picker keeps the file already chosen
                  if (e.target.files?.[0]) setFile(e.target.files[0])
                  e.target.value = ''
                }}
                className="sr-only"
              />
            </label>
            {file && (
              <button
                type="button"
                onClick={() => setFile(null)}
                aria-label={t('live.files.remove', { name: file.name })}
                className={cn('btn', linkButton)}
              >
                {t('request.dossier.remove')}
              </button>
            )}
          </span>
        </div>
      </ClaimSection>
      <ClaimSection
        title={t('claim.amounts')}
        help={t('claim.amountsHelp')}
        error={errors && errors.amount && t('claim.amountRequired')}
      >
        {AMOUNTS.map((key) => (
          <div key={key} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5">
              <label htmlFor={id + key} className="text-fg-strong text-base">
                {t(`claim.${key}`)}
              </label>
              {key === 'fixingCostAmount' && (
                <HelpTip label={t('claim.fixingCostAmount')}>
                  {t('claim.fixingCostHelp')}
                </HelpTip>
              )}
            </span>
            <span className="relative w-[46%] max-w-56 shrink-0">
              <input
                id={id + key}
                // Digits only: a decimal point or a minus sign is never part of an amount in VND
                inputMode="numeric"
                placeholder="0"
                value={amounts[key] ? number(Number(amounts[key])) : ''}
                aria-invalid={Boolean(errors && errors.amount)}
                onChange={(e) => {
                  const input = e.target
                  const digits = input.value
                    .slice(0, input.selectionStart ?? input.value.length)
                    .replace(/\D/g, '').length
                  setAmounts({
                    ...amounts,
                    [key]: input.value.replace(/\D/g, '').slice(0, 12),
                  })
                  // Runs after React re-renders the regrouped value
                  requestAnimationFrame(() => {
                    const caret = caretAfterDigits(input.value, digits)
                    input.setSelectionRange(caret, caret)
                  })
                }}
                className={cn(fieldClass, 'num pr-9 text-right')}
              />
              <span
                aria-hidden="true"
                className="text-fg-muted absolute inset-y-0 right-3 flex items-center text-base"
              >
                đ
              </span>
            </span>
          </div>
        ))}
        <p
          className="border-fg-strong text-fg-strong num flex flex-wrap items-baseline justify-between gap-x-4 border-t-2 pt-3 pr-3 text-base font-semibold"
          aria-live="polite"
        >
          {t('claim.total')} <span className="text-2xl">{f.money(total)}</span>
        </p>
      </ClaimSection>
      <ClaimSection
        title={t('claim.what')}
        htmlFor={`${id}-description`}
        help={t('claim.whatHelp')}
        error={errors && errors.description && t('claim.descriptionRequired')}
      >
        <textarea
          id={`${id}-description`}
          rows={4}
          maxLength={4000}
          placeholder={t('claim.whatPlaceholder')}
          value={description}
          aria-invalid={Boolean(errors && errors.description)}
          onChange={(e) => setDescription(e.target.value)}
          className={fieldClass}
        />
      </ClaimSection>
      <p className="bg-warning-soft text-warning flex gap-3 rounded-lg p-3">
        <Clock size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        {t('claim.limitation')}
      </p>
      {error && (
        <Toast
          message={{ tone: 'error', text: error }}
          onDone={() => setError(null)}
        />
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {/* An untouched form needs no list of what is missing */}
        {missingKeys.length > 0 && missingKeys.length < 3 && (
          // Grows and wraps its own text, so both buttons stay on one line together
          <p className="min-w-0 flex-[1_1_14rem]">
            {t('request.missing')}{' '}
            <strong className="text-fg-strong font-semibold">
              {missingKeys.map((key) => t(`claim.missing.${key}`)).join(', ')}
            </strong>
          </p>
        )}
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
  const [actionError, setActionError] = useState<string | null>(null)
  return (
    <div className="border-border-subtle space-y-3 border-t pt-4 print:hidden">
      {actionError && (
        <Toast
          message={{ tone: 'error', text: actionError }}
          onDone={() => setActionError(null)}
        />
      )}
      <FormField label={label} htmlFor={id} error={error ?? undefined}>
        <textarea
          id={id}
          rows={4}
          maxLength={4000}
          value={text}
          aria-invalid={Boolean(error)}
          onChange={(e) => {
            setText(e.target.value)
            setError(null)
          }}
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
                setActionError(action.blocked)
                return
              }
              if (!text.trim() && !action.optional) {
                setError(t('claim.textRequired'))
                return
              }
              setError(null)
              run(() => action.run(text.trim()), {
                onSuccess: () => setText(''),
                onError: (e) => setActionError(toMessage(e)),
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
