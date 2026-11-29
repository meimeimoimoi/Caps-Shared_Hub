import { useCallback, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Plus, RotateCcw, Trash2 } from 'lucide-react'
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
  'border-border-control rounded-control shadow-control bg-paper w-full resize-y border px-3 py-2 text-base font-normal'
const inputCls =
  'border-border-control rounded-control shadow-control bg-paper h-control w-full border px-3 text-base font-normal'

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

  return (
    <KnowledgeLayout
      {...nav}
      section="sources"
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
          onSave={keywords.save}
          onReset={() => keywords.reset().then(() => setResets((n) => n + 1))}
        />
      ) : (
        <h1 className="text-h1-tool">
          {keywords.isLoading
            ? 'Đang tải…'
            : (keywords.error?.message ?? 'Không đọc được bộ từ khoá')}
        </h1>
      )}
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
  const [toast, setToast] = useState<string | null>(null)
  const clearToast = useCallback(() => setToast(null), [])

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
      .then(() => setToast('Đã lưu bộ từ khoá'))
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="text-h1">Bộ từ khoá</h1>
          <HelpTip label="Về Bộ từ khoá">
            Mỗi từ khoá được gửi lên ô tìm kiếm của từng nguồn; chỉ giữ văn bản
            có tên chứa nguyên cụm từ khoá hoặc alias của nhóm. Lượt thu thập
            đang chạy giữ bộ cũ, lần chạy sau dùng bộ mới.
          </HelpTip>
        </div>
        <p className="text-fg-strong num">{searchCount} lượt tìm</p>
      </div>

      <section className="paper mt-8 p-5" aria-labelledby="kw-types">
        <TypePicker
          id="kw-types"
          legend="Loại văn bản mặc định"
          help="Áp dụng cho nhóm không chọn loại riêng."
          options={typeOptions}
          value={docTypes}
          onChange={setDocTypes}
        />
      </section>

      <div className="mt-6 space-y-6">
        {groups.map((g) => (
          <section
            key={g.key}
            className="paper p-5"
            aria-label={`Nhóm ${g.name || 'mới'}`}
          >
            <div className="flex flex-wrap items-end gap-4">
              <Field
                id={`kw-name-${g.key}`}
                label="Tên nhóm"
                help="Chữ thường không dấu, số, _ hoặc -. Ví dụ: core, topic."
              >
                <input
                  id={`kw-name-${g.key}`}
                  value={g.name}
                  onChange={(e) => update(g.key, { name: e.target.value })}
                  className={`${inputCls} max-w-60`}
                />
              </Field>
              <label className="h-control flex cursor-pointer items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={g.enabled}
                  onChange={(e) => update(g.key, { enabled: e.target.checked })}
                  className="accent-ink size-4"
                />
                Đang bật
              </label>
              <button
                type="button"
                onClick={() =>
                  setGroups((gs) => gs.filter((x) => x.key !== g.key))
                }
                className="btn btn-press btn-ghost ml-auto"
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
                  rows={6}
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
                  rows={6}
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
                  rows={6}
                  value={g.requireAny}
                  onChange={(e) =>
                    update(g.key, { requireAny: e.target.value })
                  }
                  className={areaCls}
                />
              </Field>
            </div>
            <div className="mt-4">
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
          className="btn btn-press btn-secondary"
        >
          <Plus size={16} aria-hidden="true" />
          Thêm nhóm
        </button>
      </div>

      <section className="paper mt-6 p-5">
        <Field
          id="kw-seeds"
          label="Số hiệu lấy chắc chắn"
          help="Mỗi dòng một số hiệu, ví dụ 80/2021/TT-BTC. Dùng cho văn bản quan trọng có tên không chứa từ khoá (khấu hao, quản lý thuế, giao dịch liên kết)."
        >
          <textarea
            id="kw-seeds"
            rows={8}
            value={seeds}
            onChange={(e) => setSeeds(e.target.value)}
            className={`${areaCls} max-w-md`}
          />
        </Field>
      </section>

      <div className="decision-bar mt-8 justify-end">
        {error && (
          <p role="alert" className="text-danger mr-auto text-sm">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirmReset(true)}
          className="btn btn-press btn-ghost"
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
          {busy ? 'Đang lưu…' : 'Lưu bộ từ khoá'}
        </button>
      </div>
      {confirmReset && (
        <ResetKeywordSetDialog
          onConfirm={onReset}
          onClose={() => setConfirmReset(false)}
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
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
    <div className="flex flex-col gap-1.5 text-sm font-semibold">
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
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
        {options.map((t) => (
          <label key={t} className="flex cursor-pointer items-center gap-2">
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
              className="accent-ink size-4"
            />
            {t}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
