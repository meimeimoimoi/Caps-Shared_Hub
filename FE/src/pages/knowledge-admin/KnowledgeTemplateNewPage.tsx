import {
  ReviewRequirements,
  useReviewRequirements,
} from '@/features/knowledgeAdmin-templates/components/TemplateReview'
import { useId, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ChevronDown,
  ChevronUp,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ClipboardPaste,
  Eye,
  FileUp,
  FileText,
  FileSymlink,
  LoaderCircle,
  PencilLine,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { TemplateDraftUploadError } from '@/features/knowledgeAdmin-templates/api/templatesApi'
import { isKnowledgeDemo } from '@/lib/knowledge-data-source'
import type { SchemaField } from '@/features/drafting/types'
import { useUnsavedInput } from '@/features/drafting/hooks/useUnsavedInput'
import { useFileDrop } from '@/features/review-case/hooks/useFileDrop'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import {
  FIELD_TYPE,
  FILL_MODE,
  LEGAL_TOPICS,
  SEMANTIC_ROLE,
  TEMPLATE_CATEGORY,
} from '../../features/knowledgeAdmin-templates/constants'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Modal } from '@/components/ui/feedback/modal'
import {
  TemplateFormPreview,
  TemplatePaperPreview,
} from '../../features/knowledgeAdmin-templates/components/TemplatePreview'
import { DocxPreview } from '../../features/knowledgeAdmin-templates/components/DocxPreview'
import { PreviewDialog } from '../../features/knowledgeAdmin-templates/components/PreviewDialog'
import { TemplateJsonImport } from '../../features/knowledgeAdmin-templates/components/TemplateJsonImport'
import { parseQuickFields } from '../../features/knowledgeAdmin-templates/utils/quickFields'
import {
  fieldAnchor,
  fieldsFromDocx,
  formIntro,
  type Anchor,
  type FoundField,
} from '../../features/knowledgeAdmin-templates/utils/docxFields'
import {
  docxBlocks,
  renderDocx,
} from '../../features/knowledgeAdmin-templates/utils/renderDocx'
import {
  useCreateTemplate,
  useTemplates,
} from '../../features/knowledgeAdmin-templates/hooks/useTemplates'
import { sampleFills } from '../../features/knowledgeAdmin-templates/utils/sampleFills'
import {
  docxSuggestions,
  SAMPLE_VALUE,
  SAMPLE_PERCENT,
  templateFieldId as toFieldId,
} from '../../features/knowledgeAdmin-templates/utils/docxSuggestions'
import {
  templateIssues,
  toCondition,
  type TemplateIssue,
  type Trigger,
} from '../../features/knowledgeAdmin-templates/utils/validation'

// Single-line controls keep the shared control height; text areas take the height of their rows.
// A light border instead of the dark shared control border, darkening on hover; focus swaps the global black outline
// for a single accent border.
const fieldCls =
  'border-fg-muted/30 hover:border-fg-muted/60 focus:border-accent focus-visible:outline-none rounded-control bg-paper w-full border px-3 text-base font-normal transition-colors placeholder:text-fg-muted aria-invalid:border-danger'
const inputCls = `${fieldCls} h-control`
const areaCls = `${fieldCls} py-2`
const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
const numberOrUnset = (text: string) =>
  text.trim() === '' ? undefined : Number(text)
const iconBtn = 'btn btn-ghost px-2'

function Field({
  label,
  hint,
  required = false,
  as: Tag = 'label',
  children,
}: {
  label: string
  hint?: string
  required?: boolean
  /** 'div' around a PageSelect: a <label> would forward clicks on its menu options back to the trigger */
  as?: 'label' | 'div'
  children: ReactNode
}) {
  return (
    <Tag className="flex flex-col gap-1.5 text-sm font-semibold">
      <span className="flex h-5 items-center gap-1.5">
        <span>
          {label}
          {required && (
            <span aria-hidden="true" className="text-danger">
              {' '}
              *
            </span>
          )}
        </span>
        {/* Negative margin keeps the help button from making this label taller than its neighbours */}
        {hint && (
          <span className="-my-1.5 inline-flex">
            <HelpTip label={label}>{hint}</HelpTip>
          </span>
        )}
      </span>
      {children}
    </Tag>
  )
}

const toOptions = (map: Record<string, string>) =>
  Object.entries(map).map(([value, label]) => ({ value, label }))

/* The shared select drawn like this page's inputs. Its own label is kept for screen readers only, since the
 * surrounding Field (or the row) already shows one; the id sits on a wrapper so a problem can point at it. */
function PageSelect({
  id,
  label,
  value,
  onChange,
  options,
  placeholder,
  invalid = false,
  className,
}: {
  id?: string
  label: string
  value: string
  onChange: (value: string) => void
  options: readonly { value: string; label: string }[]
  placeholder?: string
  invalid?: boolean
  className?: string
}) {
  return (
    <div id={id} className={cn('min-w-0 font-normal', className)}>
      <CustomSelect
        label={label}
        value={value}
        onChange={onChange}
        options={options}
        placeholder={placeholder}
        className="[&>span:first-child]:sr-only"
        triggerClassName={cn(
          'rounded-control bg-paper border-fg-muted/30 hover:border-fg-muted/60 text-base font-normal',
          invalid && 'border-danger hover:border-danger'
        )}
      />
    </div>
  )
}

const OPERATORS = [
  { value: '>', label: 'lớn hơn' },
  { value: '>=', label: 'từ … trở lên' },
  { value: '<', label: 'nhỏ hơn' },
  { value: '<=', label: 'tới …' },
  { value: '==', label: 'bằng' },
  { value: '!=', label: 'khác' },
]
// anchor: the blank chosen in the file; null = none, unset = the blank found under the field's name
type Draft = Omit<SchemaField, 'id' | 'anchor'> & {
  key: number
  anchor?: Anchor | null
}
const emptyField = (key: number, group = ''): Draft => ({
  key,
  label: '',
  group,
  type: 'text',
  required: true,
  hint: '',
})

// Fields stay in display order (by group, groups in order of first appearance), so "Trường N" reads the same everywhere
const regroup = (list: Draft[]) =>
  [...new Set(list.map((f) => f.group.trim()))].flatMap((g) =>
    list.filter((f) => f.group.trim() === g)
  )

// Focus once React has drawn the change (an added or moved row)
const focusSoon = (id: string, fallback?: string) =>
  requestAnimationFrame(() => {
    const el = document.getElementById(id)
    const target =
      el && !el.matches(':disabled')
        ? el
        : fallback
          ? document.getElementById(fallback)
          : null
    target?.focus()
  })

type Start = 'blank' | 'file'
const START_OPTIONS: { value: Start; label: string; icon: typeof FileText }[] =
  [
    { value: 'blank', label: 'Tự khai báo', icon: PencilLine },
    { value: 'file', label: 'Tải file lên', icon: FileUp },
  ]

