import { useCallback, useId, useState, type FormEvent } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  CircleAlert,
  FilePlus2,
  FileText,
  FileUp,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Input } from '@/components/ui/forms/input'
import { FormField } from '@/components/ui/forms/form-field'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { usePublicExpert } from '@/features/marketplace/hooks/useMarketplace'
import { FilePicker, Initials } from '@/features/review-case/components/CaseUi'
import {
  ACCEPT,
  MAX_BYTES,
} from '@/features/review-case/components/CaseAttachments'
import { useFileDrop } from '@/features/review-case/hooks/useFileDrop'
import { fieldClass, useCaseFormat } from '@/features/review-case/ui'
import { DEMO_CASES, REVIEWABLE_DRAFTS } from '@/features/review-case/fixtures'
import {
  createReviewCase,
  deleteDocument,
  getBookingTerms,
  getDocumentVersions,
  getMyDocuments,
  listReviewCases,
  uploadDocument,
  type UploadedDocument,
} from '@/features/review-case/api/reviewCaseApi'
import {
  reviewCaseKeys,
  useCaseError,
} from '@/features/review-case/hooks/useReviewCases'
import { ApiError } from '@/lib/api-client'
import { isExpertDemo } from '@/lib/expert-data-source'
import { PendingRefundNote } from '@/features/payouts/components/PendingRefundNote'
import { cn } from '@/lib/utils'

/* Flow 5, step 1: sends a review request to the expert chosen on the marketplace.
 * The case starts AWAITING_PAYMENT and the client pays its fee by bank transfer (PayOS QR) on the case page. */

// The backend's open statuses (ReviewCase.OpenStatuses): a document with such a case cannot be booked again
const OPEN_CASE_STATUSES = new Set([
  'AWAITING_PAYMENT',
  'PENDING_EXPERT_RESPONSE',
  'IN_REVIEW',
  'AWAITING_USER_INFORMATION',
  'AWAITING_ACCEPTANCE',
  'DISPUTED',
])

