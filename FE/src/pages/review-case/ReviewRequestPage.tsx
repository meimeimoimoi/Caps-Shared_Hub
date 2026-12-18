import { ListSearchInput } from '@/components/ui/forms/list-toolbar'
import { useCallback, useId, useState, type FormEvent } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { usePageTitle } from '@/hooks/usePageTitle'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  CircleCheck,
  ChevronDown,
  CreditCard,
  Eye,
  LoaderCircle,
  CircleAlert,
  FilePlus2,
  FileText,
  FileUp,

  Trash2,
  Upload,
} from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { FormField } from '@/components/ui/forms/form-field'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { PageHeader } from '@/components/ui/layout/page-header'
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
  FilePreview,
  type PreviewFile,
} from '@/features/review-case/components/FilePreview'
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
  downloadDocumentVersion,
  getBookingTerms,
  getReviewCase,
  getDocumentVersions,
  getMyDocuments,
  listReviewCases,
  listTemplates,
  SERVICE_CONTRACT_VERSION,
  uploadDocument,
  type UploadedDocument,
  type UploadTemplateOption,
} from '@/features/review-case/api/reviewCaseApi'
import { TemplateLayout } from '@/features/drafting/components/TemplateLayout'
import { fieldText } from '@/features/review-case/components/fieldText'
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
  const retryId = params.get('retry')
  const retryRequest = useQuery({
    queryKey: ['private', 'review-request-retry', retryId],
    queryFn: ({ signal }) => getReviewCase(retryId!, signal),
    enabled: Boolean(retryId) && !isExpertDemo,
  })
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
  const [uploadedParseStatus, setUploadedParseStatus] = useState<'success' | 'failed' | null>(null)
  const [uploadedExtractedText, setUploadedExtractedText] = useState<string | null>(null)
  const [uploadedParsedContent, setUploadedParsedContent] = useState<Record<string, unknown> | null>(null)
  const [uploadedTemplate, setUploadedTemplate] = useState<UploadTemplateOption | null>(null)
  const [showTemplatePreview, setShowTemplatePreview] = useState(false)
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
  const shownDocuments = drafts.filter((d) => d.id !== uploaded?.id).filter((d) =>
    d.name.toLowerCase().includes(docQuery.trim().toLowerCase())
  )
  const [periodStart, setPeriodStart] = useState(`${TAX_YEAR}-01-01`)
  const [periodEnd, setPeriodEnd] = useState(`${TAX_YEAR}-12-31`)
  const [parsing, setParsing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [uploadNotice, setUploadNotice] = useState<string | null>(null)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null)
  const templates = useQuery({
    queryKey: ['private', 'templates'],
    queryFn: ({ signal }) => listTemplates(signal),
    enabled: !isExpertDemo,
  }).data
  const toMessage = useCaseError()
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [draftId, setDraftId] = useState<string>(retryId ? versionId ?? '' : '')
  const [documentsOpen, setDocumentsOpen] = useState(false)
  const [previewing, setPreviewing] = useState<PreviewFile | null>(null)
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
  const [editedScope, setScope] = useState<string | null>(null)
  const scope = editedScope ?? retryRequest.data?.problemDescription ?? ''
  const [editedOutcome, setOutcome] = useState<string | null>(null)
  const expectedOutcome = editedOutcome ?? retryRequest.data?.expectedOutcome ?? ''
  const [consent, setConsent] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const draftError = submitted && !draftId
  const consentError = submitted && !consent
  const scopeError = !isExpertDemo && submitted && !scope.trim()
  const fee = service?.price == null ? null : Number(service.price)

  usePageTitle(t('request.title'))

  // The uploaded file becomes version 1 of a new document and is chosen for this request
  const upload = async (file: File | undefined) => {
    if (!file) return
    setUploadError(null)
    setUploadNotice(null)
    setUploadedParseStatus(null)
    setUploadedExtractedText(null)
    setUploadedParsedContent(null)
    setUploadedTemplate(null)
    setShowTemplatePreview(false)
    if (file.size > MAX_BYTES)
      return setUploadError(t('errors.ATTACHMENT_TOO_LARGE'))

    let parsedContent: Record<string, unknown> | null = null
    let matchedTemplate: UploadTemplateOption | null = null
    const lowerName = file.name.toLowerCase()
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf')
    const isDocx =
      file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.docx')

    if (isPdf || isDocx) {
      setParsing(true)
      try {
        if (isPdf) {
          const { extractPdfDraft } = await import(
            '@/features/review-case/utils/pdfParser'
          )
          const res = await extractPdfDraft(file)
          parsedContent = res.draftContent
          if (res.isScanned) {
            setUploadNotice(t('request.upload.scanNotice'))
            setUploadedParseStatus(null)
          } else if (!parsedContent) {
            setUploadNotice(t('request.upload.unstructuredNotice'))
            setUploadedParseStatus('failed')
          } else {
            setUploadedParseStatus('success')
          }
          // Store the extracted text
          setUploadedExtractedText(res.extractedText)
        } else {
          const { extractDocxDraft } = await import(
            '@/features/review-case/utils/extractDraft'
          )
          const res = await extractDocxDraft(file)
          parsedContent = res.parsedContent
          if (!parsedContent) {
            setUploadNotice(t('request.upload.unstructuredNotice'))
            setUploadedParseStatus('failed')
          } else {
            setUploadedParseStatus('success')
          }
          // Store the extracted text
          setUploadedExtractedText(res.extractedText)
        }
        const chosenTemplate = selectedTemplateId
          ? templates?.find((tpl) => tpl.id === selectedTemplateId)
          : undefined
        if (chosenTemplate && chosenTemplate.fields.length > 0) {
          const { mapDraftToTemplateFields } = await import(
            '@/features/review-case/utils/extractDraft'
          )
          parsedContent = mapDraftToTemplateFields(
            parsedContent,
            chosenTemplate.fields
          )
          matchedTemplate = chosenTemplate
        }
      } catch {
        parsedContent = null
        setUploadNotice(t('request.upload.parseErrorNotice'))
        setUploadedParseStatus('failed')
      } finally {
        setParsing(false)
      }
    }

    setUploading(true)
    uploadDocument(
      file,
      file.name.slice(0, 200),
      periodStart,
      periodEnd,
      parsedContent,
      selectedTemplateId ?? null
    )
      .then((v) => {
        setUploaded({ id: v.id, documentId: v.documentId, name: file.name })
        setUploadedParsedContent(parsedContent)
        setUploadedTemplate(matchedTemplate)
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
        if (uploaded?.documentId === documentId) {
          setUploaded(null)
          setUploadedParseStatus(null)
          setUploadedExtractedText(null)
          setUploadedParsedContent(null)
          setUploadedTemplate(null)
          setShowTemplatePreview(false)
        }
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
    (files) => {
      void upload(files[0])
    },
    parsing || uploading || !periodStart || !periodEnd
  )

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (retryId && !retryRequest.data && !isExpertDemo) return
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
      expectedOutcome: expectedOutcome.trim() || null,
      expectedFee: service.price == null ? null : Number(service.price),
      // Sent only once the consent box is ticked (checked above)
      contractVersion: SERVICE_CONTRACT_VERSION,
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
    <div className="[&_.paper]:border-border-subtle min-w-0 [&_.paper]:rounded-xl [&_.paper]:border [&_.paper]:shadow-none [&_h2]:font-sans [&_h3]:font-sans">
      <nav
        aria-label={t('request.title')}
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

      {retryId && !isExpertDemo && retryRequest.isError ? (
        <div role="alert" className="paper mx-auto max-w-lg p-8 text-center">
          <p className="text-fg-strong font-semibold">{t('request.retryLoadError')}</p>
          <button type="button" className="btn btn-primary mt-6" onClick={() => void retryRequest.refetch()}>{t('retry')}</button>
        </div>
      ) : query.isPending || (retryId && !isExpertDemo && retryRequest.isPending) ? (
        <div
          role="status"
          aria-label={t('common:loading')}
          className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]"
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
          <PageHeader
            title={t('request.title')}
            help={t(retryId ? 'request.retryHint' : 'request.lead')}
            className="mb-6 [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[27px]!"
          />

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <form
              noValidate
              onSubmit={submit}
              className="min-w-0 space-y-5"
            >
              <div className="paper p-5 md:p-6">
                <fieldset
                  aria-describedby={draftError ? `${id}-draft-error` : undefined}
                >
                  <legend className="text-fg-strong mb-4 font-sans text-base font-semibold">
                    {t('request.drafts')}
                    <span className="text-danger ml-1" aria-hidden="true">*</span>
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
                      <div className="space-y-3">
                        <div
                          onBlur={(event) => {
                            if (!event.currentTarget.contains(event.relatedTarget)) setDocumentsOpen(false)
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              event.preventDefault()
                              setDocumentsOpen(false)
                              event.currentTarget.querySelector<HTMLButtonElement>('[aria-expanded]')?.focus()
                            }
                          }}
                        >
                          <button
                            type="button"
                            aria-expanded={documentsOpen}
                            aria-controls={`${id}-document-options`}
                            onClick={() => setDocumentsOpen((open) => !open)}
                            className="text-fg-strong hover:bg-sunken flex min-h-14 w-full items-center gap-3 rounded-lg border-0 px-4 py-3 text-left text-sm focus-visible:!outline-none focus-visible:!shadow-none focus-visible:bg-accent-soft"
                          >
                            <FileText size={19} className="text-accent-text shrink-0" aria-hidden="true" />
                            <span className="min-w-0 flex-1 break-words font-medium">{drafts.find((d) => d.id === draftId)?.name ?? t('request.myDocs.choose')}</span>
                            <ChevronDown size={18} className={cn('text-accent-text shrink-0 transition-transform duration-300 motion-reduce:transition-none', documentsOpen && 'rotate-180')} aria-hidden="true" />
                          </button>
                          <div
                            id={`${id}-document-options`}
                            inert={!documentsOpen}
                            className={cn('grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none', documentsOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}
                          >
                            <div className="min-h-0 overflow-hidden">
                              <div className="py-3">
                                <ListSearchInput label={t('request.myDocs.search')} value={docQuery} onChange={(event) => setDocQuery(event.target.value)} placeholder={t('request.myDocs.search')} />
                              </div>
                              <ul className="max-h-64 overflow-y-auto overscroll-contain p-1">
                                {shownDocuments.map((d) => {
                                  const doc = listed.find((item) => item.id === d.id)?.doc
                                  return (
                                    <li key={d.id} className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        aria-pressed={draftId === d.id}
                                        onClick={(event) => {
                                          setDraftId(d.id)
                                          setDocQuery('')
                                          setDocumentsOpen(false)
                                          event.currentTarget.closest('[id]')?.parentElement?.querySelector<HTMLButtonElement>('[aria-expanded]')?.focus()
                                        }}
                                        className={cn('hover:bg-accent-soft focus-visible:bg-accent-soft flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left', draftId === d.id && 'bg-accent-soft')}
                                      >
                                        <FileText size={18} className="text-fg-muted shrink-0" aria-hidden="true" />
                                        <span className="min-w-0 flex-1">
                                          <span className="text-fg-strong block break-words text-sm font-medium">{d.name}</span>
                                          {doc && <span className="text-fg-muted mt-1 block text-xs">
                                            {t(doc.source === 'TEMPLATE' ? 'request.myDocs.ai' : 'request.myDocs.upload')}
                                            {doc.createdAt && ` · ${f.at(doc.createdAt)}`}
                                            {doc.periodStart && doc.periodEnd && ` · ${fullYear(doc.periodStart, doc.periodEnd) ? t('request.myDocs.year', { year: fullYear(doc.periodStart, doc.periodEnd) }) : t('request.myDocs.period', { from: dayOf(doc.periodStart), to: dayOf(doc.periodEnd) })}`}
                                          </span>}
                                        </span>
                                        {draftId === d.id && <CircleCheck size={18} className="text-accent-text shrink-0" aria-hidden="true" />}
                                      </button>
                                      {'documentId' in d && (
                                        <button
                                          type="button"
                                          aria-label={t('live.files.preview', { name: d.name })}
                                          title={t('live.files.preview', { name: d.name })}
                                          onClick={() =>
                                            setPreviewing({
                                              key: d.id,
                                              // A title may already end in a dot ("03.")
                                              name: `${d.name.replace(/\.+$/, '')}.docx`,
                                              // A handed-off or chosen version is shown as is; otherwise the newest one
                                              load: async () => {
                                                const version =
                                                  listed.some((l) => l.id === d.id)
                                                    ? (d.id === chosenListed?.id && chosenVersion) ||
                                                    (await getDocumentVersions(d.documentId))[0]?.id
                                                    : d.id
                                                if (!version) throw new Error(t('request.noVersion'))
                                                return downloadDocumentVersion(d.documentId, version)
                                              },
                                            })
                                          }
                                          className="btn btn-ghost !size-11 shrink-0 !p-0"
                                        >
                                          <Eye size={18} aria-hidden="true" />
                                        </button>
                                      )}
                                    </li>
                                  )
                                })}
                                {shownDocuments.length === 0 && <li className="text-fg-muted px-3 py-4 text-sm">{t('request.myDocs.none')}</li>}
                              </ul>
                            </div>
                          </div>
                        </div>
                        {chosenListed && versions && versions.length > 1 && (
                          <CustomSelect
                            label={t('request.myDocs.version')}
                            value={chosenVersion ?? ''}
                            options={versions.map((v, i) => ({ value: v.id, label: t('request.myDocs.versionOption', { no: v.versionNo, kind: t(v.versionType === 'EXTERNAL_FILE' ? 'request.myDocs.upload' : v.versionType === 'EXPERT_REVIEWED' ? 'request.myDocs.expertReviewed' : 'request.myDocs.ai'), at: f.at(v.createdAt) }) + (i === 0 ? ` · ${t('request.myDocs.newest')}` : '') }))}
                            onChange={(value) => setPickedVersions((picked) => ({ ...picked, [chosenListed.documentId]: value }))}
                          />
                        )}
                        {previewing && (
                          <FilePreview
                            files={[previewing]}
                            index={0}
                            onIndex={() => undefined}
                            // The client's own document: downloadable, so the expert's view-only guard stays off
                            onDownload={(file) =>
                              void file.load().then((blob) => {
                                const link = document.createElement('a')
                                link.href = URL.createObjectURL(blob)
                                link.download = file.name
                                link.click()
                                URL.revokeObjectURL(link.href)
                              })
                            }
                            onClose={() => setPreviewing(null)}
                          />
                        )}
                        {chosenListed && versions?.length === 0 && <p className="text-danger text-sm" role="alert">{t('request.noVersion')}</p>}
                      </div>
                    </div>
                  )}
                  {!isExpertDemo && (
                    <div className="mt-6 space-y-3">
                      <div className="text-fg-strong flex items-center gap-2 text-sm font-semibold">
                        {t('request.upload.title')}
                        <HelpTip label={t('request.upload.title')}>
                          {t('request.upload.hint')}
                        </HelpTip>
                      </div>
                      {templates && templates.length > 0 && (
                        <CustomSelect
                          label={t('request.upload.template')}
                          value={selectedTemplateId ?? ''}
                          options={templates.map((tpl) => ({ value: tpl.id, label: `${tpl.code} — ${tpl.name}` }))}
                          onChange={(value) => setSelectedTemplateId(value || null)}
                          placeholder={t('request.upload.templatePlaceholder')}
                        />
                      )}
                      <div className="grid gap-3 sm:grid-cols-2">
                        {/* The app's own calendar (Vietnamese, dd/mm/yyyy), not the browser's; a tax period may end in the future */}
                        <div className="text-fg space-y-1 text-sm">
                          <label htmlFor={`${id}-period-start`}>
                            {t('request.upload.periodStart')}
                            <span className="text-danger ml-1" aria-hidden="true">*</span>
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
                            <span className="text-danger ml-1" aria-hidden="true">*</span>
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
                        className={cn(
                          'group focus-within:outline-accent flex w-full cursor-pointer flex-col items-center justify-center gap-4 rounded-xl px-5 py-10 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2 sm:py-12',
                          drop.over
                            ? 'bg-accent-soft'
                            : 'bg-accent-soft/60 hover:bg-accent-soft'
                        )}
                      >
                        <span className="border-border bg-paper text-accent-text grid size-14 place-items-center rounded-xl border">
                          <FileUp size={28} aria-hidden="true" />
                        </span>
                        <span className="text-fg-strong text-base font-semibold">
                          {drop.over
                            ? t('live.files.dropHere')
                            : t('live.files.evidence.dropTitle')}
                        </span>
                        <span className="btn btn-primary group-has-[:focus-visible]:underline">
                          <Upload size={16} aria-hidden="true" />
                          {parsing
                            ? t('request.upload.reading')
                            : uploading
                              ? t('live.files.uploading')
                              : t('request.upload.pickShort')}
                        </span>
                        <span
                          id={`${id}-upload-hint`}
                          className="text-fg rounded-md px-3 py-1 text-sm leading-relaxed font-medium"
                        >
                          {t('live.files.hint')}
                        </span>
                        <input
                          type="file"
                          accept={ACCEPT}
                          aria-describedby={`${id}-upload-hint`}
                          disabled={parsing || uploading || !periodStart || !periodEnd}
                          onChange={(e) => {
                            void upload(e.target.files?.[0])
                            e.target.value = ''
                          }}
                          className="sr-only"
                        />
                      </label>
                      <div aria-live="polite" aria-atomic="true">
                        {parsing || uploading ? (
                          <div role="status" className="text-accent-text flex items-center gap-2 rounded-lg bg-accent-soft p-4 text-sm font-medium">
                            <LoaderCircle size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
                            {parsing
                              ? t('request.upload.reading')
                              : t('live.files.uploading')}
                          </div>
                        ) : uploaded && (
                          <div className={cn('border-border-subtle bg-paper rounded-xl border p-5 md:p-6', draftId === uploaded.id ? 'border-success/30 bg-success-soft' : '')}>
                            <div className="flex items-start justify-between gap-4">
                              <div className="min-w-0 flex-1">
                                <h3 className="text-fg-strong font-sans text-lg font-semibold break-words">{uploaded.name}</h3>
                                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                                  <span className={cn('ep-status max-w-full shrink-0 tracking-normal break-words whitespace-normal normal-case before:hidden', uploadedParseStatus === 'success' ? 'ep-status-accent' : 'ep-status-neutral')}>
                                    {uploadedParseStatus === 'success'
                                      ? t('request.upload.parsed')
                                      : t('request.upload.parseFailed')}
                                  </span>
                                  <span className="text-fg-muted">
                                    {t(draftId === uploaded.id ? 'request.upload.readySelected' : 'request.upload.ready')}
                                  </span>
                                </div>
                              </div>
                              <input type="radio" name="draft" id={`${id}-uploaded`} checked={draftId === uploaded.id} onChange={() => setDraftId(uploaded.id)} className="accent-accent size-4 shrink-0 mt-1" />
                            </div>
                            <label htmlFor={`${id}-uploaded`} className="sr-only">{uploaded.name}</label>
                            <button
                              type="button"
                              className="btn btn-ghost shrink-0"
                              aria-label={t('live.files.preview', { name: uploaded.name })}
                              title={t('live.files.preview', { name: uploaded.name })}
                              onClick={() => {
                                if (
                                  uploadedParseStatus === 'success' &&
                                  uploadedTemplate &&
                                  uploadedParsedContent
                                ) {
                                  setShowTemplatePreview(true)
                                } else if (uploadedExtractedText) {
                                  setPreviewing({
                                    key: uploaded.id,
                                    name: uploaded.name,
                                    load: async () => {
                                      // Return a blob with the extracted text
                                      return new Blob([uploadedExtractedText], { type: 'text/plain' })
                                    },
                                  })
                                } else {
                                  setPreviewing({
                                    key: uploaded.id,
                                    name: uploaded.name,
                                    load: async () => {
                                      return downloadDocumentVersion(uploaded.documentId, uploaded.id)
                                    },
                                  })
                                }
                              }}
                            >
                              <Eye size={18} aria-hidden="true" />
                            </button>
                            <button type="button" className="btn btn-ghost shrink-0" aria-label={t('request.myDocs.delete', { name: uploaded.name })} onClick={() => setToDelete({ documentId: uploaded.documentId, name: uploaded.name })}>
                              <Trash2 size={17} aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                      {uploaded &&
                        uploadedParseStatus === 'success' &&
                        uploadedTemplate &&
                        uploadedParsedContent &&
                        showTemplatePreview && (
                          <Modal
                            title={uploaded.name}
                            size="xl"
                            closeOnBackdrop
                            onClose={() => setShowTemplatePreview(false)}
                          >
                            <div className="mt-4">
                              <TemplateLayout
                                template={{
                                  id: uploadedTemplate.versionId,
                                  templateId: uploadedTemplate.id,
                                  version: 0,
                                  title: uploadedTemplate.name,
                                  description: '',
                                  category: '',
                                  status: 'ACTIVE',
                                  updatedAt: '',
                                  fields: uploadedTemplate.fields,
                                  hasFile: true,
                                }}
                                input={Object.fromEntries(
                                  Object.entries(uploadedParsedContent).map(([k, v]) => [
                                    k,
                                    fieldText(v),
                                  ])
                                )}
                                scroll
                                disabled
                              />
                            </div>
                          </Modal>
                        )}
                      {uploadNotice && (
                        <p
                          role="status"
                          className="border-warning/40 bg-warning-soft text-fg rounded-lg border px-3 py-2 text-sm"
                        >
                          {uploadNotice}
                        </p>
                      )}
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
                    required={!isExpertDemo}
                    htmlFor={`${id}-scope`}
                    help={t('request.scopeHint')}
                    error={scopeError ? t('live.scopeRequired') : undefined}
                    errorId={`${id}-scope-error`}
                  >
                    <textarea
                      id={`${id}-scope`}
                      required={!isExpertDemo}
                      rows={4}
                      maxLength={1000}
                      value={scope}
                      aria-invalid={scopeError}
                      aria-describedby={
                        scopeError ? `${id}-scope-error` : undefined
                      }
                      onChange={(e) => setScope(e.target.value)}
                      className={cn(
                        fieldClass,
                        'resize-y rounded-lg !shadow-none focus:!border-border-control focus:!outline-none focus-visible:!outline-none focus:!shadow-none focus-visible:!shadow-none'
                      )}
                    />
                  </FormField>
                  {retryRequest.data?.expectedOutcome && (
                    <FormField label={t('request.retryOutcome')} htmlFor={`${id}-outcome`}>
                      <textarea
                        id={`${id}-outcome`}
                        rows={3}
                        value={expectedOutcome}
                        onChange={(e) => setOutcome(e.target.value)}
                        className={cn(fieldClass, 'resize-y rounded-lg !shadow-none focus:!border-border-control focus:!outline-none focus-visible:!outline-none focus:!shadow-none focus-visible:!shadow-none')}
                      />
                    </FormField>
                  )}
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

              </div>
              {/* What comes back in each case: the case on the left, the amount on the right, so it scans */}
              {terms && (
                <section aria-labelledby={`${id}-terms`} className="paper p-5 text-sm md:p-6">
                  <h2 id={`${id}-terms`} className="text-fg-strong mb-3 flex items-center gap-2 text-base font-semibold">
                    {t('request.terms.title')}
                    <HelpTip label={t('request.workingDaysLabel')}>
                      {t('request.workingDays')}
                    </HelpTip>
                  </h2>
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
                        className="flex flex-wrap items-baseline justify-between gap-2 py-3"
                      >
                        <dt className="text-fg"><Trans defaults={label} components={{ keyword: <span className="text-accent-text" /> }} /></dt>
                        <dd
                          className={cn(
                            'num shrink-0 text-right font-semibold',
                            'text-accent-text'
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

              <div className="paper flex flex-wrap items-center justify-between gap-4 p-5 md:p-6">
                {/* One line to agree to; the refund and outcome details sit in the HelpTip, outside the label so
                  opening it does not tick the box */}
                <div className="flex min-w-0 flex-1 basis-64 items-center gap-2 text-sm">
                  <label className="flex cursor-pointer items-start gap-3">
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
                          b: <strong className="text-accent-text font-semibold no-underline" />,
                          // An interactive child: clicking it opens the contract without ticking the box
                          contract: (
                            <a
                              href="/contract"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-accent-text focus-visible:outline-accent-text rounded-sm font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2"
                            />
                          ),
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
                    className="text-danger order-3 w-full text-sm"
                  >
                    {t('request.consentRequired')}
                  </p>
                )}

                {sendError && (
                  <p role="alert" className="text-danger mt-4 text-sm">
                    {sendError}
                  </p>
                )}
                <div className="shrink-0 max-sm:w-full">
                  <button
                    type="submit"
                    disabled={sending}
                    aria-busy={sending}
                    className="btn btn-press btn-primary min-h-11 disabled:opacity-60 max-sm:h-auto max-sm:w-full max-sm:py-3 max-sm:text-center max-sm:whitespace-normal"
                  >
                    {sending ? (
                      <LoaderCircle
                        size={16}
                        aria-hidden="true"
                        className="shrink-0 animate-spin motion-reduce:animate-none"
                      />
                    ) : (
                      <CreditCard
                        size={18}
                        aria-hidden="true"
                        className="shrink-0"
                      />
                    )}
                    <span className="min-w-0">
                      {t(fee == null ? 'request.submit' : 'request.submitPayment')}
                    </span>
                  </button>
                </div>
              </div>
            </form>

            <aside className="min-w-0 space-y-5 max-xl:order-first">
              <section className="paper p-5" aria-labelledby="req-summary">
                <div className="flex items-center gap-3">
                  <Initials
                    text={initialsOf(bio.displayName)}
                    color="var(--color-accent-soft)"
                    className="!text-accent-text"
                  />
                  <h2 id="req-summary" className="text-fg-strong min-w-0 break-words font-sans text-base font-semibold">
                    {bio.displayName}
                  </h2>
                </div>
                <dl className="border-border-subtle mt-4 border-t pt-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <dt className="text-fg flex items-center gap-1.5">
                      {t('meta.fee')}
                      {!isExpertDemo && <PendingRefundNote iconOnly />}
                    </dt>
                    <dd className="num text-accent-text text-xl font-semibold">
                      {service.price == null ? t('request.priceOnRequest') : f.money(Number(service.price))}
                    </dd>
                  </div>
                </dl>
              </section>

              <section aria-labelledby="req-next" className="paper p-5">
                <div className="flex items-center gap-2">
                  <h2 id="req-next" className="text-fg-strong font-sans text-base font-semibold">
                    {t('request.nextTitle')}
                  </h2>
                  <HelpTip label={t('request.nextTitle')}>
                    <ol>
                      {(['s1', 's2', 's3'] as const).map((key) => (
                        <li key={key}>
                          <Trans t={t} i18nKey={`request.steps.${key}`} components={{ b: <strong /> }} />
                          {' · '}{t(`request.steps.${key}Note`)}
                        </li>
                      ))}
                    </ol>
                    <p>{t('request.workingDays')}</p>
                  </HelpTip>
                </div>
                <ol className="divide-border-subtle mt-3 divide-y">
                  {(['payment', 'review', 'result'] as const).map((key, index) => (
                    <li key={key} className="flex items-center gap-3 py-3 last:pb-0">
                      <span className="bg-accent-soft text-accent-text grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums" aria-hidden="true">
                        {index + 1}
                      </span>
                      <span className="text-fg-strong text-sm font-medium"><Trans t={t} i18nKey={`request.stepsCompact.${key}`} components={{ keyword: <span className="text-accent-text" /> }} /></span>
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
    </div>
  )
}