/** Hide a duplicated equation in the suggestion heading while keeping the imported field label. */
function suggestionFieldTitle(label: string, printed: string) {
  const code = label.match(/^\[([a-z]*\d+[a-z]?|[a-z])\]/i)?.[1]
  if (!code) return label

  const equation = label.slice(code.length + 2).match(/\[?([a-z]*\d+[a-z]?|[a-z])\]?\s*=\s*(.+)$/i)
  if (!equation || equation[1].toLowerCase() !== code.toLowerCase()) return label

  const normalize = (text: string) => text.replace(/\s/g, '').toLowerCase()
  const expected = normalize(printed)
  const position = code.length + 2 + (equation.index ?? 0)
  const prefix = label.slice(0, position).trimEnd()
  const rhs = normalize(equation[2])
  if (rhs !== expected && !(prefix.endsWith('(') && rhs === expected + ')')) return label

  return prefix.replace(/[:(]\s*$/, '').trimEnd() || label
}

/* Create a template, or the next version of one when its code already exists: optional sample file (.docx),
 * general info, the blanks users must fill grouped as they appear on their form. Nothing reaches users until
 * the maker submits it for review from the template page. */
function SuggestionDisclosure({ title, compact = false, children }: {
  title: ReactNode
  compact?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen(value => !value)}
        className={cn(
          'flex cursor-pointer items-center rounded-lg border-0 text-left transition-colors hover:bg-sunken focus-visible:!outline-none focus-visible:!shadow-none focus-visible:bg-accent-soft motion-reduce:transition-none',
          compact ? 'col-start-1 row-start-2 w-fit -ml-1 gap-1 px-1 py-1 text-sm font-medium text-accent-text' : 'w-full gap-2 px-4 py-4 text-fg-strong',
        )}>
        {title}
        <ChevronDown size={compact ? 14 : 18} aria-hidden="true" className={cn(
          'text-accent-text shrink-0 transition-transform duration-300 motion-reduce:transition-none',
          !compact && 'ml-auto', open && 'rotate-180',
        )} />
      </button>
      <div id={panelId} inert={!open} className={cn(
        'grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
        compact && 'col-span-full row-start-3 min-w-0',
        open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
      )}>
        <div className="min-h-0 overflow-hidden">{children}</div>
      </div>
    </>
  )
}
export default function KnowledgeTemplateNewPage() {
  const nav = useKnowledgeNav()
  const navigate = useNavigate()
  const create = useCreateTemplate()
  const { state } = useLocation() as {
    state: { crawledSource?: { page: string; files: { name: string; url?: string }[] } } | null
  }
  const crawledSource = state?.crawledSource
  const [loadingCrawledFile, setLoadingCrawledFile] = useState(false)
  const [crawledFileError, setCrawledFileError] = useState<{ name: string; url: string } | null>(null)
  const requirements = useReviewRequirements()
  const [start, setStart] = useState<Start>('blank')
  const [file, setFile] = useState<File | null>(null)
  // A .json upload is saved as written by its own panel; a .docx upload feeds the editor below
  const [jsonFile, setJsonFile] = useState<File | null>(null)
  const showEditor = start === 'blank' || (start === 'file' && file !== null)
  const [fileError, setFileError] = useState<string | null>(null)
  // "Tạo phiên bản" on a template page opens this page with that template's code filled in
  const [params] = useSearchParams()
  const [code, setCode] = useState(() => params.get('code') ?? '')
  // The server matches templates by code, so saving an existing code updates that template instead of adding one
  const { data: templates } = useTemplates()
  const existing = templates?.find(
    (t) => code.trim() && t.code?.toLowerCase() === code.trim().toLowerCase()
  )
  const latest = existing?.versions[0]
  // Revision this edit started from: a refetch (SignalR, focus) must not move it past someone else's save
  const [base, setBase] = useState(() => ({
    id: existing?.id,
    revision: latest?.revision,
  }))
  if (base.id !== existing?.id)
    setBase({ id: existing?.id, revision: latest?.revision })
  // Saving over an unpublished draft replaces it; after a published version it starts the next one
  const nextVersion = latest
    ? latest.version +
      (latest.status === 'DRAFT' || latest.status === 'REJECTED' ? 0 : 1)
    : 1
  // Year of the form this version follows; a new year's form is saved as the next version
  const [taxYear, setTaxYear] = useState(String(new Date().getFullYear()))
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('')
  const [description, setDescription] = useState('')
  const [changelog, setChangelog] = useState('')
  const [purpose, setPurpose] = useState('')
  const [topics, setTopics] = useState('')
  // The uploaded form's title and scope line, for the suggested purpose
  const [intro, setIntro] = useState<ReturnType<typeof formIntro> | null>(null)
  // Coming from a template page: carry its name and description into the next version once loaded
  const [carried, setCarried] = useState(false)
  if (!carried && existing && params.get('code')) {
    setCarried(true)
    setTitle(existing.title)
    setDescription(existing.description)
  }
  const [anchorDocs, setAnchorDocs] = useState('')
  const [guidanceUrl, setGuidanceUrl] = useState('')
  const [suggestions, setSuggestions] = useState<ReturnType<typeof docxSuggestions>>(new Map())
  const [triggers, setTriggers] = useState<Trigger[]>([])
  const [fields, setFields] = useState<Draft[]>([emptyField(1)])
  const [open, setOpen] = useState<number | null>(null)
  const [focusKey, setFocusKey] = useState<number>()
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const uploadGuidance = error instanceof TemplateDraftUploadError
    ? error.guidance
    : undefined
  // The blanks found in the file; a field takes one by name or by the admin's choice
  const [blanks, setBlanks] = useState<FoundField[]>([])
  // A trigger left on a removed or renamed field is unfinished, not sent with an id the server rejects
  const fieldIds = new Set(fields.map((f) => toFieldId(f.label)))
  const narrativeSources = fields.filter(source => source.type === 'money' && source.label.trim() &&
    (!source.fillMode || source.fillMode === 'user_input' || source.fillMode === 'computed'))
  const narrativeIds = new Set(narrativeSources.map(source => toFieldId(source.label)))
  const input = {
    fileName: file?.name ?? '',
    code: code.trim(),
    title: title.trim(),
    description: description.trim(),
    category,
    changelog: changelog.trim() || 'Phiên bản đầu tiên.',
    taxYear: Number(taxYear),
    legalMetadata: {
      ...(purpose.trim() ? { purpose: purpose.trim() } : {}),
      topics: lines(topics),
      anchorDocuments: lines(anchorDocs),
      guidanceUrl: guidanceUrl.trim() || undefined,
      expertReviewTriggers: triggers.map((t) => ({
        when: toCondition(t, fieldIds),
        message: t.message.trim(),
      })),
    },
    fields: fields.map(
      ({
        key: _key,
        hint,
        anchor: chosen,
        formula,
        sourceFields,
        options,
        min,
        max,
        ...f
      }) => {
        // An anchor only means something next to its file, so a removed file takes the anchors with it
        const anchor = file ? fieldAnchor(blanks, f.label, chosen) : undefined
        return {
          ...f,
          id: toFieldId(f.label),
          label: f.label.trim(),
          group: f.group.trim(),
          ...(hint?.trim() ? { hint: hint.trim() } : {}),
          ...(anchor ? { anchor } : {}),
          // Keys only go out with the field type or fill mode they belong to
          ...(f.fillMode === 'computed'
            ? { formula: formula?.trim() ?? '' }
            : {}),
          ...(f.fillMode === 'ai_narrative' ? { sourceFields: (sourceFields ?? []).filter(id => narrativeIds.has(id)) } : {}),
          ...(f.type === 'select'
            ? { options: (options ?? []).map((o) => o.trim()).filter(Boolean) }
            : {}),
          ...((f.type === 'money' || f.type === 'year') && min !== undefined
            ? { min }
            : {}),
          ...((f.type === 'money' || f.type === 'year') && max !== undefined
            ? { max }
            : {}),
        }
      }
    ),
  }
  const issues = templateIssues(input)
  const suggestionCount = fields.filter(field => suggestions.has(field.label)).length
  const guidanceCount = suggestionCount + issues.length
  const fieldOptions = fields
    .filter((f) => f.label.trim())
    .map((f) => ({ value: toFieldId(f.label), label: f.label.trim() }))
  const groups = [...new Set(fields.map((f) => f.group.trim()).filter(Boolean))]
  // Consecutive fields of one group; the list is kept grouped, so each group is one run
  const sections = fields.reduce<
    { name: string; items: { f: Draft; i: number }[] }[]
  >((acc, f, i) => {
    const last = acc.at(-1)
    if (last && last.name === f.group.trim()) last.items.push({ f, i })
    else acc.push({ name: f.group.trim(), items: [{ f, i }] })
    return acc
  }, [])
  // Unfinished fields still show, under stand-in names, so the layout is visible while typing
  const previewFields = input.fields.map((f, i) => ({
    ...f,
    id: String(fields[i].key),
    label: f.label || `Trường ${i + 1}`,
    group: f.group || 'Chưa đặt nhóm',
  }))
  const [quick, setQuick] = useState<string | null>(null)
  const [scan, setScan] = useState<string | null>(null)
  // Drives the icon and colour of the scan message
  const [scanState, setScanState] = useState<'loading' | 'found' | 'failed'>(
    'loading'
  )
  const [clearing, setClearing] = useState(false)
  const scanRun = useRef(0)
  const picker = useRef<HTMLInputElement>(null)
  const [view, setView] = useState<'form' | 'paper' | 'file'>('form')
  const [zoomed, setZoomed] = useState(false)
  // With a file its own pages are the paper view, so "Trang giấy" gives way to "File mẫu"
  const shown = file
    ? view === 'form'
      ? 'form'
      : 'file'
    : view === 'file'
      ? 'form'
      : view
  const fills = sampleFills(previewFields)
  const focusId = focusKey === undefined ? undefined : String(focusKey)
  const quickFields = parseQuickFields(quick ?? '', fields.at(-1)?.group)
  const dirty =
    Boolean(file) ||
    [code, title, category, description, changelog].some((v) => v.trim()) ||
    fields.some((f) => f.label.trim() || f.hint?.trim())
  const guard = useUnsavedInput(dirty)

  const edit = (change: (list: Draft[]) => Draft[]) =>
    setFields((list) => regroup(change(list)))
  const update = (key: number, patch: Partial<Draft>) =>
    edit((list) => list.map((f) => (f.key === key ? { ...f, ...patch } : f)))
  const setGroupFields = (keys: Set<number>, patch: Partial<Draft>) =>
    edit((list) => list.map((f) => (keys.has(f.key) ? { ...f, ...patch } : f)))
  const addField = (group: string) => {
    const key = Math.max(0, ...fields.map((f) => f.key)) + 1
    edit((list) => [...list, emptyField(key, group)])
    focusSoon(`field-${key}-label`)
  }
  const removeField = (key: number) => {
    const i = fields.findIndex((f) => f.key === key)
    const near = fields[i + 1] ?? fields[i - 1]
    edit((list) => list.filter((f) => f.key !== key))
    if (near) focusSoon(`field-${near.key}-label`)
  }
  // Up or down within its group; a group's fields stay together
  const moveField = (key: number, step: -1 | 1) => {
    edit((list) => {
      const i = list.findIndex((f) => f.key === key)
      const j = i + step
      if (list[j]?.group.trim() !== list[i].group.trim()) return list
      const moved = [...list]
      ;[moved[i], moved[j]] = [moved[j], moved[i]]
      return moved
    })
    focusSoon(`field-${key}-${step < 0 ? 'up' : 'down'}`, `field-${key}-label`)
  }
  // Pasted fields go after the ones already typed; untouched blank rows are dropped
  const addQuick = () => {
    edit((list) => {
      let key = Math.max(...list.map((x) => x.key))
      return [
        ...list.filter((x) => x.label.trim() || x.hint?.trim()),
        // Placed now, so renaming a found field later keeps its blank
        ...quickFields.map((f) => ({
          ...f,
          hint: '',
          key: ++key,
          anchor: fieldAnchor(blanks, f.label),
        })),
      ]
    })
    setQuick(null)
  }
  // Drag and drop ignores the input's `accept`, so the extension is checked here; the title defaults to the file name
  const pick = (f?: File) => {
    if (!f) return
    if (!/\.docx$/i.test(f.name))
      return setFileError('Chỉ nhận file Word (.docx).')
    setFileError(null)
    setFile(f)
    // Places chosen in the previous file mean nothing in this one; fields find theirs by name again
    const dropped = fields.filter((x) => x.anchor).length
    const note = dropped
      ? `\nĐã bỏ ${dropped} vị trí cũ và đối chiếu lại theo tên trường.`
      : ''
    setBlanks([])
    setSuggestions(new Map())
    setFields((list) => list.map(({ anchor: _anchor, ...x }) => x))
    setView('file')
    // Keep the imported positions so fields can be reviewed directly on the document.
    const run = ++scanRun.current
    setScanState('loading')
    setScan('Đang tìm chỗ trống trong file…')
    renderDocx(f)
      .then((root) => {
        const blocks = docxBlocks(root)
        const found = fieldsFromDocx(blocks)
        const nextSuggestions = docxSuggestions(blocks, found)
        if (run === scanRun.current) {
          setIntro(formIntro(blocks))
          setSuggestions(nextSuggestions)
        }
        return { found, nextSuggestions }
      })
      .then(({ found, nextSuggestions }) => {
        if (run !== scanRun.current) return
        setBlanks(found)
        if (found.length) {
          setFields((list) => {
            const kept = list.filter(
              (field) =>
                field.label.trim() ||
                field.hint?.trim() ||
                field.group.trim() ||
                field.type !== 'text' ||
                !field.required ||
                field.fillMode
            )
            const ids = new Set(kept.map((field) => toFieldId(field.label)))
            let key = Math.max(0, ...list.map((field) => field.key))
            return regroup([
              ...kept.map((field) => {
                // Match fields imported before bracketed indicator codes were normalized.
                const label = field.label.replace(/^\[\[([a-z0-9]+)\]\]/i, '[$1]')
                if (label !== field.label && found.some(item => item.label === label))
                  field = { ...field, label }
                const previous = suggestions.get(field.label)
                const wasAutomatic = previous?.kind === 'formula' && field.formula === previous.formula
                  && field.fillMode === 'computed'
                const next = nextSuggestions.get(field.label)
                if (next?.kind === 'formula' && (wasAutomatic || (!field.formula &&
                    (!field.fillMode || field.fillMode === 'computed')))) {
                  return { ...field, fillMode: 'computed' as const, type: 'money' as const, formula: next.formula }
                }
                if (wasAutomatic && found.some((item) => item.label === field.label))
                  return { ...field, fillMode: undefined, formula: undefined }
                return field
              }),
              ...found
                .filter((field) => {
                  const id = toFieldId(field.label)
                  if (ids.has(id)) return false
                  ids.add(id)
                  return true
                })
                .map((field) => {
                  const suggestion = nextSuggestions.get(field.label)
                  return {
                    ...field,
                    key: ++key,
                    ...(suggestion?.kind === 'formula'
                      ? { fillMode: 'computed' as const, type: 'money' as const, formula: suggestion.formula }
                      : {}),
                  }
                }),
            ])
          })
        }
        setScanState(found.length ? 'found' : 'failed')
        setScan(
          (found.length
            ? `Đã nhận diện ${found.length} chỗ trống.`
            : 'Không tìm thấy chỗ trống nào trong file; khai báo trường bên dưới.') +
            note
        )
      })
      .catch(() => {
        if (run !== scanRun.current) return
        setScanState('failed')
        setScan(
          'Không đọc được file để tìm chỗ trống; khai báo trường bên dưới.' +
            note
        )
      })
    if (!title.trim())
      setTitle(f.name.replace(/\.docx$/i, '').replace(/[-_]+/g, ' '))
  }
  // The control each problem points at
  const targetId = ({ target, field, trigger }: TemplateIssue) => {
    if (trigger !== undefined) return `tpl-trigger-${triggers[trigger].key}`
    if (field === undefined) return `tpl-${target}`
    const key = fields[field].key
    return target === 'group' ? `group-${key}` : `field-${key}-${target}`
  }
  const bad = (id: string) =>
    tried && issues.some((issue) => targetId(issue) === id)
  // A PageSelect's id sits on its wrapper, so the trigger inside takes the focus
  const focusIssue = (issue: TemplateIssue) => {
    setTried(true)
    if (issue.field !== undefined && (issue.target === 'formula' || issue.target === 'options'))
      setOpen(fields[issue.field].key)
    requestAnimationFrame(() => {
      const el = document.getElementById(targetId(issue))
      const control = el?.matches('input, select, textarea, button') ? el :
        el?.querySelector<HTMLElement>('input[aria-invalid="true"], button[aria-invalid="true"], textarea[aria-invalid="true"]')
        ?? el?.querySelector<HTMLElement>('input, select, textarea, button')
      control?.focus({ preventScroll: true })
      control?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    })
  }
  const dropDocx = () => {
    if (error instanceof TemplateDraftUploadError) setError(null)
    scanRun.current++
    setFile(null)
    setBlanks([])
    setSuggestions(new Map())
    setScan(null)
    setIntro(null)
  }
  // Uploaded files belong to the upload start, so declaring by hand drops them
  const chooseStart = (next: Start) => {
    // Upload opens the file picker straight away; the page switches only once a file is picked
    if (next === 'file' && !file && !jsonFile) {
      picker.current?.click()
      return
    }
    setStart(next)
    if (next === 'blank') {
      if (file) dropDocx()
      setJsonFile(null)
    }
    setFileError(null)
  }
  // One upload box takes both kinds; the extension decides which path the file goes down
  const pickUpload = (f?: File) => {
    if (!f) return
    // A wrong file keeps the current start, so the page never lands on an empty upload view
    if (!/\.(docx|json)$/i.test(f.name))
      return setFileError('Chỉ nhận file Word (.docx) hoặc JSON (.json).')
    setFileError(null)
    if (error instanceof TemplateDraftUploadError) setError(null)
    setStart('file')
    if (/\.json$/i.test(f.name)) {
      if (file) dropDocx()
      setJsonFile(f)
      return
    }
    setJsonFile(null)
    pick(f)
  }

  const fileDrop = useFileDrop((files) => {
    if (files.length > 1) {
      setFileError('Chỉ tải lên một file mỗi lần.')
      return
    }
    pickUpload(files[0])
  }, busy)
  const openCrawledWord = async (source: { name: string; url: string }) => {
    setLoadingCrawledFile(true)
    setCrawledFileError(null)
    try {
      const response = await fetch(source.url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
      const maxBytes = 10 * 1024 * 1024
      if (!response.ok || Number(response.headers.get('Content-Length')) > maxBytes) throw new Error()
      const blob = await response.blob()
      const [first, second, third, fourth] = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
      if (blob.size > maxBytes || first !== 0x50 || second !== 0x4b || third !== 3 || fourth !== 4) throw new Error()
      pickUpload(new File([blob], source.name, { type: blob.type }))
    } catch {
      setCrawledFileError(source)
    } finally {
      setLoadingCrawledFile(false)
    }
  }

  // One sentence from what the page already knows; the admin edits it from there
  const name = intro?.heading ?? title.trim()
  const issuedBy = lines(anchorDocs)
  const purposeHint = name
    ? `${name}${code.trim() ? ` (mẫu ${code.trim()})` : ''}${taxYear ? `, năm tính thuế ${taxYear}` : ''}${intro?.scope ? `, ${intro.scope.charAt(0).toLowerCase()}${intro.scope.slice(1)}` : ''}.${issuedBy.length ? ` Ban hành kèm theo ${issuedBy.join(', ')}.` : ''}`
    : ''
  const topicLines = lines(topics).map((t) => t.toLowerCase())
  const topicHints = LEGAL_TOPICS.filter(
    (t) => !topicLines.includes(t.toLowerCase())
  )
  // What the preview dialog opened from the side column shows
  const previewBody =
    shown === 'file' && file ? (
      <DocxPreview file={file} fills={fills} focusId={focusId} />
    ) : shown === 'form' ? (
      <TemplateFormPreview
        title={input.title || 'Tên mẫu'}
        description={input.description}
        fields={previewFields}
      />
    ) : (
      <TemplatePaperPreview
        code={input.code}
        title={input.title || 'Tên mẫu'}
        fields={previewFields}
      />
    )

  return (
    <KnowledgeLayout
      {...nav}
      section="templates"
      title="Tạo mẫu"
      breadcrumb={
        <>
          <Link to="/knowledge/templates" className="hover:text-fg-strong">
            Mẫu văn bản
          </Link>{' '}
          <span aria-hidden="true">/</span>{' '}
          <span className="text-fg-strong" aria-current="page">
            Tạo mẫu
          </span>
        </>
      }
    >
      <div
        className={cn(
          'mx-auto mb-6 flex items-center gap-2.5',
          !showEditor ? 'max-w-3xl' : 'max-w-7xl'
        )}
      >
        <h1 className="text-fg-strong font-sans text-2xl font-semibold tracking-tight">
          Tạo mẫu
        </h1>
        <HelpTip label="Về trang tạo mẫu">
          Khai báo các chỗ trống người dùng cần điền; file mẫu (.docx) là tùy
          chọn. Mẫu mới chỉ hiện với người dùng sau khi quản trị viên hệ thống
          duyệt. Bạn có thể lưu nháp rồi hoàn thiện ở trang chi tiết. Nhập mã
          của một mẫu đã có để lưu phiên bản mới cho mẫu đó.
        </HelpTip>
      </div>

      <div
        className={cn(
          '[&_section.paper]:border-border mx-auto grid gap-6 [&_h2]:font-sans [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-sans [&_section.paper]:rounded-xl [&_section.paper]:border [&_section.paper]:shadow-none',
          // Top-aligned so the side column can pin instead of stretching to the form's height
          !showEditor
            ? 'max-w-3xl'
            : 'max-w-7xl lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start'
        )}
      >
        <div className="min-w-0 space-y-6">
        <form
          id="tpl-new"
          noValidate
          className="min-w-0 space-y-6"
          // Enter in a text box must not save a half-done template; only the button saves
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement)
              e.preventDefault()
          }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!showEditor || latest?.status === 'PENDING_APPROVAL') return
            if (issues.length) {
              focusIssue(issues[0])
              return
            }
            setBusy(true)
            setError(null)
            create(file, {
              ...input,
              expectedRevision: base.revision,
              ...(!existing && {
                expertFields: requirements.fields,
                requiresChecklist: requirements.required,
                items: requirements.required ? requirements.items : null,
                asksFiling: requirements.asksFiling,
              }),
            })
              .then((id) => {
                guard.allowNavigation.current = true
                navigate(`/knowledge/templates/${id}`)
              })
              .catch((err: Error) => setError(err))
              .finally(() => setBusy(false))
          }}
        >
          {/* Fill suggestions take the second column when available. */}
          <div
            className={cn(
              'grid gap-6',
              showEditor && 'lg:grid-cols-[minmax(15.5rem,1fr)_minmax(0,1.9fr)]'
            )}
          >
            <section
              className={cn(
                'paper min-w-0 self-start scroll-mt-6 p-4 transition-colors motion-reduce:transition-none',
                fileDrop.over && 'border-accent bg-accent-soft ring-1 ring-accent',
              )}
              {...fileDrop.props}
              aria-labelledby="new-start"
            >
              <h2
                id="new-start"
                tabIndex={-1}
                className="text-h2 flex items-center gap-2"
              >
                Cách tạo mẫu
                <HelpTip label="Cách tạo mẫu">
                  Tự khai báo: gõ từng chỗ trống người dùng cần điền. Tải file
                  lên: file Word (.docx) có sẵn bố cục thì hệ thống tự tìm các
                  chỗ trống để bạn tạo trường, và người dùng gõ giá trị thẳng
                  vào file này khi nhập liệu; file JSON dùng khi mẫu có mã
                  trường, công thức hoặc giới hạn số đã định sẵn (ví dụ
                  03/TNDN), các trường được lưu nguyên như trong file.
                </HelpTip>
              </h2>
              <div
                role="radiogroup"
                aria-labelledby="new-start"
                className="mt-3 grid grid-cols-2 gap-2"
              >
                {START_OPTIONS.map(({ value, label, icon: Icon }) => {
                  const on = start === value
                  return (
                    <label
                      key={value}
                      className={cn(
                        'flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border px-2 py-2 text-center text-sm font-semibold underline-offset-4 transition-colors has-[:focus-visible]:underline',
                        on
                          ? 'border-accent/40 bg-accent-soft text-accent-text'
                          : 'border-border-subtle text-fg-muted hover:bg-surface-muted'
                      )}
                    >
                      <input
                        type="radio"
                        name="tpl-start"
                        value={value}
                        checked={on}
                        onChange={() => chooseStart(value)}
                        className="sr-only"
                      />
                      <Icon
                        size={17}
                        aria-hidden="true"
                      />
                      {label}
                    </label>
                  )
                })}
              </div>
              <input
                ref={picker}
                type="file"
                tabIndex={-1}
                aria-hidden="true"
                accept=".docx,.json,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/json"
                className="hidden"
                onChange={(e) => {
                  pickUpload(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              {!file && !jsonFile && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => picker.current?.click()}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border-control px-3 py-3 text-sm text-fg-muted transition-colors hover:bg-sunken focus-visible:bg-accent-soft motion-reduce:transition-none"
                >
                  <FileUp size={16} className="shrink-0 text-accent-text" aria-hidden="true" />
                  Kéo thả tệp Word (.docx)
                </button>
              )}
              {(file || jsonFile) && (
                <p className="mt-3 text-xs text-fg-muted">Thả file vào đây để thay file hiện tại</p>
              )}
              {start === 'file' && (
                <div className="mt-3">
                  {jsonFile ? (
                    // Forms with set field ids and formulas (e.g. 03/TNDN) are saved from JSON as written
                    <TemplateJsonImport
                      file={jsonFile}
                      onClear={() => {
                        setJsonFile(null)
                        setStart('blank')
                      }}
                      allowNavigation={guard.allowNavigation}
                    />
                  ) : file ? (
                    <div className="border-border-subtle bg-surface-muted rounded-xl border p-3">
                      <div className="flex items-center gap-3">
                        <span className="bg-paper border-border-subtle text-accent-text grid size-10 shrink-0 place-items-center rounded-lg border">
                          <FileText size={20} aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p
                            title={file.name}
                            className="text-fg-strong truncate text-sm font-semibold"
                          >
                            {file.name}
                          </p>
                          <p className="text-fg-muted num text-caption">
                            Word ·{' '}
                            {file.size < 1_048_576
                              ? `${Math.max(1, Math.round(file.size / 1024))} KB`
                              : `${(file.size / 1_048_576).toFixed(1)} MB`}
                          </p>
                        </div>
                        {/* Picking again swaps the file in place; its blanks are scanned anew */}
                        <label title="Đổi file" className={cn(iconBtn, 'relative shrink-0 cursor-pointer focus-within:bg-accent-soft focus-within:text-accent-text')}>
                          <FileSymlink size={17} aria-hidden="true" />
                          <input
                            type="file"
                            aria-label="Đổi file"
                            accept=".docx,.json,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/json"
                            className="sr-only"
                            onChange={(e) => {
                              pickUpload(e.target.files?.[0])
                              e.target.value = ''
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          // With no drop zone, an empty upload start has nothing to show; go back to declaring by hand
                          onClick={() => {
                            dropDocx()
                            setStart('blank')
                          }}
                          aria-label={`Bỏ file ${file.name}`}
                          title="Bỏ file"
                          className={cn(iconBtn, 'hover:text-danger h-8')}
                        >
                          <Trash2 size={17} aria-hidden="true" />
                        </button>
                      </div>
                      {scan && (
                        <p
                          role="status"
                          className={cn(
                            'border-border-subtle mt-3 flex items-start gap-2 border-t pt-3 text-sm',
                            scanState === 'found'
                              ? 'text-fg-strong'
                              : scanState === 'failed'
                                ? 'text-warning'
                                : 'text-fg-muted'
                          )}
                        >
                          {scanState === 'loading' ? (
                            <LoaderCircle
                              size={16}
                              aria-hidden="true"
                              className="mt-0.5 shrink-0 animate-spin motion-reduce:animate-none"
                            />
                          ) : scanState === 'found' ? (
                            <CircleCheck
                              size={16}
                              aria-hidden="true"
                              className="mt-0.5 shrink-0 text-success"
                            />
                          ) : (
                            <CircleAlert
                              size={16}
                              aria-hidden="true"
                              className="mt-0.5 shrink-0"
                            />
                          )}
                          <span className="min-w-0">
                            {scan.split('\n').map((line, index) => (
                              <span key={index} className={cn('block', index > 0 ? 'mt-1 text-xs text-fg-muted' : 'font-medium')}>
                                {line}
                              </span>
                            ))}
                          </span>
                        </p>
                      )}
                    </div>
                  ) : null}
                </div>
              )}
              {fileError && (
                <p role="alert" className="text-danger mt-2 text-sm">
                  {fileError}
                </p>
              )}
            </section>
            {crawledSource && (
              <section className="paper space-y-3 p-5 md:p-6" aria-labelledby="crawled-word">
                <h2 id="crawled-word" className="text-h2">Tài liệu từ nguồn thu thập</h2>
                <a href={crawledSource.page} target="_blank" rel="noopener noreferrer" className="text-accent-text underline">
                  Mở trang nguồn
                </a>
                <ul className="space-y-2">
                  {crawledSource.files.map(({ name, url }) => (
                    <li key={`${name}:${url ?? ''}`}>
                      {url ? (
                        <button
                          type="button"
                          disabled={loadingCrawledFile}
                          className="btn btn-secondary"
                          onClick={() => void openCrawledWord({ name, url })}
                        >
                          {name}
                        </button>
                      ) : name}
                    </li>
                  ))}
                </ul>
                {crawledFileError && (
                  <p role="alert" className="text-sm">
                    Không mở được tệp trong Shared Hub.{' '}
                    <a href={crawledFileError.url} target="_blank" rel="noopener noreferrer" className="text-accent-text underline">
                      Tải {crawledFileError.name} từ nguồn
                    </a>
                    {' '}rồi chọn tệp đã tải.
                  </p>
                )}
                <button type="button" className="btn btn-secondary" onClick={() => picker.current?.click()}>
                  Chọn tệp Word đã tải
                </button>
                {crawledSource.files.length === 0 && (
                  <p className="text-sm">Tải bản Word từ trang nguồn nếu có. Nếu chỉ có PDF hoặc chữ trích xuất, cần đối chiếu vị trí các ô trước khi phát hành.</p>
                )}
              </section>
            )}
            {showEditor && guidanceCount > 0 && (
              <section className="paper @container min-w-0 self-start p-2" aria-label="Gợi ý cách điền">
                <SuggestionDisclosure title={<>
                  <span className="font-semibold">Gợi ý cách điền</span>
                  <span className="rounded-full bg-sunken px-2 text-xs leading-5 text-fg-muted tabular-nums">{guidanceCount}</span>
                </>}>
                {issues.length > 0 && (
                  <div className="mx-4 border-t border-border-subtle py-3">
                    <SuggestionDisclosure title={<>
                      <CircleAlert size={15} className="text-accent-text" aria-hidden="true" />
                      <span className="text-sm font-semibold">Mục cần sửa ({issues.length})</span>
                    </>}>
                    <ul className="mt-1">
                      {issues.map(issue => (
                        <li key={targetId(issue) + issue.message}>
                          <button type="button" onClick={() => focusIssue(issue)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-sunken hover:text-accent-text focus-visible:bg-accent-soft">
                            {issue.message}
                            <ChevronRight size={14} className="shrink-0 text-fg-muted" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    </SuggestionDisclosure>
                  </div>
                )}
                <ul className="mx-4 divide-y divide-border-subtle border-t border-border-subtle text-sm">
                  {fields.map((field) => {
                    const suggestion = suggestions.get(field.label)
                    if (!suggestion) return null
                    const sample = new Intl.NumberFormat('vi-VN').format
                    return (
                      <li key={field.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-3">
                          <p className="col-span-full row-start-1 min-w-0 wrap-anywhere pb-1 font-semibold leading-snug text-fg-strong">
                            {suggestion.kind === 'formula' ? suggestionFieldTitle(field.label, suggestion.printed) : field.label}
                          </p>
                          {suggestion.kind === 'formula' ? (
                            <SuggestionDisclosure title="Xem cách tính" compact>
                              <div className="border-border-subtle mt-2 space-y-2 border-l-2 pl-3 leading-relaxed">
                                <p className="w-full max-w-none overflow-x-auto whitespace-nowrap font-medium">{suggestion.printed} = <span className="tabular-nums">{sample(suggestion.sample)} đồng</span></p>
                                <ul className="text-fg-muted list-disc space-y-1 pl-4">
                                  {suggestion.sourceLabels.map((label, index) => (
                                    <li key={index}>{label} = <span className="whitespace-nowrap tabular-nums">{label.includes('%') ? `${SAMPLE_PERCENT}%` : `${sample(SAMPLE_VALUE)} đồng`}</span></li>
                                  ))}
                                </ul>
                              </div>
                            </SuggestionDisclosure>
                          ) : <p className="col-start-1 row-start-2 text-fg-muted">{suggestion.kind === 'narrative' ? 'Có thể để AI viết' : 'Cần kiểm tra'}</p>}
                        <div className="col-start-2 row-start-2 min-w-0 justify-self-end empty:hidden">
                            {suggestion.kind === 'formula' && field.fillMode === 'computed'
                              && field.formula === suggestion.formula ? (
                              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-success-soft px-2 py-1 text-xs font-medium text-success"><CircleCheck size={14} aria-hidden="true" />Đã áp dụng</span>
                            ) : suggestion.kind === 'formula' ? (
                              <button
                                type="button" className="btn btn-secondary"
                                onClick={() => update(field.key, { fillMode: 'computed', formula: suggestion.formula, type: 'money' })}
                              >
                                Dùng công thức
                              </button>
                            ) : suggestion.kind === 'narrative' && (
                              <PageSelect
                                label={`Cách điền ${field.label}`}
                                value={field.fillMode ?? 'user_input'}
                                onChange={(value) => update(field.key, { fillMode: value as SchemaField['fillMode'] })}
                                options={toOptions(FILL_MODE)}
                              />
                            )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
                </SuggestionDisclosure>
              </section>
            )}
            {showEditor && (
              <section
                className={cn(
                  'paper scroll-mt-6 space-y-4 p-5 md:p-6',
                  guidanceCount > 0 && 'lg:col-span-2'
                )}
                aria-labelledby="new-info"
              >
                <h2 id="new-info" tabIndex={-1} className="text-h2">
                  Thông tin chung
                </h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Mã mẫu" required>
                    <input
                      id="tpl-code"
                      required
                      aria-invalid={bad('tpl-code')}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder="vd. 03/TNDN"
                      className={`${inputCls} num`}
                    />
                  </Field>
                  <Field
                    label="Năm tính thuế"
                    required
                    hint="Người dùng chỉ soạn được hồ sơ của năm này từ phiên bản đang phát hành. Mẫu của năm mới thì lưu thành phiên bản mới rồi phát hành."
                  >
                    <input
                      id="tpl-taxYear"
                      required
                      type="number"
                      inputMode="numeric"
                      min={2000}
                      max={2100}
                      aria-invalid={bad('tpl-taxYear')}
                      value={taxYear}
                      onChange={(e) => setTaxYear(e.target.value)}
                      className={`${inputCls} num`}
                    />
                  </Field>
                </div>
                {existing && (
                  <p
                    role="status"
                    className="bg-warning-soft text-warning rounded-surface px-3 py-2 text-sm"
                  >
                    Đã có mẫu mã {existing.code}: “{existing.title}”. Lưu với mã
                    này sẽ{' '}
                    {latest?.status === 'DRAFT'
                      ? `thay bản nháp phiên bản ${nextVersion} chưa phát hành`
                      : `tạo bản nháp phiên bản ${nextVersion}`}{' '}
                    cho mẫu đó, không tạo mẫu mới.
                    {existing.status === 'ACTIVE' &&
                      ` Người dùng vẫn dùng bản đang phát hành cho tới khi quản trị viên duyệt phiên bản ${nextVersion}.`}{' '}
                    <Link
                      to={`/knowledge/templates/${existing.id}`}
                      className="font-semibold underline"
                    >
                      Mở mẫu này
                    </Link>
                  </p>
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Tên mẫu" required>
                    <input
                      id="tpl-title"
                      required
                      aria-invalid={bad('tpl-title')}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Nhóm" required as="div">
                    <PageSelect
                      id="tpl-category"
                      label="Nhóm"
                      invalid={bad('tpl-category')}
                      value={category}
                      onChange={setCategory}
                      options={toOptions(TEMPLATE_CATEGORY)}
                      placeholder="Chọn nhóm"
                    />
                  </Field>
                </div>
                <Field
                  label="Mô tả"
                  hint="Người dùng đọc dòng này khi chọn mẫu."
                >
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className={areaCls}
                  />
                </Field>
              </section>
            )}
          </div>
          {showEditor && (
            <>
              <section
                className="paper scroll-mt-6 p-5 md:p-6"
                aria-labelledby="new-fields"
              >
                {/* Clearing sits by the title so it is in reach before scrolling through a long field list */}
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="new-fields"
                    tabIndex={-1}
                    className="text-h2 flex items-center gap-2"
                  >
                    Chỗ trống người dùng cần điền
                    <HelpTip label="Chỗ trống người dùng cần điền">
                      Mỗi chỗ trống trong file mẫu là một trường. Trường cùng
                      nhóm hiện chung một khối trên form của người dùng, theo
                      thứ tự ở đây. Đổi nhóm hoặc thêm gợi ý cho một trường
                      trong phần Chi tiết của trường đó.
                    </HelpTip>
                  </h2>
                  {(fields.length > 1 ||
                    fields.some((f) => f.label.trim())) && (
                    <button
                      type="button"
                      onClick={() => setClearing(true)}
                      className="btn btn-ghost text-danger hover:bg-danger-soft ml-auto h-9 px-3 text-sm"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      Xóa tất cả ({fields.length})
                    </button>
                  )}
                </div>
                <datalist id="field-groups">
                  {groups.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
                <div className="mt-4 space-y-6">
                  {sections.map((s) => {
                    const keys = new Set(s.items.map((x) => x.f.key))
                    const head = s.items[0].f
                    return (
                      <div
                        key={`g:${s.name}`}
                        className="border-border-subtle rounded-xl border"
                      >
                        {/* Renamed on leaving the box: every keystroke would otherwise regroup the list under the caret.
                            Drawn as the group's title in a tinted header; its box only shows on hover and focus */}
                        <div className="bg-sunken border-border-subtle rounded-t-xl border-b px-3 py-1.5">
                          <input
                            key={head.group}
                            id={`group-${head.key}`}
                            aria-label="Tên nhóm"
                            placeholder="Đặt tên nhóm, ví dụ: Thông tin doanh nghiệp"
                            aria-invalid={bad(`group-${head.key}`)}
                            defaultValue={head.group}
                            onBlur={(e) => {
                              if (e.target.value !== head.group)
                                setGroupFields(keys, {
                                  group: e.target.value,
                                })
                            }}
                            onKeyDown={(e) =>
                              e.key === 'Enter' && e.currentTarget.blur()
                            }
                            className={cn(
                              inputCls,
                              'text-fg-strong border-transparent bg-transparent font-semibold placeholder:font-normal'
                            )}
                          />
                        </div>
                        <ol className="divide-border-subtle divide-y px-3">
                          {s.items.map(({ f, i }, n) => (
                            <li
                              key={f.key}
                              role="group"
                              aria-label={`Trường ${i + 1}`}
                              onFocus={() => setFocusKey(f.key)}
                              className="group/row py-3"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  aria-hidden="true"
                                  className="num text-fg-muted w-6 shrink-0 text-sm"
                                >
                                  {i + 1}
                                </span>
                                <input
                                  id={`field-${f.key}-label`}
                                  aria-label={`Tên trường ${i + 1}`}
                                  aria-invalid={bad(`field-${f.key}-label`)}
                                  placeholder="Tên trường"
                                  value={f.label}
                                  onChange={(e) =>
                                    update(f.key, { label: e.target.value })
                                  }
                                  className={cn(inputCls, 'min-w-36 flex-1')}
                                />
                                <PageSelect
                                  label={`Kiểu dữ liệu trường ${i + 1}`}
                                  value={f.type}
                                  onChange={(v) =>
                                    update(f.key, {
                                      type: v as SchemaField['type'],
                                    })
                                  }
                                  options={toOptions(FIELD_TYPE)}
                                  className="w-36"
                                />
                                <label className="flex cursor-pointer items-center gap-2 text-sm">
                                  <input
                                    type="checkbox"
                                    checked={f.required}
                                    onChange={(e) =>
                                      update(f.key, {
                                        required: e.target.checked,
                                      })
                                    }
                                    className="app-custom-checkbox"
                                  />
                                  Bắt buộc
                                </label>
                                {file && blanks.length > 0 && (
                                  <>
                                    {/* A line break: the position and the row's buttons share the second line */}
                                    <span
                                      aria-hidden="true"
                                      className="basis-full"
                                    />
                                    <div className="ml-8 flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
                                      <span
                                        aria-hidden="true"
                                        className="shrink-0"
                                      >
                                        Vị trí
                                      </span>
                                      <PageSelect
                                        id={`field-${f.key}-anchor`}
                                        label={`Vị trí trường ${i + 1} trên file`}
                                        invalid={bad(`field-${f.key}-anchor`)}
                                        value={String(
                                          blanks.findIndex(
                                            (b) =>
                                              b.anchor ===
                                              input.fields[i].anchor
                                          )
                                        )}
                                        onChange={(v) =>
                                          update(f.key, {
                                            anchor:
                                              v === '-1'
                                                ? null
                                                : blanks[Number(v)].anchor,
                                          })
                                        }
                                        options={[
                                          {
                                            value: '-1',
                                            label: 'Không có trên file',
                                          },
                                          ...blanks.map((b, bi) => ({
                                            value: String(bi),
                                            // Two fields on one blank would overwrite each other
                                            label: `${b.group} · ${b.label}${
                                              input.fields.some(
                                                (x, j) =>
                                                  j !== i &&
                                                  x.anchor === b.anchor
                                              )
                                                ? ' (đã gán)'
                                                : ''
                                            }`,
                                          })),
                                        ]}
                                        className="flex-1"
                                      />
                                    </div>
                                  </>
                                )}
                                <button
                                  type="button"
                                  aria-expanded={open === f.key}
                                  aria-controls={
                                    open === f.key
                                      ? `field-${f.key}-more`
                                      : undefined
                                  }
                                  onClick={() =>
                                    setOpen(open === f.key ? null : f.key)
                                  }
                                  aria-label={`Chi tiết trường ${i + 1}`}
                                  className={cn(
                                    'btn btn-ghost px-2 text-sm',
                                    open === f.key && 'bg-sunken'
                                  )}
                                >
                                  <SlidersHorizontal
                                    size={16}
                                    aria-hidden="true"
                                  />
                                  Chi tiết
                                </button>
                                {/* Move and delete stay out of sight until the row is pointed at or focused */}
                                <div className="ml-auto flex transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within/row:opacity-100 [@media(hover:hover)]:group-hover/row:opacity-100">
                                  <button
                                    id={`field-${f.key}-up`}
                                    type="button"
                                    disabled={n === 0}
                                    onClick={() => moveField(f.key, -1)}
                                    aria-label={`Đưa trường ${i + 1} lên`}
                                    // Hidden rather than greyed out when it cannot act, keeping the row's buttons aligned
                                    className={cn(
                                      iconBtn,
                                      n === 0 && 'invisible'
                                    )}
                                  >
                                    <ChevronUp size={16} aria-hidden="true" />
                                  </button>
                                  <button
                                    id={`field-${f.key}-down`}
                                    type="button"
                                    disabled={n === s.items.length - 1}
                                    onClick={() => moveField(f.key, 1)}
                                    aria-label={`Đưa trường ${i + 1} xuống`}
                                    className={cn(
                                      iconBtn,
                                      n === s.items.length - 1 && 'invisible'
                                    )}
                                  >
                                    <ChevronDown size={16} aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={fields.length === 1}
                                    onClick={() => removeField(f.key)}
                                    aria-label={`Xóa trường ${i + 1}`}
                                    className={cn(
                                      iconBtn,
                                      'hover:text-danger',
                                      fields.length === 1 && 'invisible'
                                    )}
                                  >
                                    <Trash2 size={16} aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                              {open === f.key && (
                                <div
                                  id={`field-${f.key}-more`}
                                  className="mt-3 ml-8 grid gap-3 sm:grid-cols-2"
                                >
                                  <Field label="Nhóm">
                                    {/* Moved on leaving the box, like a group rename */}
                                    <input
                                      key={f.group}
                                      list="field-groups"
                                      defaultValue={f.group}
                                      onBlur={(e) => {
                                        if (e.target.value !== f.group)
                                          update(f.key, {
                                            group: e.target.value,
                                          })
                                      }}
                                      onKeyDown={(e) =>
                                        e.key === 'Enter' &&
                                        e.currentTarget.blur()
                                      }
                                      className={inputCls}
                                    />
                                  </Field>
                                  <Field label="Gợi ý cho người dùng">
                                    <input
                                      value={f.hint}
                                      onChange={(e) =>
                                        update(f.key, {
                                          hint: e.target.value,
                                        })
                                      }
                                      className={inputCls}
                                    />
                                  </Field>
                                  <Field
                                    label="Ai điền"
                                    as="div"
                                    hint="Chỉ trường “Người dùng nhập” hiện trên form. Số tính theo công thức do hệ thống tính; căn cứ pháp lý lấy từ điều khoản đã kiểm định; AI chỉ viết lời cho trường “AI viết lời”."
                                  >
                                    <PageSelect
                                      label="Ai điền"
                                      value={f.fillMode ?? 'user_input'}
                                      onChange={(v) =>
                                        update(f.key, {
                                          fillMode:
                                            v as SchemaField['fillMode'],
                                        })
                                      }
                                      options={toOptions(FILL_MODE)}
                                    />
                                  </Field>
                                  <Field
                                    label="Ý nghĩa số liệu"
                                    as="div"
                                    hint="Cho AI biết số này là gì, thay vì đoán theo tên trường. Mỗi ý nghĩa chỉ gán cho một trường (trừ số tiền từng khoản chi)."
                                  >
                                    <PageSelect
                                      label="Ý nghĩa số liệu"
                                      value={f.semanticRole ?? ''}
                                      onChange={(v) =>
                                        update(f.key, {
                                          semanticRole: v || undefined,
                                        })
                                      }
                                      options={[
                                        { value: '', label: 'Không gán' },
                                        ...toOptions(SEMANTIC_ROLE),
                                      ]}
                                    />
                                  </Field>
                                  {f.fillMode === 'ai_narrative' && (
                                    <fieldset className="space-y-2">
                                      <legend className="font-semibold">Số tiền được phép gửi cho AI</legend>
                                      {!narrativeSources.length && <p>Chưa có ô số tiền để chọn.</p>}
                                      {narrativeSources.map((source) => {
                                        const id = toFieldId(source.label)
                                        return (
                                          <label key={source.key} className="flex items-center gap-2 text-sm">
                                            <input
                                              type="checkbox"
                                              checked={f.sourceFields?.includes(id) ?? false}
                                              onChange={(e) => update(f.key, {
                                                sourceFields: e.target.checked
                                                  ? [...(f.sourceFields ?? []), id]
                                                  : f.sourceFields?.filter((sourceId) => sourceId !== id),
                                              })}
                                            />
                                            {source.label}
                                          </label>
                                        )
                                      })}
                                    </fieldset>
                                  )}
                                  {f.fillMode === 'computed' && (
                                    <Field
                                      label="Công thức"
                                      required
                                      hint="Dùng mã trường, số, + - * / và ngoặc, ví dụ: c1 - c2 - c3. Mã trường [A1] là a1."
                                    >
                                      <input
                                        id={`field-${f.key}-formula`}
                                        aria-invalid={bad(
                                          `field-${f.key}-formula`
                                        )}
                                        value={f.formula ?? ''}
                                        onChange={(e) =>
                                          update(f.key, {
                                            formula: e.target.value,
                                          })
                                        }
                                        className={cn(inputCls, 'font-mono')}
                                      />
                                    </Field>
                                  )}
                                  {f.type === 'select' && (
                                    <Field
                                      label="Các lựa chọn"
                                      required
                                      hint="Mỗi dòng một lựa chọn."
                                    >
                                      <textarea
                                        id={`field-${f.key}-options`}
                                        aria-invalid={bad(
                                          `field-${f.key}-options`
                                        )}
                                        rows={3}
                                        value={(f.options ?? []).join('\n')}
                                        onChange={(e) =>
                                          update(f.key, {
                                            options: e.target.value.split('\n'),
                                          })
                                        }
                                        className={areaCls}
                                      />
                                    </Field>
                                  )}
                                  {(f.type === 'money' ||
                                    f.type === 'year') && (
                                    <>
                                      <Field label="Nhỏ nhất">
                                        <input
                                          type="number"
                                          value={f.min ?? ''}
                                          onChange={(e) =>
                                            update(f.key, {
                                              min: numberOrUnset(
                                                e.target.value
                                              ),
                                            })
                                          }
                                          className={inputCls}
                                        />
                                      </Field>
                                      <Field label="Lớn nhất">
                                        <input
                                          type="number"
                                          value={f.max ?? ''}
                                          onChange={(e) =>
                                            update(f.key, {
                                              max: numberOrUnset(
                                                e.target.value
                                              ),
                                            })
                                          }
                                          className={inputCls}
                                        />
                                      </Field>
                                    </>
                                  )}
                                </div>
                              )}
                            </li>
                          ))}
                        </ol>
                        <button
                          type="button"
                          onClick={() => addField(head.group)}
                          className="btn btn-ghost text-fg-muted mb-2 ml-9 px-2 text-sm"
                        >
                          <Plus size={16} aria-hidden="true" />
                          Thêm trường
                        </button>
                      </div>
                    )
                  })}
                </div>
                <div className="border-border-subtle mt-4 flex flex-wrap gap-1 border-t pt-3">
                  <button
                    id="tpl-fields"
                    type="button"
                    onClick={() => addField('')}
                    className="btn btn-ghost px-2 text-sm"
                  >
                    <Plus size={16} aria-hidden="true" />
                    Thêm nhóm
                  </button>
                  <button
                    type="button"
                    aria-expanded={quick !== null}
                    onClick={() => setQuick((q) => (q === null ? '' : null))}
                    className="btn btn-ghost px-2 text-sm"
                  >
                    <ClipboardPaste size={16} aria-hidden="true" />
                    Nhập nhanh
                  </button>
                </div>
                {quick !== null && (
                  <div className="mt-4">
                    <label className="flex flex-col gap-1.5 text-sm font-semibold">
                      <span className="flex items-center gap-1.5">
                        Danh sách trường, mỗi dòng một trường
                        <HelpTip label="Cách nhập nhanh">
                          Mỗi dòng: Nhóm | Tên trường | Kiểu | *. Có thể dán
                          thẳng từ Excel (cột cách nhau bằng tab). Dòng chỉ có
                          tên trường dùng nhóm của dòng trước. Kiểu: chữ, đoạn
                          văn, số tiền, ngày, năm (bỏ trống là chữ). Dấu * là
                          bắt buộc nhập.
                        </HelpTip>
                      </span>
                      <textarea
                        rows={8}
                        autoFocus
                        value={quick}
                        onChange={(e) => setQuick(e.target.value)}
                        placeholder={
                          'Thông tin chung | Tên doanh nghiệp | chữ | *\nThông tin chung | Mã số thuế | chữ | *\nKỳ tính thuế | Doanh thu | số tiền'
                        }
                        className={`${areaCls} num`}
                      />
                    </label>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={!quickFields.length}
                        onClick={addQuick}
                        className="btn btn-press btn-primary"
                      >
                        {quickFields.length
                          ? `Thêm ${quickFields.length} trường`
                          : 'Thêm trường'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuick(null)}
                        className="btn btn-ghost"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <section
                className="paper scroll-mt-6 p-5 md:p-6"
                aria-labelledby="new-legal"
              >
                <h2
                  id="new-legal"
                  tabIndex={-1}
                  className="text-h2 border-border-subtle flex items-center gap-2 border-b pb-4"
                >
                  Ngữ cảnh pháp lý cho AI
                  <HelpTip label="Ngữ cảnh pháp lý cho AI">
                    AI đọc phần này để hiểu mẫu dùng làm gì và tìm đúng điều
                    khoản, kể cả khi người dùng chỉ nhập số. Không điền số liệu
                    của doanh nghiệp ở đây.
                  </HelpTip>
                </h2>
                <div className="mt-5 grid items-start gap-5 xl:grid-cols-2">
                  <div className="xl:col-span-2">
                    <Field
                      as="div"
                      label="Mục đích, phạm vi áp dụng"
                      hint="Ví dụ: tờ khai quyết toán thuế TNDN năm cho doanh nghiệp kê khai theo phương pháp khấu trừ."
                    >
                      <textarea
                        rows={3}
                        aria-label="Mục đích, phạm vi áp dụng"
                        placeholder="Mẫu này dùng trong trường hợp nào?"
                        maxLength={4000}
                        value={purpose}
                        onChange={(e) => setPurpose(e.target.value)}
                        className={areaCls}
                      />
                      {/* Offered only into an empty box, so it never overwrites what was typed */}
                      {!purpose.trim() && purposeHint && (
                        <button
                          type="button"
                          onClick={() => setPurpose(purposeHint)}
                          className="text-accent-text rounded-control min-h-8 self-start px-1 text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                        >
                          Dùng gợi ý phạm vi
                        </button>
                      )}
                    </Field>
                  </div>
                  <Field
                    as="div"
                    label="Chủ đề pháp lý"
                    hint="Mỗi dòng một chủ đề, ví dụ: quyết toán thuế TNDN, chi phí được trừ."
                  >
                    <textarea
                      rows={3}
                      aria-label="Chủ đề pháp lý"
                      placeholder="Ví dụ: chi phí được trừ"
                      value={topics}
                      onChange={(e) => setTopics(e.target.value)}
                      className={areaCls}
                    />
                    {topicHints.length > 0 && (
                      <details className="group">
                        <summary className="text-accent-text rounded-control flex min-h-8 w-fit cursor-pointer list-none items-center gap-1.5 px-1 text-sm font-medium hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
                          Gợi ý chủ đề
                          <ChevronDown size={14} aria-hidden="true" className="group-open:rotate-180" />
                        </summary>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {topicHints.map((topic) => (
                            <button
                              key={topic}
                              type="button"
                              onClick={() =>
                                setTopics((value) =>
                                  value.trim() ? `${value.trimEnd()}\n${topic}` : topic
                                )
                              }
                              aria-label={`Thêm chủ đề ${topic}`}
                              className="btn btn-secondary h-auto min-h-8 max-w-full rounded-full px-2.5 py-1 text-left text-xs font-medium whitespace-normal"
                            >
                              {topic}
                            </button>
                          ))}
                        </div>
                      </details>
                    )}
                  </Field>
                  <div className="min-w-0 space-y-4">
                    <Field
                      label="Văn bản ban hành mẫu"
                      hint="Mỗi dòng một số hiệu, ví dụ: 80/2021/TT-BTC. Điều khoản của văn bản này được ưu tiên nếu đã duyệt và còn hiệu lực."
                    >
                      <textarea
                        rows={3}
                        placeholder="Ví dụ: 80/2021/TT-BTC"
                        value={anchorDocs}
                        onChange={(e) => setAnchorDocs(e.target.value)}
                        className={areaCls}
                      />
                    </Field>
                    <Field label="Tài liệu hướng dẫn đã duyệt">
                      <input
                        type="url"
                        placeholder="https://"
                        maxLength={2048}
                        value={guidanceUrl}
                        onChange={(e) => setGuidanceUrl(e.target.value)}
                        className={inputCls}
                      />
                    </Field>
                  </div>
                  <div className="border-border-subtle min-w-0 border-t pt-4 xl:col-span-2">
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      Điều kiện cần chuyên gia
                      <HelpTip label="Điều kiện cần chuyên gia">
                        Khi số liệu người dùng nhập khớp một điều kiện, hồ sơ
                        hiện thông báo của điều kiện đó và gợi ý để chuyên gia
                        rà soát. Giá trị không phải số được so sánh như chữ, chỉ
                        dùng với “bằng” hoặc “khác”. Khi mẫu chưa có trường,
                        hãy thêm trường trước khi tạo điều kiện.
                      </HelpTip>
                    </div>
                    <div id="tpl-triggers" className="mt-3 space-y-3">
                      {triggers.map((t, i) => {
                        const set = (patch: Partial<Trigger>) =>
                          setTriggers((all) =>
                            all.map((x) =>
                              x.key === t.key ? { ...x, ...patch } : x
                            )
                          )
                        const invalid = tried && !toCondition(t, fieldIds)
                        return (
                          <div
                            id={"tpl-trigger-" + t.key}
                            key={t.key}
                            className="border-border-subtle bg-paper flex min-w-0 flex-wrap items-center gap-2 rounded-lg border p-3"
                          >
                            <PageSelect
                              label={`Trường của điều kiện ${i + 1}`}
                              value={fieldIds.has(t.field) ? t.field : ''}
                              onChange={(v) => set({ field: v })}
                              options={fieldOptions}
                              placeholder="Chọn trường"
                              invalid={invalid && !fieldIds.has(t.field)}
                              className="min-w-0 flex-[1_1_12rem]"
                            />
                            <PageSelect
                              label={`Phép so sánh của điều kiện ${i + 1}`}
                              value={t.op}
                              onChange={(v) => set({ op: v })}
                              options={OPERATORS}
                              className="min-w-0 flex-[1_1_9rem]"
                            />
                            <input
                              aria-label={`Giá trị của điều kiện ${i + 1}`}
                              aria-invalid={invalid}
                              value={t.value}
                              onChange={(e) => set({ value: e.target.value })}
                              placeholder="vd. 0 hoặc Có"
                              className={cn(inputCls, 'min-w-0 flex-[1_1_8rem]')}
                            />
                            <input
                              aria-label={`Thông báo của điều kiện ${i + 1}`}
                              aria-invalid={tried && !t.message.trim()}
                              value={t.message}
                              onChange={(e) => set({ message: e.target.value })}
                              placeholder="Thông báo cho người dùng"
                              maxLength={500}
                              className={cn(inputCls, 'min-w-0 flex-[2_1_14rem]')}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setTriggers((all) =>
                                  all.filter((x) => x.key !== t.key)
                                )
                              }
                              aria-label={`Xóa điều kiện ${i + 1}`}
                              className={cn(iconBtn, 'hover:text-danger')}
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                          </div>
                        )
                      })}
                      <button
                        type="button"
                        disabled={!fieldOptions.length}
                        onClick={() =>
                          setTriggers((all) => [
                            ...all,
                            {
                              key: Math.max(0, ...all.map((x) => x.key)) + 1,
                              field: '',
                              op: '>',
                              value: '',
                              message: '',
                            },
                          ])
                        }
                        className="btn btn-secondary h-9 px-3 text-sm"
                      >
                        Thêm điều kiện
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* The server keeps no release notes yet, so only demo data asks for them */}
              {isKnowledgeDemo && (
                <section
                  className="paper scroll-mt-6 p-5 md:p-6"
                  aria-labelledby="new-changelog"
                >
                  <h2 id="new-changelog" tabIndex={-1} className="text-h2">
                    Ghi chú phát hành
                  </h2>
                  <div className="mt-3">
                    <Field
                      label="Ghi chú cho phiên bản 1"
                      hint="Bỏ trống thì ghi là “Phiên bản đầu tiên.”"
                    >
                      <textarea
                        rows={2}
                        value={changelog}
                        onChange={(e) => setChangelog(e.target.value)}
                        className={areaCls}
                      />
                    </Field>
                  </div>
                </section>
              )}
            </>
          )}
        </form>
        {showEditor && !existing && !isKnowledgeDemo && (
          <section className="paper space-y-5 p-5 md:p-6">
            <ReviewRequirements editing value={requirements} />
          </section>
        )}
        </div>
        {showEditor && (
          // Pins below the sticky app header (96px, as on the template page) so saving is always in reach
          <aside className="lg:sticky lg:top-24 lg:max-h-[calc(100svh-7rem)] lg:overflow-y-auto">
            <section className="paper space-y-3 p-4">
              <button
                type="button"
                onClick={() => setZoomed(true)}
                className="btn btn-press btn-ghost h-9 w-full px-3 text-sm"
              >
                <Eye size={16} aria-hidden="true" />
                Xem trước
              </button>
              <button
                type="submit"
                form="tpl-new"
                disabled={busy || latest?.status === 'PENDING_APPROVAL'}
                className="btn btn-press btn-primary h-9 w-full px-4 text-sm focus:!outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper"
              >
                {busy
                  ? existing
                    ? 'Đang lưu…'
                    : 'Đang tạo…'
                  : existing
                    ? `Lưu bản nháp phiên bản ${nextVersion}`
                    : 'Tạo mẫu'}
              </button>
              <Link
                to="/knowledge/templates"
                className="btn btn-press btn-secondary h-9 w-full px-3 text-sm no-underline"
              >
                Hủy
              </Link>
              {error instanceof TemplateDraftUploadError ? (
                <div role="alert" className="space-y-3 rounded-xl border border-accent/25 bg-accent-soft/40 p-3.5 text-sm leading-relaxed">
                  <div className="flex items-start gap-2.5">
                    <CircleAlert size={18} className="mt-0.5 shrink-0 text-accent-text" aria-hidden="true" />
                    <div>
                      <p className="font-semibold leading-snug text-fg-strong">Tệp Word chưa được đính kèm</p>
                      <p className="mt-1 text-xs text-fg-muted">Thông tin bản nháp đã lưu.</p>
                    </div>
                  </div>
                  <div className="space-y-1.5 border-t border-accent/20 pt-2.5 text-fg-strong">
                    {uploadGuidance ? (
                      <>
                        <p className="font-semibold text-accent-text">{uploadGuidance.reason}</p>
                        <p><strong className="font-semibold text-accent-text">{uploadGuidance.action}</strong>{' '}{uploadGuidance.detail}</p>
                      </>
                    ) : (
                      <p>{error.cause instanceof Error ? error.cause.message : 'Vui lòng thử tải tệp lại.'}</p>
                    )}
                  </div>
                </div>
              ) : error && (
                <div role="alert" className="space-y-1 rounded-lg border border-danger/20 bg-danger-soft p-3 text-sm">
                  <p className="font-semibold text-danger">Chưa lưu được bản nháp</p>
                  <p className="text-fg-strong">{error.message}</p>
                </div>
              )}
            </section>
          </aside>
        )}
      </div>
      {zoomed && (
        <PreviewDialog
          title="Xem trước"
          views={[
            ['form', 'Biểu mẫu'],
            file ? ['file', 'File mẫu'] : ['paper', 'Trang giấy'],
          ]}
          view={shown}
          onView={setView}
          sheet={shown !== 'form'}
          onClose={() => setZoomed(false)}
        >
          {previewBody}
        </PreviewDialog>
      )}
      {clearing && (
        <Modal
          title={`Xóa tất cả ${fields.length} trường?`}
          description="Mọi trường và nhóm đã khai báo sẽ bị xóa, chỉ còn một dòng trống. File mẫu vẫn giữ nguyên."
          closeLabel="Không xóa"
          onClose={() => setClearing(false)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setClearing(false)}
                className="btn btn-press btn-secondary"
              >
                Không xóa
              </button>
              <button
                type="button"
                onClick={() => {
                  const key = Math.max(0, ...fields.map((f) => f.key)) + 1
                  setFields([emptyField(key)])
                  setOpen(null)
                  setClearing(false)
                  focusSoon(`field-${key}-label`)
                }}
                className="btn btn-press btn-danger"
              >
                Xóa tất cả
              </button>
            </>
          }
        />
      )}
      {guard.blocker.state === 'blocked' && (
        <Modal
          title="Rời trang khi chưa lưu?"
          description="Mẫu chưa được lưu. Rời trang sẽ mất file mẫu và các trường đã khai báo."
          closeLabel="Ở lại"
          onClose={() => guard.blocker.reset?.()}
          footer={
            <>
              <button
                type="button"
                onClick={() => guard.blocker.reset?.()}
                className="btn btn-press btn-secondary"
              >
                Ở lại
              </button>
              <button
                type="button"
                onClick={() => guard.blocker.proceed?.()}
                className="btn btn-press btn-primary"
              >
                Rời trang
              </button>
            </>
          }
        />
      )}
    </KnowledgeLayout>
  )
}