const initialsOf = (name: string) =>
  name
    .replace(/^(ThS|TS|LS)\.\s*/, '')
    .split(/\s+/)
    .slice(-2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()

// The current tax year (00 section 3a); the client can pick another period before uploading
const TAX_YEAR = new Date().getFullYear()
// "2026-01-01" -> "01/01/2026"; a tax period is a calendar day, so no time zone is involved
const dayOf = (date: string) => date.split('-').reverse().join('/')
// A period from 1 Jan to 31 Dec of one year reads as that year
const fullYear = (from: string, to: string) =>
  from.slice(0, 4) === to.slice(0, 4) &&
  from.slice(5) === '01-01' &&
  to.slice(5) === '12-31'
    ? from.slice(0, 4)
    : null

export default function ReviewRequestPage() {
  const { t } = useTranslation(['reviewCase', 'common'])
  const f = useCaseFormat()
  const id = useId()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const expertId = params.get('expert') ?? undefined
  const query = usePublicExpert(expertId)
  const bio = query.data
  const service = bio?.services.find(
    (s) => s.serviceId === params.get('service')
  )
  // The money rules this booking would freeze, shown before the client agrees and pays
  const terms = useQuery({
    queryKey: [
      'private',
      'client',
      'booking-terms',
      expertId,
      service?.serviceId,
    ],
    queryFn: ({ signal }) =>
      getBookingTerms(expertId!, service!.serviceId, signal),
    enabled: !isExpertDemo && Boolean(expertId && service),
  }).data

  const documentId = params.get('document')
  // The draft handoff and Marketplace pass the version as draftVersion; version is kept for older links
  const versionId = params.get('draftVersion') ?? params.get('version')
  const [uploaded, setUploaded] = useState<
    (UploadedDocument & { name: string }) | null
  >(null)
  const myDocuments = useQuery({
    queryKey: ['my-documents'],
    queryFn: ({ signal }) => getMyDocuments(signal),
    enabled: !isExpertDemo,
  }).data
  // A document stays IN_REVIEW only once its case is paid, so the client's own open cases are checked too
  const openCaseDocuments = new Set(
    (
      useQuery({
        queryKey: reviewCaseKeys.list(),
        queryFn: ({ signal }) => listReviewCases(signal),
        enabled: !isExpertDemo,
      }).data ?? []
    )
      .filter((c) => OPEN_CASE_STATUSES.has(c.status))
      .map((c) => c.documentId)
  )
  // The handed-off version is named by its document title and number, so the client knows which one goes out
  const handedVersion = useQuery({
    queryKey: ['private', 'document-versions', documentId],
    queryFn: ({ signal }) => getDocumentVersions(documentId!, signal),
    enabled: !isExpertDemo && Boolean(documentId && versionId),
  }).data?.find((v) => v.id === versionId)
  const picked = [
    ...(documentId && versionId
      ? [
          {
            id: versionId,
            documentId,
            name: handedVersion
              ? t('live.chosenVersion', {
                  // shortcut: title comes from the first 50 documents only, same limit as getMyDocuments
                  title:
                    myDocuments?.find((d) => d.id === documentId)?.title ?? '',
                  no: handedVersion.versionNo,
                })
              : t('live.loading'),
          },
        ]
      : []),
    ...(uploaded ? [uploaded] : []),
  ]
  // A listed document's radio value is its id; its version is looked up when the request is sent
  const listed = isExpertDemo
    ? []
    : (myDocuments ?? [])
        // One open case per document (REVIEW_CASE_ALREADY_OPEN), paid or not
        .filter(
          (d) =>
            d.status !== 'IN_REVIEW' &&
            !openCaseDocuments.has(d.id) &&
            !picked.some((p) => p.documentId === d.id)
        )
        .map((d) => ({
          id: d.id,
          documentId: d.id,
          name: d.title,
          latest: true,
          doc: d,
        }))
  const drafts = isExpertDemo ? REVIEWABLE_DRAFTS : [...picked, ...listed]
  const [docQuery, setDocQuery] = useState('')
  const shownListed = listed.filter((d) =>
    d.name.toLowerCase().includes(docQuery.trim().toLowerCase())
  )
  const [periodStart, setPeriodStart] = useState(`${TAX_YEAR}-01-01`)
  const [periodEnd, setPeriodEnd] = useState(`${TAX_YEAR}-12-31`)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const toMessage = useCaseError()
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [draftId, setDraftId] = useState<string>(drafts[0]?.id ?? '')
  // A listed document loads its versions once chosen; the client picks one, the newest is preselected
  const chosenListed = listed.find((d) => d.id === draftId)
  const versions = useQuery({
    queryKey: ['private', 'document-versions', chosenListed?.documentId],
    queryFn: ({ signal }) =>
      getDocumentVersions(chosenListed!.documentId, signal),
    enabled: chosenListed != null,
  }).data
  const [pickedVersions, setPickedVersions] = useState<Record<string, string>>(
    {}
  )
  const chosenVersion = chosenListed
    ? (pickedVersions[chosenListed.documentId] ?? versions?.[0]?.id)
    : undefined
  const [scope, setScope] = useState('')
  const [consent, setConsent] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const draftError = submitted && !draftId
  const consentError = submitted && !consent
  const scopeError = !isExpertDemo && submitted && !scope.trim()
  const fee = service?.price == null ? null : Number(service.price)

  usePageTitle(t('request.title'))

  // The uploaded file becomes version 1 of a new document and is chosen for this request
  const upload = (file: File | undefined) => {
    if (!file) return
    setUploadError(null)
    if (file.size > MAX_BYTES)
      return setUploadError(t('errors.ATTACHMENT_TOO_LARGE'))
    setUploading(true)
    uploadDocument(file, file.name.slice(0, 200), periodStart, periodEnd)
      .then((v) => {
        setUploaded({ id: v.id, documentId: v.documentId, name: file.name })
        setDraftId(v.id)
      })
      .catch((err: unknown) => setUploadError(toMessage(err)))
      .finally(() => setUploading(false))
  }

  // A mistaken or duplicate upload is deleted for good after the client confirms
  const client = useQueryClient()
  const [toDelete, setToDelete] = useState<{
    documentId: string
    name: string
  } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const confirmDelete = () => {
    if (!toDelete || deleting) return
    const { documentId, name } = toDelete
    setDeleting(true)
    deleteDocument(documentId)
      .then(() => {
        // Whatever pointed at the deleted document is no longer a choice
        const gone = drafts.find(
          (d) => 'documentId' in d && d.documentId === documentId
        )
        if (gone && draftId === gone.id) setDraftId('')
        if (uploaded?.documentId === documentId) setUploaded(null)
        setToast(t('request.myDocs.deleted', { name }))
        return client.invalidateQueries({ queryKey: ['my-documents'] })
      })
      .catch((err: unknown) => setToast(errorToast(toMessage(err))))
      .finally(() => {
        setDeleting(false)
        setToDelete(null)
      })
  }

  // One document per request: a drop of several files takes the first
  const drop = useFileDrop(
    (files) => upload(files[0]),
    uploading || !periodStart || !periodEnd
  )

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (!draftId || !consent) return
    if (isExpertDemo) return navigate(`/cases/${DEMO_CASES[0].id}`)
    const chosen = drafts.find((d) => d.id === draftId)
    const chosenDocument =
      chosen && 'documentId' in chosen ? chosen.documentId : null
    if (!scope.trim() || sending || !chosenDocument || !expertId || !service)
      return
    // A listed document still loading its versions waits; one with none cannot be booked
    if (chosenListed && !versions) return
    const sourceVersionId = chosenListed ? chosenVersion : draftId
    if (!sourceVersionId) return setSendError(t('request.noVersion'))
    setSending(true)
    setSendError(null)
    createReviewCase({
      documentId: chosenDocument,
      sourceVersionId,
      expertProfileId: expertId,
      serviceCode: service.serviceId,
      problemDescription: scope.trim(),
      expectedOutcome: null,
      expectedFee: service.price == null ? null : Number(service.price),
    })
      .then((c) => navigate(`/cases/${c.id}`, { state: { pay: true } }))
      .catch((err: unknown) => {
        // The expert changed the price meanwhile: show the new one so the client can send again
        if (err instanceof ApiError && err.code === 'PRICE_CHANGED')
          void query.refetch()
        setSendError(toMessage(err))
        setSending(false)
      })
  }

  const profileHref = `/experts/${expertId ?? ''}`

  return (
    <>
      <nav
        aria-label="Breadcrumb"
        className="text-fg-muted mb-6 flex flex-wrap items-center gap-2 text-sm"
      >
        <Link
          to="/marketplace"
          className="hover:text-fg-strong inline-flex items-center gap-1.5"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          {t('marketplace')}
        </Link>
        {bio && (
          <>
            <span aria-hidden="true">/</span>
            <Link to={profileHref} className="hover:text-fg-strong">
              {bio.displayName}
            </Link>
          </>
        )}
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="text-fg-strong">
          {t('request.title')}
        </span>
      </nav>

      {query.isPending ? (
        <div
          role="status"
          aria-label={t('common:loading')}
          className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]"
        >
          {[0, 1].map((i) => (
            <div key={i} className="paper space-y-4 p-8">
              <span className="bg-sunken block h-7 w-2/3 rounded motion-safe:animate-pulse" />
              <span className="bg-sunken block h-4 w-full rounded motion-safe:animate-pulse" />
              <span className="bg-sunken block h-24 w-full rounded motion-safe:animate-pulse" />
            </div>
          ))}
        </div>
      ) : !bio || !service ? (
        <div role="alert" className="paper mx-auto max-w-lg p-8 text-center">
          <CircleAlert
            size={28}
            aria-hidden="true"
            className="text-danger mx-auto"
          />
          <p className="text-fg-strong mt-4 font-semibold">
            {!bio ? t('request.expertMissing') : t('request.serviceMissing')}
          </p>
          <div className="mt-6 flex justify-center gap-2">
            {!bio && (
              <button
                type="button"
                onClick={() => void query.refetch()}
                className="btn btn-secondary"
              >
                {t('retry')}
              </button>
            )}
            <Link
              to={bio ? profileHref : '/marketplace'}
              className="btn btn-press btn-primary"
            >
              {bio ? t('request.backToProfile') : t('marketplace')}
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-8 flex items-center gap-2">
            <h1 className="font-serif text-2xl leading-tight">
              {t('request.title')}
            </h1>
            <HelpTip label={t('request.title')}>{t('request.lead')}</HelpTip>
          </div>
          <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <form
              noValidate
              onSubmit={submit}
              className="paper min-w-0 p-6 md:p-10"
            >
              <fieldset
                aria-describedby={draftError ? `${id}-draft-error` : undefined}
              >
                <legend className="text-fg-strong mb-3 text-sm font-semibold">
                  {t('request.drafts')}
                </legend>
                {drafts.length === 0 ? (
                  <div className="border-border-control rounded-surface border border-dashed p-6 text-center">
                    <p className="text-fg-muted">{t('request.noDrafts')}</p>
                    <Link to="/drafts" className="btn btn-secondary mt-4">
                      <FilePlus2 size={16} aria-hidden="true" />
                      {t('request.noDraftsCta')}
                    </Link>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {drafts
                      .filter((d) => !('latest' in d))
                      .map((d) => (
                        <label
                          key={d.id}
                          className={cn(
                            'rounded-surface flex cursor-pointer items-start gap-3 border px-4 py-3 transition-colors',
                            draftId === d.id
                              ? 'border-accent bg-accent-soft/60'
                              : 'border-border hover:border-border-control'
                          )}
                        >
                          <input
                            type="radio"
                            name="draft"
                            value={d.id}
                            checked={draftId === d.id}
                            onChange={() => setDraftId(d.id)}
                            className="accent-accent mt-1 size-4 shrink-0"
                          />
                          <span className="min-w-0">
                            <span className="text-fg-strong block font-semibold">
                              {d.name}
                            </span>
                            {'aiDraft' in d && (
                              <>
                                <span className="text-fg-muted num mt-0.5 block text-sm">
                                  {t('request.draftMeta', {
                                    aiDraft: d.aiDraft,
                                    snapshot: d.snapshot,
                                    template: d.template,
                                  })}
                                </span>
                                <span className="text-fg-muted mt-0.5 block text-sm">
                                  {t('request.draftCounts', {
                                    citations: d.citations,
                                    documents: d.documents,
                                  })}
                                </span>
                              </>
                            )}
                          </span>
                          {/* A file uploaded by mistake: deleted for good, not only taken off this request */}
                          {uploaded?.id === d.id && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.preventDefault()
                                setToDelete({
                                  documentId: uploaded.documentId,
                                  name: d.name,
                                })
                              }}
                              aria-label={t('request.myDocs.delete', {
                                name: d.name,
                              })}
                              title={t('request.myDocs.delete', {
                                name: d.name,
                              })}
                              className="btn btn-ghost ml-auto !min-h-0 shrink-0 !p-1.5"
                            >
                              <X size={16} aria-hidden="true" />
                            </button>
                          )}
                        </label>
                      ))}
                    {listed.length > 0 && (
                      // The client's own documents: one compact, scrollable box instead of a card each
                      <div className="rounded-surface border-border border">
                        <div className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                          <span className="text-fg-strong flex items-center gap-2 text-sm font-semibold">
                            {t('request.myDocs.title')}
                            <span className="num bg-sunken text-fg rounded-full px-2 text-xs font-medium">
                              {listed.length}
                            </span>
                            <HelpTip label={t('request.myDocs.title')}>
                              {t('request.myDocs.help')}
                            </HelpTip>
                          </span>
                          {listed.length > 5 && (
                            <div className="relative w-full sm:w-60">
                              <Search
                                size={15}
                                aria-hidden="true"
                                className="text-fg-muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2"
                              />
                              <Input
                                type="search"
                                value={docQuery}
                                onChange={(e) => setDocQuery(e.target.value)}
                                placeholder={t('request.myDocs.search')}
                                aria-label={t('request.myDocs.search')}
                                className="h-8 rounded-md pl-8 text-sm shadow-none"
                              />
                            </div>
                          )}
                        </div>
                        <ul className="divide-border-subtle max-h-72 divide-y overflow-y-auto">
                          {shownListed.map((d) => (
                            <li key={d.id}>
                              <label
                                className={cn(
                                  'flex cursor-pointer items-center gap-3 border-l-2 px-4 py-2.5 transition-colors',
                                  draftId === d.id
                                    ? 'border-accent bg-accent-soft/60'
                                    : 'hover:bg-sunken border-transparent'
                                )}
                              >
                                <input
                                  type="radio"
                                  name="draft"
                                  value={d.id}
                                  checked={draftId === d.id}
                                  onChange={() => setDraftId(d.id)}
                                  className="accent-accent size-4 shrink-0"
                                />
                                {/* An AI draft and an uploaded file look different at a glance */}
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    'grid size-8 shrink-0 place-items-center rounded-lg',
                                    d.doc.source === 'TEMPLATE'
                                      ? 'bg-accent-soft text-accent-text'
                                      : 'bg-sunken text-fg-muted'
                                  )}
                                >
                                  {d.doc.source === 'TEMPLATE' ? (
                                    <Sparkles size={15} />
                                  ) : (
                                    <FileText size={15} />
                                  )}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span
                                    title={d.name}
                                    className="text-fg-strong block truncate text-sm font-medium"
                                  >
                                    {d.name}
                                  </span>
                                  <span className="text-fg-muted num block text-xs">
                                    {t(
                                      d.doc.source === 'TEMPLATE'
                                        ? 'request.myDocs.ai'
                                        : 'request.myDocs.upload'
                                    )}
                                    {/* The date tells two files of the same name apart */}
                                    {d.doc.createdAt &&
                                      ` · ${f.at(d.doc.createdAt)}`}
                                    {d.doc.periodStart &&
                                      d.doc.periodEnd &&
                                      ` · ${
                                        fullYear(
                                          d.doc.periodStart,
                                          d.doc.periodEnd
                                        )
                                          ? t('request.myDocs.year', {
                                              year: fullYear(
                                                d.doc.periodStart,
                                                d.doc.periodEnd
                                              ),
                                            })
                                          : t('request.myDocs.period', {
                                              from: dayOf(d.doc.periodStart),
                                              to: dayOf(d.doc.periodEnd),
                                            })
                                      }`}
                                  </span>
                                </span>
                                {/* Only uploads can be deleted here; an AI draft is managed on its own page */}
                                {d.doc.source === 'EXTERNAL_FILE' && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.preventDefault()
                                      setToDelete({
                                        documentId: d.documentId,
                                        name: d.name,
                                      })
                                    }}
                                    aria-label={t('request.myDocs.delete', {
                                      name: d.name,
                                    })}
                                    title={t('request.myDocs.delete', {
                                      name: d.name,
                                    })}
                                    className="btn btn-ghost text-fg-muted hover:text-danger !min-h-0 shrink-0 !p-1.5"
                                  >
                                    <Trash2 size={15} aria-hidden="true" />
                                  </button>
                                )}
                              </label>
                              {draftId === d.id &&
                                versions &&
                                versions.length > 1 && (
                                  <div className="bg-accent-soft/60 border-accent border-l-2 px-4 pb-3 pl-11">
                                    <CustomSelect
                                      label={t('request.myDocs.version')}
                                      value={chosenVersion ?? ''}
                                      options={versions.map((v, i) => ({
                                        value: v.id,
                                        label:
                                          t('request.myDocs.versionOption', {
                                            no: v.versionNo,
                                            // AI_DRAFT, EXTERNAL_FILE or EXPERT_REVIEWED (DocumentVersion.VersionType)
                                            kind: t(
                                              v.versionType === 'EXTERNAL_FILE'
                                                ? 'request.myDocs.upload'
                                                : v.versionType ===
                                                    'EXPERT_REVIEWED'
                                                  ? 'request.myDocs.expertReviewed'
                                                  : 'request.myDocs.ai'
                                            ),
                                            at: f.at(v.createdAt),
                                          }) +
                                          (i === 0
                                            ? ` · ${t('request.myDocs.newest')}`
                                            : ''),
                                      }))}
                                      onChange={(value) =>
                                        setPickedVersions((picked) => ({
                                          ...picked,
                                          [d.documentId]: value,
                                        }))
                                      }
                                      className="[&>span]:text-fg-muted flex flex-col gap-1 text-xs"
                                      size="sm"
                                    />
                                  </div>
                                )}
                              {draftId === d.id && versions?.length === 0 && (
                                <p className="text-danger bg-accent-soft/60 border-accent border-l-2 px-4 pb-3 pl-11 text-xs">
                                  {t('request.noVersion')}
                                </p>
                              )}
                            </li>
                          ))}
                          {shownListed.length === 0 && (
                            <li className="text-fg-muted px-4 py-3 text-sm">
                              {t('request.myDocs.none')}
                            </li>
                          )}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
                {!isExpertDemo && (
                  <div className="mt-6 space-y-3">
                    <p className="text-fg-strong flex items-center gap-2 text-sm font-semibold">
                      {t('request.upload.title')}
                      <HelpTip label={t('request.upload.title')}>
                        {t('request.upload.hint')}
                      </HelpTip>
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {/* The app's own calendar (Vietnamese, dd/mm/yyyy), not the browser's; a tax period may end in the future */}
                      <div className="text-fg space-y-1 text-sm">
                        <label htmlFor={`${id}-period-start`}>
                          {t('request.upload.periodStart')}
                        </label>
                        <DatePicker
                          id={`${id}-period-start`}
                          name="periodStart"
                          errorId={`${id}-period-start-error`}
                          max={periodEnd || null}
                          value={periodStart}
                          onChange={setPeriodStart}
                        />
                      </div>
                      <div className="text-fg space-y-1 text-sm">
                        <label htmlFor={`${id}-period-end`}>
                          {t('request.upload.periodEnd')}
                        </label>
                        <DatePicker
                          id={`${id}-period-end`}
                          name="periodEnd"
                          errorId={`${id}-period-end-error`}
                          min={periodStart || undefined}
                          max={null}
                          value={periodEnd}
                          onChange={setPeriodEnd}
                        />
                      </div>
                    </div>
                    <label
                      {...drop.props}
                      // Same drop zone as the template upload in knowledge admin: a soft panel, no dashed frame
                      className={cn(
                        'group flex w-full cursor-pointer flex-col items-center justify-center gap-4 rounded-xl px-5 py-10 text-center transition-colors sm:py-12',
                        drop.over
                          ? 'bg-accent-soft'
                          : 'bg-surface-muted hover:bg-accent-soft/60'
                      )}
                    >
                      <span className="border-border bg-paper text-accent-text grid size-14 place-items-center rounded-xl border">
                        <FileUp size={28} aria-hidden="true" />
                      </span>
                      <span className="text-fg-strong text-base font-semibold">
                        {drop.over
                          ? t('live.files.dropHere')
                          : t('request.upload.dropTitle')}
                      </span>
                      <span className="btn btn-primary group-has-[:focus-visible]:underline">
                        <Upload size={16} aria-hidden="true" />
                        {uploading
                          ? t('live.files.uploading')
                          : t('request.upload.pickShort')}
                      </span>
                      <input
                        type="file"
                        accept={ACCEPT}
                        disabled={uploading || !periodStart || !periodEnd}
                        onChange={(e) => {
                          upload(e.target.files?.[0])
                          e.target.value = ''
                        }}
                        className="sr-only"
                      />
                    </label>
                    {uploadError && (
                      <p role="alert" className="text-danger text-sm">
                        {uploadError}
                      </p>
                    )}
                  </div>
                )}
                {draftError && (
                  <p
                    id={`${id}-draft-error`}
                    role="alert"
                    className="text-danger mt-2 text-sm"
                  >
                    {t('request.draftRequired')}
                  </p>
                )}
              </fieldset>

              <div className="mt-8">
                <FormField
                  label={t('request.scope')}
                  htmlFor={`${id}-scope`}
                  help={t('request.scopeHint')}
                  error={scopeError ? t('live.scopeRequired') : undefined}
                  errorId={`${id}-scope-error`}
                >
                  <textarea
                    id={`${id}-scope`}
                    rows={4}
                    maxLength={1000}
                    value={scope}
                    aria-invalid={scopeError}
                    aria-describedby={
                      scopeError ? `${id}-scope-error` : undefined
                    }
                    onChange={(e) => setScope(e.target.value)}
                    className={cn(fieldClass, 'resize-y')}
                  />
                </FormField>
                {isExpertDemo && (
                  <FormField
                    label={t('request.files')}
                    htmlFor={`${id}-files`}
                    help={t('request.filesHint')}
                  >
                    <FilePicker id={`${id}-files`} />
                  </FormField>
                )}
              </div>

              {/* What comes back in each case: the case on the left, the amount on the right, so it scans */}
              {terms && (
                <section
                  aria-labelledby={`${id}-terms`}
                  className="rounded-control border-border mt-8 border text-sm"
                >
                  <h3
                    id={`${id}-terms`}
                    className="text-fg-strong flex items-center gap-2 px-4 pt-3.5 pb-2 font-semibold"
                  >
                    {t('request.terms.title')}
                    <HelpTip label={t('request.workingDaysLabel')}>
                      {t('request.workingDays')}
                    </HelpTip>
                  </h3>
                  <dl className="divide-border-subtle divide-y">
                    {(
                      [
                        [
                          t('request.terms.late', {
                            hours: terms.latePenaltyHours,
                          }),
                          terms.lateRefund,
                        ],
                        [t('request.terms.noDelivery'), terms.noDeliveryRefund],
                        [
                          t('request.terms.noResponse', {
                            days: terms.noResponseDays,
                          }),
                          terms.noResponseRefund,
                        ],
                        [t('request.terms.dispute'), terms.disputeRefund],
                      ] as const
                    ).map(([label, amount]) => (
                      <div
                        key={label}
                        className="flex items-baseline justify-between gap-4 px-4 py-2.5"
                      >
                        <dt className="text-fg">{label}</dt>
                        <dd
                          className={cn(
                            'num shrink-0 text-right font-semibold',
                            amount > 0 ? 'text-fg-strong' : 'text-danger'
                          )}
                        >
                          {amount > 0
                            ? t('request.terms.refund', {
                                amount: f.money(amount),
                              })
                            : t('request.terms.noRefund')}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
              {/* One line to agree to; the refund and outcome details sit in the HelpTip, outside the label so
                  opening it does not tick the box */}
              <div className="rounded-control border-border mt-6 flex items-center gap-2 border p-4 text-sm">
                <label className="flex flex-1 cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    aria-invalid={consentError}
                    aria-describedby={
                      consentError ? `${id}-consent-error` : undefined
                    }
                    className="app-custom-checkbox mt-0.5 shrink-0 focus-visible:!outline-none"
                  />
                  <span>
                    <Trans
                      t={t}
                      i18nKey="request.consent"
                      components={{
                        b: <strong className="text-fg-strong font-semibold" />,
                      }}
                    />
                  </span>
                </label>
                <HelpTip label={t('request.consentHelpLabel')}>
                  {t('request.consentHelp')}
                </HelpTip>
              </div>
              {consentError && (
                <p
                  id={`${id}-consent-error`}
                  role="alert"
                  className="text-danger mt-2 text-sm"
                >
                  {t('request.consentRequired')}
                </p>
              )}

              {!isExpertDemo && <PendingRefundNote />}
              {sendError && (
                <p role="alert" className="text-danger mt-4 text-sm">
                  {sendError}
                </p>
              )}
              <div className="mt-8 flex justify-end">
                <button
                  type="submit"
                  disabled={sending}
                  aria-busy={sending}
                  className="btn btn-press btn-primary disabled:opacity-60 max-sm:w-full"
                >
                  {sending
                    ? t('request.sending')
                    : fee == null
                      ? t('request.submit')
                      : t('request.submitHold', { amount: f.money(fee) })}
                </button>
              </div>
            </form>

            <aside className="min-w-0 space-y-6 max-lg:order-first">
              <section className="paper p-5" aria-labelledby="req-summary">
                <h2 id="req-summary" className="eyebrow font-sans">
                  {t('request.summary')}
                </h2>
                <div className="mt-4 flex items-center gap-3">
                  <Initials
                    text={initialsOf(bio.displayName)}
                    color="var(--color-accent-soft)"
                    className="!text-accent-text"
                  />
                  <div className="min-w-0">
                    <p className="text-fg-strong font-semibold">
                      {bio.displayName}
                    </p>
                    <p className="text-fg-muted truncate text-sm">
                      {bio.headline}
                    </p>
                  </div>
                </div>
                {/* The service as a tag, the fee in an accent band: the two facts the client checks before paying */}
                <dl className="mt-5 space-y-3 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-fg-muted shrink-0">
                      {t('meta.service')}
                    </dt>
                    <dd className="bg-sunken text-fg-strong min-w-0 truncate rounded-full px-2.5 py-0.5 text-xs font-medium">
                      {service.serviceName}
                    </dd>
                  </div>
                  <div className="rounded-control bg-accent-soft flex items-baseline justify-between gap-4 px-4 py-3">
                    <dt className="text-accent-text font-semibold">
                      {t('meta.fee')}
                    </dt>
                    <dd className="num text-accent-text text-h2 font-semibold">
                      {service.price == null
                        ? t('request.priceOnRequest')
                        : f.money(Number(service.price))}
                    </dd>
                  </div>
                </dl>
              </section>

              <section aria-labelledby="req-next" className="paper p-5">
                <div className="flex items-center gap-2">
                  <h2 id="req-next" className="eyebrow font-sans">
                    {t('request.nextTitle')}
                  </h2>
                  <HelpTip label={t('request.workingDaysLabel')}>
                    {t('request.workingDays')}
                  </HelpTip>
                </div>
                <ol className="mt-4 space-y-4">
                  {(['s1', 's2', 's3'] as const).map((k, i) => (
                    <li key={k} className="flex gap-3 text-sm">
                      <span className="num border-border-control text-fg-strong grid size-6 shrink-0 place-items-center rounded-full border text-xs font-semibold">
                        {i + 1}
                      </span>
                      <span className="pt-0.5">
                        <span className="text-fg-strong block">
                          <Trans
                            t={t}
                            i18nKey={`request.steps.${k}`}
                            components={{
                              b: (
                                <strong className="text-accent-text font-semibold" />
                              ),
                            }}
                          />
                        </span>
                        <span className="text-fg-muted block text-xs">
                          {t(`request.steps.${k}Note`)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            </aside>
          </div>
        </>
      )}
      {toDelete && (
        <Modal
          title={t('request.myDocs.deleteTitle')}
          description={t('request.myDocs.deleteBody', { name: toDelete.name })}
          onClose={() => setToDelete(null)}
          preventClose={deleting}
          footer={
            <>
              <button
                type="button"
                autoFocus
                onClick={() => setToDelete(null)}
                disabled={deleting}
                className="btn btn-press btn-secondary"
              >
                {t('common:actions.cancel')}
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                disabled={deleting}
                className="btn btn-press btn-danger disabled:opacity-60"
              >
                {t('request.myDocs.deleteConfirm')}
              </button>
            </>
          }
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </>
  )
}
