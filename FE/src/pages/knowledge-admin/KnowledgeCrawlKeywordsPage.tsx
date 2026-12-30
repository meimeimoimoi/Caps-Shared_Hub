import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useCallback, useState, useId, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Plus,
  RotateCcw,
  Trash2,
  ArrowLeft,
  Save,
  ChevronDown,
  SlidersHorizontal,
  Search,
  FileText,
  Files,
  Text,
  ListChecks,
  ListFilter as FilterIcon,
} from 'lucide-react'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Toast } from '@/components/ui/feedback/toast'
import { useKeywordSet } from '../../features/knowledgeAdmin-sources/hooks/useKeywordSet'
import { ResetKeywordSetDialog } from '../../features/knowledgeAdmin-sources/components/ResetKeywordSetDialog'
import type {
  KeywordSet,
  KeywordSetInfo,
} from '../../features/knowledgeAdmin-sources/types'

// Document types the crawler can filter by (crawler/config.py DOC_TYPE_CODE_MAP, the ones used for tax law)
const DOC_TYPES = [
  'Luật',
  'Bộ luật',
  'Nghị quyết',
  'Nghị định',
  'Thông tư',
  'Thông tư liên tịch',
  'Quyết định',
  'Văn bản hợp nhất',
  'Chỉ thị',
  'Pháp lệnh',
]

const groupTitles = new Map([
  ['core', 'Thuế thu nhập doanh nghiệp'],
  ['topic', 'Chủ đề thuế chuyên sâu'],
  ['contractor', 'Nhà thầu nước ngoài'],
])

const disclosureCls =
  'flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left hover:bg-sunken/60 focus-visible:outline-none! focus-visible:shadow-none! focus-visible:bg-sunken focus-visible:underline motion-safe:transition-colors'

const inputCls =
  'bg-paper text-fg-strong focus:border-fg-muted h-11 w-full min-w-0 rounded-lg border border-border-control px-3 text-sm font-normal shadow-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg-muted/20'

