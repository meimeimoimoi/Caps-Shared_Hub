import { RequiredMark } from '@/components/ui/forms/required-mark'
import { ListSearchInput } from '@/components/ui/forms/list-toolbar'
import { useCallback, useId, useState, type FormEvent } from 'react'
import { readLegal } from '@/features/legal/api/legal'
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
import { PageHeader } from '@/components/ui/layout/page-header'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { usePublicExpert } from '@/features/marketplace/hooks/useMarketplace'
import { TemplateLayout } from '@/features/drafting/components/TemplateLayout'
import type { InputValues, TemplateVersion } from '@/features/drafting/types'
import { priceForType, priceRange } from '@/features/marketplace/model'
import { FilePicker, Initials } from '@/features/review-case/components/CaseUi'
import {
  FilePreview,
  type PreviewFile,
} from '@/features/review-case/components/FilePreview'
import { fieldText } from '@/features/review-case/components/fieldText'
import {
  ACCEPT,
  MAX_BYTES,
} from '@/features/review-case/components/CaseAttachments'
import { DocumentErasureDialog } from '@/features/review-case/components/DocumentErasureDialog'
import { useFileDrop } from '@/features/review-case/hooks/useFileDrop'
import { isTaxAllocation } from '@/features/review-case/utils/taxAllocationTable'
import {
  checkDocumentTemplate,
  checkDocumentTemplateTitle,
} from '@/features/review-case/utils/documentTemplateCode'
import { filingParts, taxPeriod } from '@/features/review-case/mapper'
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
  getErasureAvailability,
  listReviewCases,
  listTemplates,
  SERVICE_CONTRACT_VERSION,
  uploadDocument,
  type UploadedDocument,
} from '@/features/review-case/api/reviewCaseApi'
import {
  reviewCaseKeys,
  useCaseError,
} from '@/features/review-case/hooks/useReviewCases'
import {
  getDocumentTypes,
  getPublishedChecklists,
} from '@/features/review-checklists/api/reviewChecklistApi'
import { DossierFields } from '@/features/review-checklists/components/DossierFields'
import {
  answersOf,
  toBookingAnswer,
  type DossierAnswers,
} from '@/features/review-checklists/dossier'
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
  'AWAITING_FIX',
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

// Only until the open years are loaded, and for the demo
const CURRENT_YEAR = new Date().getFullYear()

// At most 15 months, the same rule as Document.MaxPeriodMonths
const overMaxPeriod = (start: string, end: string) => {
  const limit = new Date(`${start}T00:00:00Z`)
  limit.setUTCMonth(limit.getUTCMonth() + 15)
  return end >= limit.toISOString().slice(0, 10)
}
const documentExtensions = new Map([
  ['application/pdf', '.pdf'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.docx',
  ],
])

// Moves keyboard and screen-reader users to the second step once it opens
const focusOnMount = (el: HTMLElement | null) => el?.focus()

