import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useCallback, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Plus, RotateCcw, Trash2, ArrowLeft, Save } from 'lucide-react'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { HelpTip } from '@/components/ui/feedback/help-tip'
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

const areaCls =
  'bg-sunken text-fg-strong focus:bg-paper focus:border-border w-full min-w-0 resize-y rounded-lg border border-transparent px-3 py-3 text-sm leading-relaxed font-normal shadow-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg-muted/20'
const inputCls =
  'bg-sunken text-fg-strong focus:bg-paper focus:border-border h-11 w-full min-w-0 rounded-lg border border-transparent px-3 text-sm font-normal shadow-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fg-muted/20'

/** Textareas keep what the admin typed; lists are rebuilt only on save */
interface GroupDraft {
  key: number
  name: string
  enabled: boolean
  terms: string
  aliases: string
  requireAny: string
  docTypes: string[]
}

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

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
      className={KNOWLEDGE_WORKSPACE_CLASS}
      section="sources"
      title="Bộ từ khoá"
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
            Bộ từ khoá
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
            keywords.save(set).then(() => setToast('Đã lưu bộ từ khoá'))
          }
          onReset={() =>
            keywords.reset().then(() => {
              setResets((n) => n + 1)
              setToast('Đã khôi phục bộ từ khoá mặc định')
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
      terms: g.terms.join('\n'),
      aliases: g.aliases.join('\n'),
      requireAny: g.requireAny.join('\n'),
      docTypes: g.docTypes,
    }))
  )
  const [seeds, setSeeds] = useState(info.set.seeds.join('\n'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const update = (key: number, patch: Partial<GroupDraft>) =>
    setGroups((gs) => gs.map((g) => (g.key === key ? { ...g, ...patch } : g)))
  const searchCount =
    new Set(groups.filter((g) => g.enabled).flatMap((g) => lines(g.terms)))
      .size + lines(seeds).length
  // Types saved earlier but missing from the list stay selectable
  const typeOptions = [...new Set([...DOC_TYPES, ...docTypes])]

  const save = () => {
    setBusy(true)
    setError(null)
    onSave({
      docTypes,
      groups: groups.map((g) => ({
        name: g.name,
        enabled: g.enabled,
        terms: lines(g.terms),
        aliases: lines(g.aliases),
        requireAny: lines(g.requireAny),
        docTypes: g.docTypes,
      })),
      seeds: lines(seeds),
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
          <HelpTip label="Về Bộ từ khoá">
            Mỗi từ khoá được gửi lên ô tìm kiếm của từng nguồn; chỉ giữ văn bản
            có tên chứa nguyên cụm từ khoá hoặc alias của nhóm. Lượt thu thập
            đang chạy giữ bộ cũ, lần chạy sau dùng bộ mới.
          </HelpTip>
        </div>
        <span
          className="bg-sunken text-fg-muted num rounded-lg px-3 py-1.5 text-xs font-medium"
          aria-live="polite"
        >
          {searchCount} lượt tìm
        </span>
      </header>

      <section
        className="paper mt-5 p-5 shadow-none"
        aria-labelledby="kw-types"
      >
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
        </div>
        {groups.length === 0 && (
          <div className="paper text-fg-muted p-5 text-sm">
            Chưa có nhóm từ khóa. Chọn “Thêm nhóm” để cấu hình.
          </div>
        )}
        {groups.map((g) => (
          <section
            key={g.key}
            className="paper p-5 shadow-none"
            aria-label={`Nhóm ${g.name || 'mới'}`}
          >
            <div className="border-border-subtle flex flex-wrap items-end gap-3 border-b pb-4">
              <Field
                id={`kw-name-${g.key}`}
                label="Tên nhóm"
                help="Chữ thường không dấu, số, _ hoặc -. Ví dụ: core, topic."
              >
                <input
                  id={`kw-name-${g.key}`}
                  value={g.name}
                  onChange={(e) => update(g.key, { name: e.target.value })}
                  className={`${inputCls} sm:w-60`}
                />
              </Field>
              <label className="bg-sunken flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={g.enabled}
                  onChange={(e) => update(g.key, { enabled: e.target.checked })}
                  className="accent-accent size-4"
                />
                Đang bật
              </label>
              <button
                type="button"
                onClick={() =>
                  setGroups((gs) => gs.filter((x) => x.key !== g.key))
                }
                aria-label={`Xóa nhóm ${g.name || 'mới'}`}
                className="btn btn-press btn-ghost text-fg-muted hover:text-danger hover:bg-danger-soft ml-auto h-10! rounded-lg text-sm"
              >
                <Trash2 size={16} aria-hidden="true" />
                Xoá nhóm
              </button>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <Field
                id={`kw-terms-${g.key}`}
                label="Từ khoá"
                help="Mỗi dòng một từ khoá; mỗi từ khoá là một lượt tìm."
              >
                <textarea
                  id={`kw-terms-${g.key}`}
                  rows={4}
                  value={g.terms}
                  onChange={(e) => update(g.key, { terms: e.target.value })}
                  className={areaCls}
                />
              </Field>
              <Field
                id={`kw-aliases-${g.key}`}
                label="Alias"
                help="Mỗi dòng một cụm. Tên văn bản chứa alias cũng được giữ."
              >
                <textarea
                  id={`kw-aliases-${g.key}`}
                  rows={4}
                  value={g.aliases}
                  onChange={(e) => update(g.key, { aliases: e.target.value })}
                  className={areaCls}
                />
              </Field>
              <Field
                id={`kw-require-${g.key}`}
                label="Bắt buộc nhắc tới"
                help="Mỗi dòng một cụm. Có giá trị thì tên hoặc toàn văn phải nhắc một cụm, để bỏ văn bản ngoài thuế TNDN."
              >
                <textarea
                  id={`kw-require-${g.key}`}
                  rows={4}
                  value={g.requireAny}
                  onChange={(e) =>
                    update(g.key, { requireAny: e.target.value })
                  }
                  className={areaCls}
                />
              </Field>
            </div>
            <div className="border-border-subtle mt-4 border-t pt-4">
              <TypePicker
                id={`kw-group-types-${g.key}`}
                legend="Loại văn bản riêng"
                help="Không chọn loại nào thì dùng loại văn bản mặc định."
                options={typeOptions}
                value={g.docTypes}
                onChange={(docTypes) => update(g.key, { docTypes })}
              />
            </div>
          </section>
        ))}
        <button
          type="button"
          onClick={() =>
            setGroups((gs) => [
              ...gs,
              {
                key: Math.max(-1, ...gs.map((g) => g.key)) + 1,
                name: '',
                enabled: true,
                terms: '',
                aliases: '',
                requireAny: '',
                docTypes: [],
              },
            ])
          }
          className="btn btn-press btn-secondary h-10! rounded-lg text-sm shadow-none"
        >
          <Plus size={16} aria-hidden="true" />
          Thêm nhóm
        </button>
      </div>

      <section className="paper mt-5 p-5 shadow-none">
        <Field
          id="kw-seeds"
          label="Số hiệu lấy chắc chắn"
          help="Mỗi dòng một số hiệu, ví dụ 80/2021/TT-BTC. Dùng cho văn bản quan trọng có tên không chứa từ khoá (khấu hao, quản lý thuế, giao dịch liên kết)."
        >
          <textarea
            id="kw-seeds"
            rows={4}
            value={seeds}
            onChange={(e) => setSeeds(e.target.value)}
            className={`${areaCls} max-w-2xl`}
          />
        </Field>
      </section>

      <div className="decision-bar border-border-subtle mt-5 flex-wrap justify-end gap-3! rounded-xl border p-3! shadow-none sm:p-4! [&_.btn]:h-10! [&_.btn]:rounded-lg [&_.btn]:text-sm [&_.btn]:shadow-none!">
        {error && (
          <p role="alert" className="text-danger mr-auto text-sm">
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

function Field({
  id,
  label,
  help,
  children,
}: {
  id: string
  label: string
  help: string
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
      <div className="flex items-center gap-1.5">
        <label htmlFor={id}>{label}</label>
        <HelpTip label={`Giải thích: ${label}`}>{help}</HelpTip>
      </div>
      {children}
    </div>
  )
}

function TypePicker({
  id,
  legend,
  help,
  options,
  value,
  onChange,
}: {
  id: string
  legend: string
  help: string
  options: string[]
  value: string[]
  onChange: (value: string[]) => void
}) {
  return (
    <fieldset className="text-sm">
      <legend className="sr-only">{legend}</legend>
      <div className="flex items-center gap-1.5 font-semibold">
        <span id={id} aria-hidden="true">
          {legend}
        </span>
        <HelpTip label={`Giải thích: ${legend}`}>{help}</HelpTip>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {options.map((t) => (
          <label
            key={t}
            className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm transition-colors ${value.includes(t) ? 'bg-accent-soft text-accent-text' : 'bg-sunken text-fg-muted hover:text-fg-strong'}`}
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
              className="accent-accent size-4"
            />
            {t}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