/** Keep pending list input while switching between groups. */
interface GroupDraft {
  key: number
  name: string
  enabled: boolean
  terms: string[]
  termInput: string
  aliases: ListDraft
  requireAny: ListDraft
  docTypes: string[]
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

type ListDraft = Pick<GroupDraft, 'terms' | 'termInput'>

const groupTerms = (group: ListDraft) => [
  ...new Set([...group.terms, ...lines(group.termInput)]),
]

/* Keyword set of a full crawl: default document types, keyword groups and seed numbers */
export default function KnowledgeCrawlKeywordsPage() {
  const nav = useKnowledgeNav()
  const keywords = useKeywordSet()
  const [resets, setResets] = useState(0)
  // Kept here: saving remounts the editor, which would drop its own toast before it shows
  const [toast, setToast] = useState<string | null>(null)
  const clearToast = useCallback(() => setToast(null), [])

  return (
    <KnowledgeLayout
      {...nav}
      className={`${KNOWLEDGE_WORKSPACE_CLASS} [html:has(&)]:bg-desk-2 [body:has(&)]:bg-desk-2 min-h-dvh [html:has(&)]:overscroll-y-none`}
      section="sources"
      title="Bộ từ khóa"
      breadcrumb={
        <>
          <Link
            to="/knowledge/sources"
            className="text-fg-muted hover:text-fg-strong"
          >
            Nguồn thu thập
          </Link>{' '}
          <span aria-hidden="true">/</span>{' '}
          <span className="text-fg-strong" aria-current="page">
            Bộ từ khóa
          </span>
        </>
      }
    >
      {keywords.data ? (
        <Editor
          // Saving or resetting returns the stored set: start again from it
          key={`${keywords.data.updatedAt ?? 'default'}-${resets}`}
          info={keywords.data}
          onSave={(set) =>
            keywords.save(set).then(() => setToast('Đã lưu bộ từ khóa'))
          }
          onReset={() =>
            keywords.reset().then(() => {
              setResets((n) => n + 1)
              setToast('Đã khôi phục bộ từ khóa mặc định')
            })
          }
        />
      ) : keywords.isLoading ? (
        <p role="status" className="paper p-6 text-sm">
          Đang tải bộ từ khóa…
        </p>
      ) : (
        <EmptyState
          title="Không tải được bộ từ khóa"
          actions={
            <button
              type="button"
              onClick={() => keywords.refetch()}
              className="btn btn-secondary"
            >
              Thử lại
            </button>
          }
        >
          <p role="alert">
            {keywords.error?.message ?? 'Bộ từ khóa hiện chưa khả dụng.'}
          </p>
        </EmptyState>
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </KnowledgeLayout>
  )
}

function Editor({
  info,
  onSave,
  onReset,
}: {
  info: KeywordSetInfo
  onSave: (set: KeywordSet) => Promise<unknown>
  onReset: () => Promise<unknown>
}) {
  const [confirmReset, setConfirmReset] = useState(false)
  const [docTypes, setDocTypes] = useState(info.set.docTypes)
  const [groups, setGroups] = useState<GroupDraft[]>(() =>
    info.set.groups.map((g, i) => ({
      key: i,
      name: g.name,
      enabled: g.enabled,
      terms: g.terms,
      termInput: '',
      aliases: { terms: g.aliases, termInput: '' },
      requireAny: { terms: g.requireAny, termInput: '' },
      docTypes: g.docTypes,
    }))
  )
  const [openGroup, setOpenGroup] = useState<number | null>(
    groups[0]?.key ?? null
  )
  const [seeds, setSeeds] = useState({ terms: info.set.seeds, termInput: '' })
  const seedNumbers = groupTerms(seeds)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const update = (key: number, patch: Partial<GroupDraft>) =>
    setGroups((gs) => gs.map((g) => (g.key === key ? { ...g, ...patch } : g)))
  const searchCount =
    new Set(groups.filter((g) => g.enabled).flatMap(groupTerms)).size +
    seedNumbers.length
  // Types saved earlier but missing from the list stay selectable
  const typeOptions = [
    ...new Set([
      ...DOC_TYPES,
      ...info.set.docTypes,
      ...info.set.groups.flatMap((g) => g.docTypes),
    ]),
  ]

  const save = () => {
    setBusy(true)
    setError(null)
    onSave({
      docTypes,
      groups: groups.map((g) => ({
        name: g.name,
        enabled: g.enabled,
        terms: groupTerms(g),
        aliases: groupTerms(g.aliases),
        requireAny: groupTerms(g.requireAny),
        docTypes: g.docTypes,
      })),
      seeds: seedNumbers,
    })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }

  return (
    <>
      <Link
        to="/knowledge/sources"
        className="text-fg-muted hover:text-fg-strong mb-3 inline-flex min-h-11 items-center gap-2 text-sm no-underline"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Về nguồn thu thập
      </Link>
      <header className="border-border-subtle flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div className="flex items-center gap-2">
          <h1 className="text-fg-strong font-sans text-2xl leading-tight font-semibold sm:text-[28px]">
            Bộ từ khóa
          </h1>
          <HelpTip label="Về Bộ từ khóa">
            Mỗi từ khóa tạo một lượt tìm trên nguồn thu thập. Cụm từ tương đương
            và điều kiện nội dung giúp lọc các văn bản tìm được. Thay đổi áp
            dụng từ lượt thu thập tiếp theo sau khi lưu.
          </HelpTip>
        </div>
        <span
          className="bg-sunken text-fg-muted num rounded-lg px-3 py-1.5 text-xs font-medium"
          aria-live="polite"
        >
          {searchCount} lượt tìm
        </span>
      </header>

      <section className="mt-5" aria-labelledby="kw-types">
        <TypePicker
          id="kw-types"
          legend="Loại văn bản mặc định"
          help="Áp dụng cho nhóm không chọn loại riêng."
          options={typeOptions}
          value={docTypes}
          onChange={setDocTypes}
        />
      </section>

      <div className="mt-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-fg-strong text-lg font-semibold">Nhóm từ khóa</h2>
          <span className="bg-sunken text-fg-muted num rounded px-2 py-1 text-xs">
            {groups.filter((group) => group.enabled).length}/{groups.length}{' '}
            nhóm đang bật
          </span>
          <button
            type="button"
            className="btn btn-secondary ml-auto"
            onClick={() => {
              const key = Math.max(-1, ...groups.map((group) => group.key)) + 1
              setGroups([
                ...groups,
                {
                  key,
                  name: '',
                  enabled: true,
                  terms: [],
                  termInput: '',
                  aliases: { terms: [], termInput: '' },
                  requireAny: { terms: [], termInput: '' },
                  docTypes: [],
                },
              ])
              setOpenGroup(key)
            }}
          >
            <Plus size={16} aria-hidden="true" /> Thêm nhóm
          </button>
        </div>
        {groups.length === 0 && (
          <div className="paper text-fg-muted p-5 text-sm">
            Chưa có nhóm từ khóa. Chọn “Thêm nhóm” để cấu hình.
          </div>
        )}
        {groups.map((g) => {
          const title = groupTitles.get(g.name) ?? (g.name || 'Nhóm mới')
          const open = openGroup === g.key
          return (
            <section
              key={g.key}
              className="paper overflow-hidden shadow-none"
              aria-label={title}
            >
              <h3>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`kw-group-${g.key}`}
                  onClick={() => setOpenGroup(open ? null : g.key)}
                  className={disclosureCls}
                >
                  <span className="min-w-0 flex-1">
                    <span className="text-fg-strong block truncate font-semibold">
                      {title}
                    </span>
                    <span className="text-fg-muted text-xs font-normal">
                      {groupTerms(g).length} từ khóa
                    </span>
                  </span>
                  <StatusBadge
                    status={
                      g.enabled
                        ? { label: 'Đang bật', tone: 'success' }
                        : { label: 'Đang tắt', tone: 'neutral' }
                    }
                    className="text-xs"
                  />
                  <DisclosureArrow open={open} />
                </button>
              </h3>
              <DisclosurePanel id={`kw-group-${g.key}`} open={open}>
                <div className="border-border-subtle border-t p-4 sm:p-5">
                  <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                    <EntryList
                      id={`kw-terms-${g.key}`}
                      draft={g}
                      label="Từ khóa tìm văn bản"
                      itemLabel="từ khóa"
                      icon={Search}
                      placeholder="Nhập hoặc dán nhiều dòng"
                      help="Mỗi từ khóa được gửi đến nguồn thu thập để tìm văn bản. Nhấn Enter để thêm một từ khóa, hoặc dán danh sách với mỗi từ khóa trên một dòng."
                      onChange={(patch) => update(g.key, patch)}
                    />
                    <div className="bg-sunken/50 border-border-subtle min-w-0 space-y-4 rounded-xl border p-4">
                      <h4 className="text-fg-strong flex items-center gap-2 text-sm font-semibold">
                        <FilterIcon size={17} aria-hidden="true" />
                        Lọc kết quả
                      </h4>
                      <EntryList
                        id={`kw-aliases-${g.key}`}
                        draft={g.aliases}
                        label="Cách gọi khác trong tiêu đề"
                        itemLabel="cách gọi"
                        icon={Text}
                        placeholder="Ví dụ: thuế TNDN"
                        help="Chấp nhận thêm tiêu đề có chứa một trong các cách gọi này. Có thể dán danh sách, mỗi cách gọi trên một dòng."
                        onChange={(aliases) => update(g.key, { aliases })}
                      />
                      <EntryList
                        id={`kw-require-${g.key}`}
                        draft={g.requireAny}
                        label="Cụm từ văn bản phải nhắc đến"
                        itemLabel="cụm từ"
                        icon={ListChecks}
                        placeholder="Nhập hoặc dán nhiều dòng"
                        help="Tiêu đề hoặc nội dung phải có ít nhất một cụm trong danh sách. Để trống nếu không cần điều kiện này."
                        onChange={(requireAny) => update(g.key, { requireAny })}
                      />
                    </div>
                  </div>
                  <GroupSettings initiallyOpen={!g.name} types={g.docTypes}>
                    <div className="border-border-subtle flex flex-wrap items-end gap-3 border-b pb-4">
                      <Field
                        id={`kw-name-${g.key}`}
                        label="Mã nhóm"
                        help="Mã dùng để lưu cấu hình. Dùng chữ thường không dấu, chữ số, dấu gạch dưới hoặc gạch nối."
                      >
                        <input
                          id={`kw-name-${g.key}`}
                          value={g.name}
                          onChange={(e) =>
                            update(g.key, { name: e.target.value })
                          }
                          className={`${inputCls} sm:w-60`}
                        />
                      </Field>
                      <label className="bg-sunken flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-medium">
                        <input
                          type="checkbox"
                          checked={g.enabled}
                          onChange={(e) =>
                            update(g.key, { enabled: e.target.checked })
                          }
                          className="app-custom-checkbox shrink-0"
                        />
                        Bật nhóm
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setGroups((gs) => gs.filter((x) => x.key !== g.key))
                        }
                        aria-label={`Xóa nhóm ${title}`}
                        className="btn btn-press btn-ghost text-fg-muted hover:text-danger hover:bg-danger-soft ml-auto h-10! rounded-lg text-sm"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                        Xóa nhóm
                      </button>
                    </div>

                    <TypePicker
                      id={`kw-group-types-${g.key}`}
                      legend="Loại văn bản riêng"
                      help="Không chọn loại nào thì dùng loại văn bản mặc định."
                      inheritsDefault
                      options={typeOptions}
                      value={g.docTypes}
                      onChange={(docTypes) => update(g.key, { docTypes })}
                    />
                  </GroupSettings>
                </div>
              </DisclosurePanel>
            </section>
          )
        })}
      </div>

      <section className="mt-5" aria-label="Số hiệu văn bản cần thu thập">
        <EntryList
          id="kw-seeds"
          draft={seeds}
          label="Số hiệu văn bản cần thu thập"
          itemLabel="số hiệu"
          icon={FileText}
          placeholder="Ví dụ: 80/2021/TT-BTC"
          help="Hệ thống tìm trực tiếp các văn bản theo số hiệu, kể cả khi tiêu đề không chứa từ khóa. Có thể dán danh sách với mỗi số hiệu trên một dòng."
          columns
          onChange={setSeeds}
        />
      </section>

      <div className="paper mt-5 flex flex-wrap items-center justify-end gap-2 p-3 sm:gap-3 sm:p-4 [&_.btn]:h-10! [&_.btn]:rounded-lg [&_.btn]:text-sm [&_.btn]:shadow-none!">
        {error && (
          <p
            role="alert"
            className="text-danger max-h-16 w-full overflow-auto text-sm"
          >
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirmReset(true)}
          className="btn btn-press btn-ghost text-fg-muted mr-auto"
        >
          <RotateCcw size={16} aria-hidden="true" />
          Khôi phục mặc định
        </button>
        <Link
          to="/knowledge/sources"
          className="btn btn-press btn-secondary no-underline"
        >
          Quay lại
        </Link>
        <button
          type="button"
          disabled={busy}
          onClick={save}
          className="btn btn-press btn-primary"
        >
          <Save size={16} aria-hidden="true" />
          {busy ? 'Đang lưu…' : 'Lưu bộ từ khóa'}
        </button>
      </div>
      {confirmReset && (
        <ResetKeywordSetDialog
          onConfirm={onReset}
          onClose={() => setConfirmReset(false)}
        />
      )}
    </>
  )
}

function EntryList({
  id,
  draft,
  label,
  itemLabel,
  icon: Icon,
  placeholder,
  help,
  columns = false,
  onChange,
}: {
  id: string
  draft: ListDraft
  label: string
  itemLabel: string
  icon: typeof Search
  placeholder: string
  help: string
  columns?: boolean
  onChange: (draft: ListDraft) => void
}) {
  const addTerms = (text: string) =>
    onChange({
      terms: [...new Set([...draft.terms, ...lines(text)])],
      termInput: '',
    })

  return (
    <div className="bg-paper border-border-subtle min-w-0 overflow-hidden rounded-xl border">
      <div className="border-border-subtle bg-sunken/50 border-b px-4 py-3 sm:px-5">
        <div className="mb-3 flex items-center gap-2">
          <span className="bg-accent-soft text-accent-text grid size-8 shrink-0 place-items-center rounded-lg">
            <Icon size={16} aria-hidden="true" />
          </span>
          <h4 className="text-fg-strong text-sm font-semibold">
            <label htmlFor={id}>{label}</label>
          </h4>
          <HelpTip label={`Về ${itemLabel}`}>{help}</HelpTip>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <input
            id={id}
            className={inputCls}
            value={draft.termInput}
            placeholder={placeholder}
            onChange={(event) =>
              onChange({ terms: draft.terms, termInput: event.target.value })
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                addTerms(draft.termInput)
              }
            }}
            onPaste={(event) => {
              const text = event.clipboardData.getData('text/plain')
              if (/[\r\n]/.test(text)) {
                event.preventDefault()
                addTerms(`${draft.termInput}\n${text}`)
              }
            }}
          />
          <button
            type="button"
            className="btn btn-primary h-11 shrink-0"
            disabled={!draft.termInput.trim()}
            onClick={() => addTerms(draft.termInput)}
          >
            <Plus size={16} aria-hidden="true" /> Thêm
          </button>
        </div>
      </div>
      {draft.terms.length > 0 && (
        <ul
          aria-label={`Danh sách ${itemLabel} đã thêm`}
          className={`grid gap-2 p-3 sm:p-4 ${columns ? 'sm:grid-cols-2 lg:grid-cols-3' : ''}`}
        >
          {draft.terms.map((term, index) => (
            <li
              key={`${term}-${index}`}
              className="border-border-subtle text-fg flex min-w-0 items-center gap-2 rounded-lg border py-1 pr-1.5 pl-3"
            >
              <span className="min-w-0 flex-1 py-1 text-sm leading-snug wrap-anywhere">
                {term}
              </span>
              <button
                type="button"
                aria-label={`Xóa ${itemLabel} ${term}`}
                className="text-fg-muted hover:text-danger hover:bg-danger-soft focus-visible:outline-fg-muted grid size-8 shrink-0 place-items-center rounded-md"
                onClick={() =>
                  onChange({
                    terms: draft.terms.filter((_, i) => i !== index),
                    termInput: draft.termInput,
                  })
                }
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {draft.terms.length === 0 && (
        <p className="text-fg-muted px-4 py-5 text-center text-sm">
          Chưa có {itemLabel}
        </p>
      )}
    </div>
  )
}

function DisclosureArrow({ open }: { open: boolean }) {
  return (
    <ChevronDown
      size={16}
      aria-hidden="true"
      className={`shrink-0 motion-safe:transition-transform motion-safe:duration-300 ${open ? 'rotate-180' : ''}`}
    />
  )
}

function DisclosurePanel({
  id,
  open,
  children,
}: {
  id: string
  open: boolean
  children: ReactNode
}) {
  return (
    <div
      id={id}
      inert={!open}
      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

function GroupSettings({
  initiallyOpen,
  types,
  children,
}: {
  initiallyOpen: boolean
  types: string[]
  children: ReactNode
}) {
  const id = useId()
  const [open, setOpen] = useState(initiallyOpen)
  return (
    <div className="border-border-subtle mt-5 border-t pt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className={disclosureCls}
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        <span className="flex-1 text-sm font-medium">Thiết lập nhóm</span>
        <span className="text-fg-muted text-xs">
          {types.length ? `${types.length} loại riêng` : 'Loại mặc định'}
        </span>
        <DisclosureArrow open={open} />
      </button>
      <DisclosurePanel id={id} open={open}>
        <div className="space-y-4 px-1 pt-3">{children}</div>
      </DisclosurePanel>
    </div>
  )
}

function Field({
  id,
  label,
  help,
  children,
}: {
  id: string
  label: string
  help?: string
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      <div className="flex items-center gap-1.5">
        <label htmlFor={id}>{label}</label>
        {help && <HelpTip label={`Giải thích: ${label}`}>{help}</HelpTip>}
      </div>
      {children}
    </div>
  )
}

function TypePicker({
  id,
  legend,
  help,
  inheritsDefault = false,
  options,
  value,
  onChange,
}: {
  id: string
  legend: string
  help: string
  inheritsDefault?: boolean
  options: string[]
  value: string[]
  onChange: (value: string[]) => void
}) {
  return (
    <fieldset
      aria-labelledby={id}
      className="bg-paper border-border-subtle min-w-0 overflow-hidden rounded-xl border text-sm"
    >
      <div className="bg-sunken/50 border-border-subtle flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className="bg-accent-soft text-accent-text grid size-8 shrink-0 place-items-center rounded-lg">
            <Files size={16} aria-hidden="true" />
          </span>
          <span id={id} className="text-fg-strong font-semibold">
            {legend}
          </span>
          <HelpTip label={`Giải thích: ${legend}`}>{help}</HelpTip>
        </div>
        <span className="bg-sunken text-fg-muted num rounded-md px-2 py-1 text-xs">
          {inheritsDefault && value.length === 0
            ? 'Dùng loại mặc định'
            : `${value.length} loại đã chọn`}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-1.5 p-3 min-[360px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        {options.map((t) => (
          <label
            key={t}
            className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm leading-snug transition-colors ${value.includes(t) ? 'border-border-subtle bg-accent-soft text-accent-text' : 'border-border-subtle bg-paper text-fg hover:bg-sunken/80'}`}
          >
            <input
              type="checkbox"
              checked={value.includes(t)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, t]
                    : value.filter((x) => x !== t)
                )
              }
              className="app-custom-checkbox shrink-0"
            />
            <span className="min-w-0 wrap-anywhere">{t}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