export default function ReviewRequestPage() {
  const { t } = useTranslation(['reviewCase', 'common', 'admin'])
  const f = useCaseFormat()
  const id = useId()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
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

  const documentId = params.get('document')
  // The draft handoff and Marketplace pass the version as draftVersion; version is kept for older links
  const versionId = params.get('draftVersion') ?? params.get('version')
  const [uploaded, setUploaded] = useState<
    | (UploadedDocument & {
        name: string
        periodStart: string
        periodEnd: string
        parsedPreview: { template: TemplateVersion; input: InputValues } | null
      })
    | null
  >(null)
  const [requiresErasure, setRequiresErasure] = useState(false)
  const availability = useQuery({
    queryKey: ['private', 'erasure-availability'],
    queryFn: ({ signal }) => getErasureAvailability(signal),
    enabled: import.meta.env.DEV && !isExpertDemo,
    staleTime: 300_000,
    retry: false,
  })
  const erasureEnabled =
    import.meta.env.DEV &&
    !isExpertDemo &&
    (availability.data?.enabled || requiresErasure)
  const [erasureDocumentId, setErasureDocumentId] = useState<string | null>(
    null
  )
  const myDocumentsQuery = useQuery({
    queryKey: ['private', 'my-documents'],
    queryFn: ({ signal }) => getMyDocuments(signal),
    enabled: !isExpertDemo,
  })
  const myDocuments = myDocumentsQuery.data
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
  // Null until the client types one; a handed-off document starts with its own period
  const [periodStart, setPeriodStart] = useState<string | null>(null)
  const [periodEnd, setPeriodEnd] = useState<string | null>(null)
  const [parsing, setParsing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [uploadNotice, setUploadNotice] = useState<string | null>(null)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(
    null
  )
  const {
    data: templates,
    isPending: templatesPending,
    isError: templatesError,
  } = useQuery({
    queryKey: ['private', 'templates'],
    queryFn: ({ signal }) => listTemplates(signal),
    enabled: !isExpertDemo,
  })
  const toMessage = useCaseError()
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  // A handed-off draft (or the retried case's version) is chosen from the start
  const [draftId, setDraftId] = useState<string>(versionId ?? '')
  const [documentsOpen, setDocumentsOpen] = useState(false)
  const [previewing, setPreviewing] = useState<PreviewFile | 'parsed' | null>(
    null
  )
  const uploadedFile = uploaded && {
    key: uploaded.id,
    name: uploaded.name,
    load: () => downloadDocumentVersion(uploaded.documentId, uploaded.id),
  }
  // A listed document loads its versions once chosen; the client picks one, their own newest is preselected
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
    ? (pickedVersions[chosenListed.documentId] ??
      // The client's own newest version, not a past expert's result; that one stays a manual pick
      (
        versions?.find((v) => v.versionType !== 'EXPERT_REVIEWED') ??
        versions?.[0]
      )?.id)
    : undefined

  // The supporting documents asked for depend on the tax year of the chosen document and on its type
  const checklists = useQuery({
    queryKey: ['private', 'published-checklists'],
    queryFn: async ({ signal }) => {
      const [types, lists] = await Promise.all([
        getDocumentTypes(signal),
        getPublishedChecklists(signal),
      ])
      return { types, lists }
    },
    enabled: !isExpertDemo,
  })
  const chosen = drafts.find((d) => d.id === draftId)
  const chosenDocumentId =
    chosen && 'documentId' in chosen ? chosen.documentId : null
  const periodOf = (docId: string | null) =>
    docId && uploaded?.documentId === docId
      ? uploaded
      : myDocuments?.find((d) => d.id === docId)
  // The period shown is the chosen document's own; typing another one drops that document
  const period = periodOf(chosenDocumentId)
  const handedPeriod = periodOf(documentId)
  const allTypes = checklists.data?.types ?? []
  const templateOf = (docId: string | null) =>
    myDocuments?.find((d) => d.id === docId)?.templateId
  // Only open types this expert covers; the backend refuses the others (DOCUMENT_TYPE_NOT_OPEN, EXPERT_FIELD_MISSING)
  const documentTypes = allTypes.filter(
    (x) =>
      x.expertFields?.length &&
      x.openTaxYears?.length &&
      x.expertFields.some((f) => bio?.expertise.includes(f)) &&
      priceForType(service?.types, x.code) != null
  )
  const retryDossier = retryRequest.data?.dossier
  const [editedType, setDocumentType] = useState<string | null>(null)
  // A type picked on the marketplace comes along in ?type=
  // A handed-over draft brings the type it was made from
  const handedTemplate = templateOf(documentId)
  const documentType =
    editedType ??
    retryDossier?.documentType ??
    params.get('type') ??
    (handedTemplate && allTypes.find((x) => x.id === handedTemplate)?.code) ??
    ''
  const chosenType = documentTypes.find((x) => x.code === documentType)
  // Brought by a draft or a link while its template is paused: say why it cannot be picked
  const closedType = chosenType
    ? undefined
    : allTypes.find(
        (x) => x.code === documentType && x.openTaxYears?.length === 0
      )
  const typeName = chosenType?.name
  // Types and templates come from the same list, so the chosen type is the template; the picker is for no type
  const chosenTemplate = templates?.find(
    (template) => template.id === (chosenType?.id ?? selectedTemplateId)
  )
  // Admins open a year by publishing its form and paper list; the newest one is filled in
  const openYears = chosenType?.openTaxYears ?? []
  const defaultYear =
    openYears[0] ??
    (Math.max(0, ...documentTypes.flatMap((x) => x.openTaxYears)) ||
      CURRENT_YEAR)
  const shownStart =
    period?.periodStart ??
    periodStart ??
    handedPeriod?.periodStart ??
    `${defaultYear}-01-01`
  const shownEnd =
    period?.periodEnd ??
    periodEnd ??
    handedPeriod?.periodEnd ??
    `${defaultYear}-12-31`
  const uploadDisabled =
    !chosenTemplate || parsing || uploading || !shownStart || !shownEnd
  const changePeriod = (start: string, end: string) => {
    setPeriodStart(start)
    setPeriodEnd(end)
    setDraftId('')
  }
  // The year a period starts in, as the backend counts it
  const taxYear = Number(shownStart.slice(0, 4))
  // Only a calendar year is booked, so the year is the whole period
  const pickYear = (year: string) =>
    changePeriod(`${year}-01-01`, `${year}-12-31`)
  const yearOptions = [
    ...new Set([
      ...(chosenType
        ? openYears
        : documentTypes.flatMap((x) => x.openTaxYears)),
      taxYear,
    ]),
  ].sort((a, b) => b - a)
  // Boxes [02]/[03] of the return; a form without them (an explanation letter) is not asked
  const asksFiling =
    !isExpertDemo && !!chosenType?.filingYears?.includes(taxYear)
  const [editedSupplement, setSupplement] = useState<number | null>(null)
  const supplementNo = editedSupplement ?? retryRequest.data?.supplementNo ?? 0
  const periodError =
    isExpertDemo || !shownStart || !shownEnd
      ? null
      : overMaxPeriod(shownStart, shownEnd)
        ? t('request.upload.periodTooLong')
        : chosenType && !openYears.includes(taxYear)
          ? t('request.upload.yearClosed', { years: openYears.join(', ') })
          : null
  // Only documents of the tax year picked in the first step
  const inTaxYear = (docId: string) => {
    const start = periodOf(docId)?.periodStart
    return !start || Number(start.slice(0, 4)) === taxYear
  }
  // A draft can only be booked as the type it was made from (DOSSIER_INVALID); an uploaded file has none
  const fitsType = (docId: string) => {
    const madeFrom = templateOf(docId)
    return !madeFrom || !chosenType || madeFrom === chosenType.id
  }
  const shownDocuments = drafts.filter(
    (d) =>
      (!('documentId' in d) ||
        (inTaxYear(d.documentId) && fitsType(d.documentId))) &&
      d.name.toLowerCase().includes(docQuery.trim().toLowerCase())
  )
  // Prices are per document type (a type the expert has not priced is not listed above); demo
  // listings carry a single price
  const fee =
    service?.price == null
      ? null
      : isExpertDemo
        ? Number(service.price)
        : priceForType(service.types, typeName ? documentType : null)
  // Until a type is chosen the client sees what they may pay over the types this expert takes
  const range =
    service?.price == null || !bio
      ? null
      : priceRange(service.types, bio.expertise, allTypes)
  // The money rules this booking would freeze, shown before the client agrees and pays
  const terms = useQuery({
    queryKey: [
      'private',
      'client',
      'booking-terms',
      expertId,
      service?.serviceId,
      fee,
    ],
    queryFn: ({ signal }) =>
      getBookingTerms(
        expertId!,
        service!.serviceId,
        typeName ? documentType : undefined,
        signal
      ),
    enabled: !isExpertDemo && Boolean(expertId && service),
  }).data
  // A type without a published list for the year asks for the document only
  const checklist = checklists.data?.lists.find(
    (c) =>
      c.documentType === documentType &&
      c.taxYear === taxYear &&
      c.status === 'PUBLISHED'
  )
  // A year whose approved list is gone is not among openTaxYears, so the period check stops it
  const needsType = !typeName
  const onPapers =
    isExpertDemo ||
    ((params.get('step') === 'papers' || params.get('step') === 'review') &&
      checklists.isSuccess &&
      !needsType &&
      !periodError)
  const goTo = (step: 'papers' | 'review' | null) =>
    setParams((old) => {
      const next = new URLSearchParams(old)
      if (step) next.set('step', step)
      else next.delete('step')
      return next
    })
  const [typeAsked, setTypeAsked] = useState(false)
  const toPapers = (e: FormEvent) => {
    e.preventDefault()
    setTypeAsked(true)
    if (!checklists.isSuccess || needsType)
      return document.getElementById(`${id}-type`)?.focus()
    if (periodError)
      return document.getElementById(`${id}-period-start`)?.focus()
    goTo('papers')
  }
  // Kept per type and year, so switching back and forth loses nothing and never mixes two years
  const [editedAnswers, setEditedAnswers] = useState<
    Record<string, DossierAnswers>
  >({})
  const dossierKey = `${documentType}-${taxYear}`
  const sentAnswers: DossierAnswers =
    retryDossier &&
    dossierKey === `${retryDossier.documentType}-${retryDossier.taxYear}`
      ? answersOf(retryDossier)
      : {}
  const answers = editedAnswers[dossierKey] ?? sentAnswers

  const [editedScope, setScope] = useState<string | null>(null)
  const scope = editedScope ?? retryRequest.data?.problemDescription ?? ''
  const [editedOutcome, setOutcome] = useState<string | null>(null)
  const expectedOutcome =
    editedOutcome ?? retryRequest.data?.expectedOutcome ?? ''
  const publication = useQuery({
    queryKey: ['legal','contract','booking'],
    queryFn: () => readLegal('contract',''),
    enabled: import.meta.env.DEV, retry: false, refetchInterval: 60000,
  })
  const activeVersion = publication.data?.versions.find(v=>v.id===publication.data?.currentId)
  const contractVersion = activeVersion ? SERVICE_CONTRACT_VERSION+'.'+activeVersion.version : SERVICE_CONTRACT_VERSION
  const [acceptedVersion, setAcceptedVersion] = useState('')
  const consent = acceptedVersion === contractVersion && (!import.meta.env.DEV || publication.isSuccess)
  const [submitted, setSubmitted] = useState(false)
  const draftError = submitted && !draftId
  const consentError = submitted && !consent
  const scopeError = !isExpertDemo && submitted && !scope.trim()

  usePageTitle(t('request.title'))

  // The uploaded file becomes version 1 of a new document and is chosen for this request
  const upload = async (file: File | undefined) => {
    if (!file || !chosenTemplate || uploadDisabled) return
    setUploadError(null)
    setUploadNotice(null)
    if (file.size > MAX_BYTES)
      return setUploadError(t('errors.ATTACHMENT_TOO_LARGE'))

    let parsedContent: Record<string, unknown> | null = null
    const lowerName = file.name.toLowerCase()
    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf')
    const isDocx =
      file.type ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.docx')

    if (isPdf || isDocx) {
      setParsing(true)
      try {
        const {
          readDocxDraftBlocks,
          extractDraftFromBlocks,
          mapDraftToTemplateFields,
        } = await import('@/features/review-case/utils/extractDraft')
        const pdf = isPdf
          ? await (
              await import('@/features/review-case/utils/pdfParser')
            ).readPdfDraft(file, isTaxAllocation(chosenTemplate.fields))
          : null
        const blocks = pdf?.blocks ?? (await readDocxDraftBlocks(file))
        const templateCheck = checkDocumentTemplate(blocks, chosenTemplate.code)
        if (templateCheck.kind === 'mismatch') {
          setUploadError(
            t('request.upload.templateMismatch', {
              found: templateCheck.code,
              selected: chosenTemplate.code,
            })
          )
          return
        }
        let templateMatched = templateCheck.kind === 'matched'
        if (!templateMatched && blocks.length > 0 && chosenTemplate.hasFile) {
          const { templateFile } =
            await import('@/features/drafting/api/httpDraftApi')
          const templateBlocks = await readDocxDraftBlocks(
            await templateFile(chosenTemplate.versionId)
          )
          const titleCheck = checkDocumentTemplateTitle(blocks, templateBlocks)
          if (titleCheck.kind === 'mismatch') {
            setUploadError(t('request.upload.templateTitleMismatch'))
            return
          }
          templateMatched = titleCheck.kind === 'matched'
        }
        if (!templateMatched) {
          setUploadNotice(
            t(
              isPdf && blocks.length === 0
                ? 'request.upload.scanNotice'
                : 'request.upload.templateUnverified'
            )
          )
        } else {
          const extracted = extractDraftFromBlocks(blocks)
          parsedContent = chosenTemplate.fields.length
            ? mapDraftToTemplateFields(
                extracted,
                chosenTemplate.fields,
                pdf?.allocationCells
              )
            : extracted
          if (!parsedContent || Object.keys(parsedContent).length === 0)
            setUploadNotice(t('request.upload.unstructuredNotice'))
        }
      } catch {
        parsedContent = null
        setUploadNotice(t('request.upload.parseErrorNotice'))
      } finally {
        setParsing(false)
      }
    } else {
      setUploadNotice(t('request.upload.templateUnverified'))
    }

    setUploading(true)
    uploadDocument(
      file,
      file.name.slice(0, 200),
      shownStart,
      shownEnd,
      false,
      parsedContent,
      chosenTemplate.id
    )
      .then((v) => {
        const entries = Object.entries(parsedContent ?? {})
        setUploaded({
          id: v.id,
          documentId: v.documentId,
          name: file.name,
          periodStart: shownStart,
          periodEnd: shownEnd,
          parsedPreview: entries.length
            ? {
                template: {
                  id: chosenTemplate.versionId,
                  templateId: chosenTemplate.id,
                  version: 0,
                  title: chosenTemplate.name,
                  description: '',
                  category: '',
                  status: 'ACTIVE',
                  updatedAt: '',
                  fields: chosenTemplate.fields,
                  hasFile: true,
                },
                input: Object.fromEntries(
                  entries.map(([key, value]) => [key, fieldText(value)])
                ),
              }
            : null,
        })
        setDraftId(v.id)
      })
      .catch((err: unknown) => setUploadError(toMessage(err)))
      .finally(() => setUploading(false))
  }
  // One document per request: a drop of several files takes the first
  const drop = useFileDrop((files) => void upload(files[0]), uploadDisabled)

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
        return client.invalidateQueries({
          queryKey: ['private', 'my-documents'],
        })
      })
      .catch((err: unknown) => {
        if (
          import.meta.env.DEV &&
          !isExpertDemo &&
          err instanceof ApiError &&
          err.code === 'WORKFLOW_DOCUMENT_ERASURE_REQUIRED'
        ) {
          setRequiresErasure(true)
          setErasureDocumentId(documentId)
          return
        }
        setToast(errorToast(toMessage(err)))
      })
      .finally(() => {
        setDeleting(false)
        setToDelete(null)
      })
  }

  // The papers step checks everything but the consent, which sits on the review step
  const toReview = (e: FormEvent) => {
    e.preventDefault()
    // The papers are all there, so their errors are gone; the consent error waits for the pay press
    setSubmitted(Boolean(papersMissing))
    if (!papersMissing) return goTo('review')
    const target = document.getElementById(papersMissing)
    // Centred, so the sticky header never covers it
    target?.scrollIntoView({ block: 'center' })
    target?.focus({ preventScroll: true })
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (retryId && !retryRequest.data && !isExpertDemo) return
    if (!consent) return document.getElementById(`${id}-consent`)?.focus()
    if (isExpertDemo) return navigate(`/cases/${DEMO_CASES[0].id}`)
    if (
      needsType ||
      !checklists.isSuccess ||
      sending ||
      !chosenDocumentId ||
      !expertId ||
      !service
    )
      return
    // A listed document still loading its versions waits; one with none cannot be booked
    if (chosenListed && !versions) return
    const sourceVersionId = chosenListed ? chosenVersion : draftId
    if (!sourceVersionId) return setSendError(t('request.noVersion'))
    setSending(true)
    setSendError(null)
    createReviewCase({
      documentId: chosenDocumentId,
      sourceVersionId,
      expertProfileId: expertId,
      serviceCode: service.serviceId,
      problemDescription: scope.trim(),
      expectedOutcome: expectedOutcome.trim() || null,
      expectedFee: fee,
      // Sent only once the consent box is ticked (checked above)
      contractVersion,
      documentType: documentType || undefined,
      supplementNo: asksFiling ? supplementNo : null,
      ...(checklist && {
        checklistId: checklist.id,
        answers: checklist.items.flatMap(
          (item) => toBookingAnswer(item, answers[item.code]) ?? []
        ),
      }),
    })
      .then((c) => navigate(`/cases/${c.id}`, { state: { pay: true } }))
      .catch((err: unknown) => {
        // The expert changed the price meanwhile: show the new one so the client can send again
        if (err instanceof ApiError && err.code === 'PRICE_CHANGED')
          void query.refetch()
        if (err instanceof ApiError && err.code === 'CHECKLIST_CHANGED')
          void checklists.refetch()
        setSendError(toMessage(err))
        setSending(false)
      })
  }

  const profileHref = `/experts/${expertId ?? ''}`
  const mainDone = Boolean(draftId) && versions?.length !== 0
  const required = checklist?.items.filter((x) => x.level === 'REQUIRED') ?? []
  const unanswered = checklist?.items.find(
    (item) => !toBookingAnswer(item, answers[item.code])
  )
  // The first thing still missing on the papers step, in page order
  const papersMissing = !mainDone
    ? `${id}-papers`
    : unanswered
      ? `${id}-dossier-${unanswered.code}`
      : !isExpertDemo && !scope.trim()
        ? `${id}-scope`
        : null
  const requiredDone = required.filter((x) =>
    toBookingAnswer(x, answers[x.code])
  )
  // Named next to Continue once the client has started, so nothing is a surprise on the press
  const missing =
    mainDone || requiredDone.length > 0
      ? [
          !mainDone && t('request.drafts'),
          ...required
            .filter((x) => !requiredDone.includes(x))
            .map((x) => x.name),
          !isExpertDemo && !scope.trim() && t('request.scopeMissing'),
        ].filter(Boolean)
      : []
  // Nothing is saved before the case is made, so a reload that lost the papers lands back on them
  const onReview = onPapers && params.get('step') === 'review' && !papersMissing

  // The document under review: a compact picker when papers come below it, a big drop zone when it is alone
  const mainDocument = (
    <fieldset
      aria-labelledby={`${id}-papers`}
      aria-describedby={draftError ? `${id}-draft-error` : undefined}
      className={
        checklist
          ? 'grid items-start gap-3 @xl:grid-cols-[minmax(0,1fr)_auto]'
          : 'space-y-3'
      }
    >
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
                if (!event.currentTarget.contains(event.relatedTarget))
                  setDocumentsOpen(false)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setDocumentsOpen(false)
                  event.currentTarget
                    .querySelector<HTMLButtonElement>('[aria-expanded]')
                    ?.focus()
                }
              }}
            >
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-expanded={documentsOpen}
                  aria-controls={`${id}-document-options`}
                  onClick={() => setDocumentsOpen((open) => !open)}
                  className={cn(
                    'text-fg-strong hover:bg-sunken focus-visible:bg-accent-soft flex w-full items-center gap-3 rounded-lg text-left text-sm focus-visible:!shadow-none focus-visible:!outline-none',
                    checklist
                      ? 'border-border-control min-h-11 border px-3 py-2'
                      : 'min-h-14 border-0 px-4 py-3'
                  )}
                >
                  <FileText
                    size={19}
                    className="text-accent-text shrink-0"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 font-medium break-words">
                    {drafts.find((d) => d.id === draftId)?.name ??
                      t('request.myDocs.choose')}
                  </span>
                  <ChevronDown
                    size={18}
                    className={cn(
                      'text-accent-text shrink-0 motion-chevron',
                      documentsOpen && 'rotate-180'
                    )}
                    aria-hidden="true"
                  />
                </button>
                {draftId && (
                  <button
                    type="button"
                    className="btn btn-ghost shrink-0"
                    onClick={(event) => {
                      setDraftId('')
                      setDocumentsOpen(false)
                      event.currentTarget.parentElement
                        ?.querySelector<HTMLButtonElement>('[aria-expanded]')
                        ?.focus()
                    }}
                  >
                    {t('request.myDocs.clearSelection')}
                  </button>
                )}
              </div>
              <div
                id={`${id}-document-options`}
                inert={!documentsOpen}
                className={cn(
                  'grid motion-disclosure',
                  documentsOpen
                    ? 'grid-rows-[1fr] opacity-100'
                    : 'grid-rows-[0fr] opacity-0'
                )}
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="py-3">
                    <ListSearchInput
                      label={t('request.myDocs.search')}
                      value={docQuery}
                      onChange={(event) => setDocQuery(event.target.value)}
                      placeholder={t('request.myDocs.search')}
                    />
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
                              setDraftId(draftId === d.id ? '' : d.id)
                              setDocQuery('')
                              setDocumentsOpen(false)
                              event.currentTarget
                                .closest('[id]')
                                ?.parentElement?.querySelector<HTMLButtonElement>(
                                  '[aria-expanded]'
                                )
                                ?.focus()
                            }}
                            className={cn(
                              'hover:bg-accent-soft focus-visible:bg-accent-soft flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left',
                              draftId === d.id && 'bg-accent-soft'
                            )}
                          >
                            <FileText
                              size={18}
                              className="text-fg-muted shrink-0"
                              aria-hidden="true"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="text-fg-strong block text-sm font-medium break-words">
                                {d.name}
                              </span>
                              {doc && (
                                <span className="text-fg-muted mt-1 block text-xs">
                                  {t(
                                    doc.source === 'TEMPLATE'
                                      ? 'request.myDocs.ai'
                                      : 'request.myDocs.upload'
                                  )}
                                  {doc.createdAt && ` · ${f.at(doc.createdAt)}`}
                                  {doc.periodStart &&
                                    doc.periodEnd &&
                                    ` · ${t('request.myDocs.period', { period: taxPeriod(doc.periodStart, doc.periodEnd) })}`}
                                </span>
                              )}
                            </span>
                            {draftId === d.id && (
                              <CircleCheck
                                size={18}
                                className="text-accent-text shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                          {'documentId' in d && (
                            <button
                              type="button"
                              aria-label={t('live.files.preview', {
                                name: d.name,
                              })}
                              title={t('live.files.preview', { name: d.name })}
                              onClick={() =>
                                setPreviewing(
                                  d.id === uploaded?.id &&
                                    uploaded.parsedPreview
                                    ? 'parsed'
                                    : {
                                        key: d.id,
                                        // An uploaded file keeps its extension; a title may already end in a dot ("03.")
                                        name: /\.(pdf|jpe?g|png|webp|docx)$/i.test(
                                          d.name
                                        )
                                          ? d.name
                                          : `${d.name.replace(/\.+$/, '')}.docx`,
                                        // A handed-off or chosen version is shown as is; otherwise the newest one
                                        load: async () => {
                                          const version = listed.some(
                                            (l) => l.id === d.id
                                          )
                                            ? (d.id === chosenListed?.id &&
                                                chosenVersion) ||
                                              (
                                                await getDocumentVersions(
                                                  d.documentId
                                                )
                                              )[0]?.id
                                            : d.id
                                          if (!version)
                                            throw new Error(
                                              t('request.noVersion')
                                            )
                                          return downloadDocumentVersion(
                                            d.documentId,
                                            version
                                          )
                                        },
                                      }
                                )
                              }
                              className="btn btn-ghost !size-11 shrink-0 !p-0"
                            >
                              <Eye size={18} aria-hidden="true" />
                            </button>
                          )}
                        </li>
                      )
                    })}
                    {shownDocuments.length === 0 && (
                      <li className="text-fg-muted px-3 py-4 text-sm">
                        {t('request.myDocs.none')}
                      </li>
                    )}
                  </ul>
                </div>
              </div>
            </div>
            {chosenListed && versions && versions.length > 1 && (
              <CustomSelect
                label={t('request.myDocs.version')}
                value={chosenVersion ?? ''}
                options={versions.map((v, i) => ({
                  value: v.id,
                  label:
                    t('request.myDocs.versionOption', {
                      no: v.versionNo,
                      kind: t(
                        v.versionType === 'EXTERNAL_FILE'
                          ? 'request.myDocs.upload'
                          : v.versionType === 'EXPERT_REVIEWED'
                            ? 'request.myDocs.expertReviewed'
                            : 'request.myDocs.ai'
                      ),
                      at: f.at(v.createdAt),
                    }) + (i === 0 ? ` · ${t('request.myDocs.newest')}` : ''),
                }))}
                onChange={(value) =>
                  setPickedVersions((picked) => ({
                    ...picked,
                    [chosenListed.documentId]: value,
                  }))
                }
              />
            )}
            {previewing && previewing !== 'parsed' && (
              <FilePreview
                files={[previewing]}
                index={0}
                onIndex={() => undefined}
                // The client's own document: downloadable, so the expert's view-only guard stays off
                onDownload={(file) =>
                  void file.load().then((blob) => {
                    const link = document.createElement('a')
                    link.href = URL.createObjectURL(blob)
                    const extension = documentExtensions.get(blob.type)
                    link.download = extension
                      ? file.name.replace(/\.(pdf|jpe?g|png|webp|docx)$/i, '') +
                        extension
                      : file.name
                    link.click()
                    URL.revokeObjectURL(link.href)
                  })
                }
                onClose={() => setPreviewing(null)}
              />
            )}
            {chosenListed && versions?.length === 0 && (
              <p className="text-danger text-sm" role="alert">
                {t('request.noVersion')}
              </p>
            )}
          </div>
        </div>
      )}
      {!isExpertDemo && !chosenType && (
        <CustomSelect
          className={checklist ? '@xl:col-span-full' : undefined}
          label={t('request.upload.template')}
          required
          value={chosenTemplate?.id ?? ''}
          options={
            templates
              ?.filter((tpl) => tpl.hasFile)
              .map((tpl) => ({
                value: tpl.id,
                label: `${tpl.code} — ${tpl.name}`,
              })) ?? []
          }
          onChange={setSelectedTemplateId}
          placeholder={t(
            templatesPending
              ? 'live.loading'
              : templatesError
                ? 'request.upload.templatesError'
                : templates?.some((tpl) => tpl.hasFile)
                  ? 'request.upload.templatePlaceholder'
                  : 'request.upload.templatesUnavailable'
          )}
        />
      )}
      {!isExpertDemo && checklist && (
        <label className="btn btn-secondary has-[:focus-visible]:outline-ink relative cursor-pointer justify-self-end !text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2">
          <Upload size={16} aria-hidden="true" />
          <span aria-hidden="true">{t('request.dossier.add')}</span>
          <input
            type="file"
            accept={ACCEPT}
            aria-label={t('request.dossier.addNamed', {
              name: t('request.drafts'),
            })}
            disabled={uploadDisabled}
            onChange={(e) => {
              void upload(e.target.files?.[0])
              e.target.value = ''
            }}
            className="sr-only"
          />
        </label>
      )}
      {!isExpertDemo && !checklist && (
        <div className="space-y-3 pt-3">
          <div className="text-fg-strong flex items-center gap-2 text-sm font-semibold">
            {t('request.upload.title')}
            <HelpTip label={t('request.upload.title')}>
              {t('request.upload.hint')}
            </HelpTip>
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
            {!chosenTemplate && (
              <span className="text-fg-muted text-sm">
                {t('request.upload.chooseTemplateFirst')}
              </span>
            )}
            <span
              className={cn(
                'btn btn-primary group-has-[:focus-visible]:underline',
                uploadDisabled && 'opacity-60'
              )}
            >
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
              disabled={uploadDisabled}
              onChange={(e) => {
                void upload(e.target.files?.[0])
                e.target.value = ''
              }}
              className="sr-only"
            />
          </label>
        </div>
      )}
      {!isExpertDemo && (
        <div className="space-y-3 has-[[aria-live]:empty:only-child]:absolute @xl:col-span-full">
          <div aria-live="polite" aria-atomic="true">
            {parsing || uploading ? (
              <div
                role="status"
                className="text-accent-text flex min-h-11 items-center gap-2 text-sm font-medium"
              >
                <LoaderCircle
                  size={18}
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                {parsing
                  ? t('request.upload.reading')
                  : t('live.files.uploading')}
              </div>
            ) : (
              uploaded &&
              draftId === uploaded.id && (
                // The picker above already names the file, so this is a plain line, not another card
                <div className="text-success flex items-center gap-1.5 text-sm">
                  <CircleCheck
                    size={15}
                    className="shrink-0"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    {t('request.upload.readySelected')}
                    {uploaded.parsedPreview &&
                      ` · ${t('request.upload.parsed')}`}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost !size-11 shrink-0 !p-0"
                    aria-label={t('live.files.preview', {
                      name: uploaded.name,
                    })}
                    onClick={() =>
                      setPreviewing(
                        uploaded.parsedPreview ? 'parsed' : uploadedFile
                      )
                    }
                  >
                    <Eye size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost !size-11 shrink-0 !p-0"
                    aria-label={t('request.myDocs.delete', {
                      name: uploaded.name,
                    })}
                    onClick={() => {
                      if (erasureEnabled)
                        setErasureDocumentId(uploaded.documentId)
                      else
                        setToDelete({
                          documentId: uploaded.documentId,
                          name: uploaded.name,
                        })
                    }}
                  >
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
              )
            )}
          </div>
          {uploadNotice && (
            <p role="status" className="text-fg-muted text-sm">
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
          className="text-danger text-sm @xl:col-span-full"
        >
          {t('request.draftRequired')}
        </p>
      )}
    </fieldset>
  )

  return (
    <div className="[&_.paper]:border-border-subtle min-w-0 [&_.paper]:border [&_.paper]:shadow-none [&_h2]:font-sans [&_h3]:font-sans">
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

      {erasureEnabled && (
        <div className="mb-5 flex justify-end">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setErasureDocumentId('')}
          >
            <Trash2 size={16} aria-hidden="true" />
            {t('request.erasure.open')}
          </button>
        </div>
      )}

      {retryId && !isExpertDemo && retryRequest.isError ? (
        <div role="alert" className="paper mx-auto max-w-lg p-8 text-center">
          <p className="text-fg-strong font-semibold">
            {t('request.retryLoadError')}
          </p>
          <button
            type="button"
            className="btn btn-primary mt-6"
            onClick={() => void retryRequest.refetch()}
          >
            {t('retry')}
          </button>
        </div>
      ) : query.isPending ||
        (retryId && !isExpertDemo && retryRequest.isPending) ? (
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
              onSubmit={onReview ? submit : onPapers ? toReview : toPapers}
              className="min-w-0 space-y-5"
            >
              <div className="paper p-5 md:p-6">
                {!onPapers && (
                  <div className="space-y-4">
                    {allTypes.length > 0 && (
                      <div
                        id={`${id}-type`}
                        tabIndex={-1}
                        className="flex items-end gap-2 outline-none"
                      >
                        <CustomSelect
                          className="min-w-0 flex-1 space-y-1 text-sm"
                          label={t('request.dossier.type')}
                          value={typeName ? documentType : ''}
                          options={documentTypes.map((x) => ({
                            value: x.code,
                            label: x.name,
                          }))}
                          error={
                            typeAsked && needsType
                              ? t('request.dossier.typeRequired')
                              : undefined
                          }
                          onChange={(code) => {
                            setDocumentType(code)
                            // A draft made from another template cannot go with the new type
                            const madeFrom = templateOf(chosenDocumentId)
                            if (
                              madeFrom &&
                              madeFrom !==
                                allTypes.find((x) => x.code === code)?.id
                            )
                              setDraftId('')
                          }}
                        />
                        <HelpTip label={t('request.dossier.type')}>
                          {t('request.dossier.typeHelp')}
                        </HelpTip>
                      </div>
                    )}
                    {/* An empty list would leave a select that never opens */}
                    {checklists.isSuccess && !documentTypes.length && (
                      <p role="status" className="text-warning text-sm">
                        {t('request.dossier.noTypes')}
                      </p>
                    )}
                    {closedType && (
                      <p role="status" className="text-warning text-sm">
                        {t('request.dossier.typeClosed', {
                          name: closedType.name,
                        })}
                      </p>
                    )}
                    <fieldset className="space-y-3 text-sm">
                      <legend className="text-fg mb-2 flex items-center gap-2">
                        {t('request.period.title')}
                        <HelpTip label={t('request.period.title')}>
                          {t('request.period.help')}
                        </HelpTip>
                      </legend>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <CustomSelect
                          className="space-y-1"
                          label={t('request.period.year')}
                          value={String(taxYear)}
                          options={yearOptions.map((y) => ({
                            value: String(y),
                            label: String(y),
                          }))}
                          onChange={pickYear}
                        />
                      </div>
                    </fieldset>
                    {asksFiling && (
                      <fieldset className="space-y-3 text-sm">
                        <legend className="text-fg mb-2 flex items-center gap-2">
                          {t('request.filing.title')}
                          <HelpTip label={t('request.filing.title')}>
                            {t('request.filing.help')}
                          </HelpTip>
                        </legend>
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                          <label className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`${id}-filing`}
                              checked={supplementNo === 0}
                              onChange={() => setSupplement(0)}
                            />
                            {t('request.filing.first')}
                          </label>
                          <label className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`${id}-filing`}
                              checked={supplementNo > 0}
                              onChange={() => setSupplement(1)}
                            />
                            {t('request.filing.supplement')}
                          </label>
                          {supplementNo > 0 && (
                            <label className="flex items-center gap-2">
                              {t('request.filing.number')}
                              <input
                                type="number"
                                min={1}
                                max={99}
                                className={cn(fieldClass, 'num w-20')}
                                value={supplementNo}
                                onChange={(e) =>
                                  setSupplement(
                                    Math.min(
                                      99,
                                      Math.max(
                                        1,
                                        Math.trunc(Number(e.target.value)) || 1
                                      )
                                    )
                                  )
                                }
                              />
                            </label>
                          )}
                        </div>
                      </fieldset>
                    )}
                    {periodError && (
                      <p role="alert" className="text-danger text-sm">
                        {periodError}
                      </p>
                    )}
                    {checklists.isError && (
                      <div
                        role="alert"
                        className="text-danger flex flex-wrap items-center gap-3 text-sm"
                      >
                        {t('request.dossier.loadError')}
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => void checklists.refetch()}
                        >
                          {t('retry')}
                        </button>
                      </div>
                    )}
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={
                          !checklists.isSuccess || !shownStart || !shownEnd
                        }
                        className="btn btn-press btn-primary min-h-11 disabled:opacity-60 max-sm:w-full"
                      >
                        {t('request.next')}
                      </button>
                    </div>
                  </div>
                )}
                {onReview && (
                  <section aria-labelledby={`${id}-review`}>
                    <h2
                      id={`${id}-review`}
                      ref={focusOnMount}
                      tabIndex={-1}
                      className="text-fg-strong mb-2 text-base font-semibold outline-none"
                    >
                      {t('request.review.title')}
                    </h2>
                    <dl className="divide-border-subtle divide-y text-sm">
                      {[
                        [t('request.review.expert'), bio.displayName],
                        [
                          t('request.review.type'),
                          [
                            typeName,
                            t('request.myDocs.period', {
                              period: taxPeriod(shownStart, shownEnd),
                            }),
                            ...filingParts(asksFiling ? supplementNo : null),
                          ]
                            .filter(Boolean)
                            .join(' · '),
                        ],
                        [t('request.review.document'), chosen?.name ?? ''],
                        // One row per paper asked for, so a missing one stands out
                        ...(checklist?.items.map((item) => {
                          const count = answers[item.code]?.files.length ?? 0
                          return [
                            item.name,
                            count
                              ? t('request.review.files', { count })
                              : t('request.review.none'),
                          ]
                        }) ?? []),
                        [t('request.review.scope'), scope.trim()],
                        [t('request.retryOutcome'), expectedOutcome.trim()],
                        [
                          t('request.review.fee'),
                          fee != null
                            ? f.money(fee)
                            : t('request.priceOnRequest'),
                        ],
                      ]
                        .filter(([, value]) => value)
                        .map(([label, value]) => (
                          <div
                            key={label}
                            className="grid gap-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4"
                          >
                            <dt className="text-fg-muted">{label}</dt>
                            <dd className="text-fg-strong wrap-break-word whitespace-pre-wrap">
                              {value}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  </section>
                )}
                {onPapers && !onReview && (
                  <>
                    {!isExpertDemo && (
                      <div className="border-border-subtle mb-6 flex items-center justify-between gap-4 border-b pb-4 text-sm">
                        <p className="min-w-0">
                          <span className="text-fg-strong block font-semibold">
                            {typeName}
                          </span>
                          <span className="text-fg-muted">
                            {t('request.myDocs.period', {
                              period: taxPeriod(shownStart, shownEnd),
                            })}
                          </span>
                        </p>
                        <button
                          type="button"
                          className="text-fg-strong min-h-11 shrink-0 cursor-pointer font-semibold underline underline-offset-4"
                          onClick={() => goTo(null)}
                        >
                          {t('request.change')}
                        </button>
                      </div>
                    )}
                    <section
                      aria-labelledby={`${id}-papers`}
                      className="@container"
                    >
                      <div className="mb-3.5 flex items-center gap-1.5">
                        <h2
                          id={`${id}-papers`}
                          ref={isExpertDemo ? undefined : focusOnMount}
                          tabIndex={-1}
                          className="text-fg-strong text-lg font-semibold outline-none"
                        >
                          {t('request.drafts')}
                          <RequiredMark />
                        </h2>
                        <HelpTip label={t('request.drafts')}>
                          {t('request.upload.hint')}
                        </HelpTip>
                      </div>
                      {mainDocument}
                    </section>
                    {checklist && checklist.items.length > 0 && (
                      <section
                        aria-labelledby={`${id}-dossier`}
                        className="border-border-subtle mt-7 border-t pt-6"
                      >
                        <div className="mb-3.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                          <h2
                            id={`${id}-dossier`}
                            className="text-fg-strong text-lg font-semibold"
                          >
                            {t('request.dossier.title')}
                          </h2>
                          <HelpTip label={t('request.dossier.title')}>
                            {t('request.dossier.help')}
                          </HelpTip>
                          {required.length > 0 && (
                            <div className="text-fg flex items-center gap-3 text-sm sm:ml-auto">
                              <span
                                aria-hidden="true"
                                className="flex w-30 gap-1"
                              >
                                {required.map((x, i) => (
                                  <span
                                    key={x.code}
                                    className={cn(
                                      'h-1.5 flex-1 rounded-full',
                                      i < requiredDone.length
                                        ? 'bg-success'
                                        : 'bg-border'
                                    )}
                                  />
                                ))}
                              </span>
                              <span className="num">
                                {t('request.dossier.progress', {
                                  done: requiredDone.length,
                                  total: required.length,
                                })}
                              </span>
                            </div>
                          )}
                        </div>
                        <ul className="border-border-subtle divide-border-subtle divide-y border-t">
                          <DossierFields
                            id={`${id}-dossier`}
                            checklist={checklist}
                            answers={answers}
                            onAnswer={(code, change) =>
                              setEditedAnswers((all) => {
                                const current = all[dossierKey] ?? sentAnswers
                                return {
                                  ...all,
                                  [dossierKey]: {
                                    ...current,
                                    [code]: change(
                                      current[code] ?? { files: [] }
                                    ),
                                  },
                                }
                              })
                            }
                            period={{ start: shownStart, end: shownEnd }}
                            submitted={submitted}
                          />
                        </ul>
                      </section>
                    )}

                    <div className="border-border-subtle mt-7 border-t pt-6">
                      <FormField
                        className="[&_label]:text-fg-strong [&_label]:text-lg"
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
                          rows={3}
                          placeholder={t('request.scopePlaceholder')}
                          maxLength={1000}
                          value={scope}
                          aria-invalid={scopeError}
                          aria-describedby={
                            scopeError ? `${id}-scope-error` : undefined
                          }
                          onChange={(e) => setScope(e.target.value)}
                          className={cn(
                            fieldClass,
                            'focus:!border-border-control resize-y rounded-lg !shadow-none focus:!shadow-none focus:!outline-none focus-visible:!shadow-none focus-visible:!outline-none'
                          )}
                        />
                      </FormField>
                      {retryRequest.data?.expectedOutcome && (
                        <FormField
                          label={t('request.retryOutcome')}
                          htmlFor={`${id}-outcome`}
                        >
                          <textarea
                            id={`${id}-outcome`}
                            rows={3}
                            value={expectedOutcome}
                            onChange={(e) => setOutcome(e.target.value)}
                            className={cn(
                              fieldClass,
                              'focus:!border-border-control resize-y rounded-lg !shadow-none focus:!shadow-none focus:!outline-none focus-visible:!shadow-none focus-visible:!outline-none'
                            )}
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
                    {/* A changed checklist sends the client back here, so its error shows here too */}
                    {sendError && (
                      <p role="alert" className="text-danger mt-6 text-sm">
                        {sendError}
                      </p>
                    )}
                    <div className="mt-6 flex flex-wrap items-center justify-end gap-x-6 gap-y-3">
                      {missing.length > 0 && (
                        <p className="text-fg min-w-0 flex-1 basis-64 text-sm">
                          {t('request.missing')}{' '}
                          <b className="text-fg-strong font-semibold">
                            {missing.join(', ')}
                          </b>
                        </p>
                      )}
                      <button
                        type="submit"
                        className="btn btn-press btn-primary min-h-11 max-sm:w-full"
                      >
                        {t('request.next')}
                      </button>
                    </div>
                  </>
                )}
              </div>
              {/* What comes back in each case: the case on the left, the amount on the right, so it scans */}
              {onReview && terms && (
                <section
                  aria-labelledby={`${id}-terms`}
                  className="paper p-5 text-sm md:p-6"
                >
                  <h2
                    id={`${id}-terms`}
                    className="text-fg-strong mb-3 flex items-center gap-2 text-base font-semibold"
                  >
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
                        <dt className="text-fg">
                          <Trans
                            defaults={label}
                            components={{
                              keyword: <span className="text-accent-text" />,
                            }}
                          />
                        </dt>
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

              {onReview && (
                <div className="paper flex flex-wrap items-center justify-between gap-4 p-5 md:p-6">
                  {/* One line to agree to; the refund and outcome details sit in the HelpTip, outside the label so
                  opening it does not tick the box */}
                  <div className="flex min-w-0 flex-1 basis-64 items-center gap-2 text-sm">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        id={`${id}-consent`}
                        type="checkbox"
                        checked={consent}
                        disabled={import.meta.env.DEV && !publication.isSuccess}
                        onChange={(e) => setAcceptedVersion(e.target.checked ? contractVersion : '')}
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
                            b: (
                              <strong className="text-accent-text font-semibold no-underline" />
                            ),
                            // An interactive child: clicking it opens the contract without ticking the box
                            contract: (
                              <a
                                href={import.meta.env.DEV ? '/contract?signed='+encodeURIComponent(contractVersion) : '/contract'}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-accent-text focus-visible:outline-accent-text rounded-sm font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2"
                              />
                            ),
                          }}
                        />
                        {/* The tick also confirms the result time, so a filing deadline earlier than it is the client's risk */}
                        {terms?.dueBy && (
                          <span className="mt-1 block">
                            <Trans
                              t={t}
                              i18nKey="request.due.line"
                              values={{ at: f.at(terms.dueBy) }}
                              components={{
                                b: (
                                  <strong className="text-accent-text font-semibold" />
                                ),
                              }}
                            />
                          </span>
                        )}
                      </span>
                    </label>
                    <HelpTip label={t('request.consentHelpLabel')}>
                      <p>{t('request.consentHelp')}</p>
                      {terms?.latestBy && (
                        <p>
                          {t('request.due.help', {
                            latest: f.at(terms.latestBy),
                          })}
                        </p>
                      )}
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
                  <div className="flex shrink-0 flex-wrap gap-3 max-sm:w-full">
                    <button
                      type="button"
                      disabled={sending}
                      className="btn btn-secondary min-h-11 max-sm:w-full"
                      onClick={() => goTo('papers')}
                    >
                      {t('request.review.back')}
                    </button>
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
                        {t(
                          fee == null
                            ? 'request.submit'
                            : 'request.submitPayment'
                        )}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </form>

            <aside className="min-w-0 space-y-5 max-xl:order-first">
              <section className="paper p-5" aria-labelledby="req-summary">
                <div className="flex items-center gap-3">
                  <Initials
                    text={initialsOf(bio.displayName)}
                    color="var(--color-accent-soft)"
                    className="!text-accent-text"
                  />
                  <h2
                    id="req-summary"
                    className="text-fg-strong min-w-0 font-sans text-base font-semibold break-words"
                  >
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
                      {fee != null
                        ? f.money(fee)
                        : !range
                          ? t('request.priceOnRequest')
                          : range.min === range.max
                            ? f.money(range.min)
                            : `${f.money(range.min)} – ${f.money(range.max)}`}
                    </dd>
                  </div>
                </dl>
              </section>

              <section aria-labelledby="req-next" className="paper p-5">
                <div className="flex items-center gap-2">
                  <h2
                    id="req-next"
                    className="text-fg-strong font-sans text-base font-semibold"
                  >
                    {t('request.nextTitle')}
                  </h2>
                  <HelpTip label={t('request.nextTitle')}>
                    <ol>
                      {(['s1', 's2', 's3'] as const).map((key) => (
                        <li key={key}>
                          <Trans
                            t={t}
                            i18nKey={`request.steps.${key}`}
                            components={{ b: <strong /> }}
                          />
                          {' · '}
                          {t(`request.steps.${key}Note`)}
                        </li>
                      ))}
                    </ol>
                    <p>{t('request.workingDays')}</p>
                    <p>{t('request.caseScope')}</p>
                  </HelpTip>
                </div>
                <ol className="divide-border-subtle mt-3 divide-y">
                  {(['payment', 'review', 'result'] as const).map(
                    (key, index) => (
                      <li
                        key={key}
                        className="flex items-center gap-3 py-3 last:pb-0"
                      >
                        <span
                          className="bg-accent-soft text-accent-text grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums"
                          aria-hidden="true"
                        >
                          {index + 1}
                        </span>
                        <span className="text-fg-strong text-sm font-medium">
                          <Trans
                            t={t}
                            i18nKey={`request.stepsCompact.${key}`}
                            components={{
                              keyword: <span className="text-accent-text" />,
                            }}
                          />
                        </span>
                      </li>
                    )
                  )}
                </ol>
              </section>
            </aside>
          </div>
        </>
      )}
      {previewing === 'parsed' && uploaded?.parsedPreview && (
        <Modal
          title={t('request.upload.parsed')}
          size="xl"
          onClose={() => setPreviewing(null)}
          footer={
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPreviewing(uploadedFile)}
            >
              {t('request.upload.previewOriginal')}
            </button>
          }
        >
          <div className="mt-4">
            <TemplateLayout
              {...uploaded.parsedPreview}
              scroll={false}
              disabled
            />
          </div>
        </Modal>
      )}
      {erasureEnabled && erasureDocumentId !== null && (
        <DocumentErasureDialog
          initialDocumentId={erasureDocumentId}
          documents={
            uploaded &&
            !myDocuments?.some((doc) => doc.id === uploaded.documentId)
              ? [
                  { id: uploaded.documentId, title: uploaded.name },
                  ...(myDocuments ?? []),
                ]
              : (myDocuments ?? [])
          }
          documentsLoading={myDocumentsQuery.isPending}
          documentsError={myDocumentsQuery.isError}
          onRefreshDocuments={() => void myDocumentsQuery.refetch()}
          onDeleted={id => {
            setToast(t('request.erasure.personalDone'))
            if (uploaded?.documentId === id) setUploaded(null)
            if (chosen && 'documentId' in chosen && chosen.documentId === id) setDraftId('')
          }}
          onClose={() => setErasureDocumentId(null)}
        />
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
