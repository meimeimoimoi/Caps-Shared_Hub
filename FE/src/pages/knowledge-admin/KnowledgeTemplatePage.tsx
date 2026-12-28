import { useTranslation } from 'react-i18next'
import { TemplateReview } from '@/features/knowledgeAdmin-templates/components/TemplateReview'
import { ListSearchInput } from '@/components/ui/forms/list-toolbar'
import {
  useCallback,
  useLayoutEffect,
  useState,
  type CSSProperties,
} from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ChevronDown, Eye, FilePlus2, FileText, Upload } from 'lucide-react'
import { cn, formatDate } from '@/lib/utils'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import {
  FIELD_TYPE,
  TEMPLATE_CATEGORY,
  TEMPLATE_STATUS,
} from '../../features/knowledgeAdmin-templates/constants'
import { useManagedTemplate } from '../../features/knowledgeAdmin-templates/hooks/useTemplates'
import { TemplatePreview } from '../../features/knowledgeAdmin-templates/components/TemplatePreview'
import {
  SubmissionParts,
  submissionParts,
} from '../../features/knowledgeAdmin-templates/components/SubmissionParts'

/* Template details with versioned fields and publishing controls. */
export default function KnowledgeTemplatePage() {
  const { t } = useTranslation('admin')
  const [editingRevision, setEditingRevision] = useState<string>()
  const [reset, setReset] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const id = useParams().id!
  const nav = useKnowledgeNav()
  const { template, isLoading, error, setStatus, save, submit, uploadFile } =
    useManagedTemplate(id)
  const [uploading, setUploading] = useState(false)
  const [params, setParams] = useSearchParams()
  const [confirming, setConfirming] = useState(false)
  // Narrows a long field list by name or code
  const [query, setQuery] = useState('')
  const [previewing, setPreviewing] = useState(false)
  const [setPinGrid, setPinSide, pinTop] = useStartPin()
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const listLink = (
    <Link to="/knowledge/templates" className="hover:text-fg-strong">
      Mẫu văn bản
    </Link>
  )
  const layout = {
    ...nav,
    section: 'templates' as const,
    title: template?.title,
  }

  if (!template) {
    return (
      <KnowledgeLayout {...layout} breadcrumb={listLink}>
        {isLoading ? (
          <div
            role="status"
            aria-label="Đang tải mẫu văn bản"
            className="animate-pulse space-y-6"
          >
            <div className="bg-sunken h-10 w-2/3 rounded-lg" />
            <div className="paper h-28" />
            <div className="paper h-80" />
            <span className="sr-only">Đang tải mẫu văn bản…</span>
          </div>
        ) : (
          <EmptyState
            tone="error"
            title={error ? 'Không tải được mẫu' : 'Không tìm thấy mẫu văn bản'}
            actions={
              <Link
                to="/knowledge/templates"
                className="btn btn-press btn-secondary no-underline"
              >
                Quay lại danh sách
              </Link>
            }
          >
            {error?.message}
          </EmptyState>
        )}
      </KnowledgeLayout>
    )
  }

  const current = template.versions[0]
  // The URL preserves the selected version.
  const selected =
    template.versions.find((v) => String(v.version) === params.get('v')) ??
    current
  const editing = !!editingRevision && editingRevision === selected.revision
  // Preserve field group order without requiring ES2024.
  const needle = query.trim().toLowerCase()
  const groups = new Map<string, typeof selected.fields>()
  for (const f of selected.fields)
    if (
      !needle ||
      f.label.toLowerCase().includes(needle) ||
      f.id.toLowerCase().includes(needle)
    )
      groups.set(f.group, [...(groups.get(f.group) ?? []), f])
  // A long list opens on its first group only; a search opens every group that matches
  const manyFields = selected.fields.length > 20
  const totalWorkspaces = template.versions.reduce(
    (s, v) => s + v.workspaces,
    0
  )
  const active = template.status === 'ACTIVE'
  const published = template.versions.find((v) => v.status === 'PUBLISHED')
  const activateLabel = 'Kích hoạt lại'
  // The server attaches files to a draft only; demo data has no status and no upload
  const draft = current.status === 'DRAFT'
  const anchored = (v: typeof current) =>
    v.fields.some((f) => f.anchor) && !v.hasFile
  // Fields point at blanks in a file that is not there: users would get no form layout
  const missingFile = draft && anchored(current)
  const parts = submissionParts(current)
  const missing = (Object.keys(parts) as (keyof typeof parts)[])
    .filter((key) => !parts[key])
    .map((key) => t(`templateApproval.parts.${key}`))
  const ready = !missing.length
  const publishedNoFile =
    !draft && current.status === 'PUBLISHED' && anchored(current)
  const pickFile = (file: File | undefined) => {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.docx')) {
      setToast(errorToast('Chỉ nhận file Word .docx'))
      return
    }
    setUploading(true)
    uploadFile(file, current.revision!)
      .then(() => setToast(`Đã tải file mẫu lên phiên bản ${current.version}`))
      .catch((e: Error) =>
        setToast(errorToast(`Chưa tải được file mẫu. ${e.message}`))
      )
      .finally(() => setUploading(false))
  }

  return (
    <KnowledgeLayout
      {...layout}
      breadcrumb={
        <>
          {listLink} <span aria-hidden="true">/</span>{' '}
          <span className="text-fg-strong" aria-current="page">
            {template.title}
          </span>
        </>
      }
    >
      <Link
        to="/knowledge/templates"
        className="text-fg-muted hover:text-fg-strong mb-4 inline-flex items-center gap-1.5 text-sm font-medium"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        Mẫu văn bản
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-fg-muted text-sm">
            {TEMPLATE_CATEGORY[template.category] ?? template.category}
          </p>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="text-h1 break-words">{template.title}</h1>
            <HelpTip label="Về mẫu văn bản">
              {template.description ||
                'Quản lý cấu trúc trường và các phiên bản của mẫu. Mỗi bản nháp giữ phiên bản đã chọn khi tạo.'}
            </HelpTip>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="num text-fg-strong font-semibold">
              Phiên bản {current.version}
            </span>
            {current.taxYear && (
              <span className="num text-fg-muted">
                Năm tính thuế {current.taxYear}
              </span>
            )}
            <StatusBadge status={TEMPLATE_STATUS[template.status]} />
          </div>
        </div>
        {/* Preview the selected version. */}
        <button
          type="button"
          disabled={editing}
          onClick={() => setPreviewing(true)}
          className="btn btn-press btn-primary"
        >
          <Eye size={16} aria-hidden="true" />
          Xem trước
        </button>
      </div>

      {draft && selected === current && (
        <SubmissionParts
          version={current}
          title={t('templateApproval.parts.title', { version: current.version })}
          action={
            !editing && (
              <div className="flex flex-col items-end gap-1">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={uploading || submitting || !ready}
                  aria-describedby={ready ? undefined : 'submit-missing'}
                  onClick={() => {
                    setSubmitting(true)
                    submit(current.revision!)
                      .then(() => setToast(t('templateApproval.submitted')))
                      .catch((e: Error) => setToast(errorToast(e.message)))
                      .finally(() => setSubmitting(false))
                  }}
                >
                  {t('templateApproval.parts.submit', { version: current.version })}
                </button>
                {!ready && (
                  <span id="submit-missing" className="text-danger text-sm font-medium">
                    {t('templateApproval.parts.missing', { parts: missing.join(', ') })}
                  </span>
                )}
              </div>
            )
          }
        />
      )}
      {selected.revision && (
        <TemplateReview
          key={selected.revision + '-' + reset}
          template={template}
          version={selected}
          save={
            selected === current &&
            current.status !== 'PENDING_APPROVAL' &&
            !uploading &&
            !submitting
              ? save
              : undefined
          }
          onEditing={(value) => {
            setEditingRevision(value ? selected.revision : undefined)
            if (!value) setReset((x) => x + 1)
          }}
          onError={(message) => setToast(errorToast(message))}
          onSaved={() => setToast(t('reviewChecklists.saved'))}
        />
      )}

      {/* The side column pins at the spot where it starts, so it stays put while the field list scrolls */}
      <div
        ref={setPinGrid}
        className="mt-8 grid items-start gap-4 md:gap-6 xl:grid-cols-[minmax(0,1fr)_320px]"
      >
        <section
          className="paper min-w-0 p-5 md:p-6"
          aria-labelledby="tpl-fields"
        >
          <div className="border-border-subtle flex flex-wrap items-center justify-between gap-4 border-b pb-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 id="tpl-fields" className="text-h2">
                Cấu trúc trường
              </h2>
              <HelpTip label="Về cấu trúc trường">
                Chọn phiên bản để xem các trường tương ứng. Mở từng nhóm để xem
                chi tiết; dấu * là trường bắt buộc.
              </HelpTip>
              <span className="text-fg-muted num text-sm whitespace-nowrap">
                {selected.fields.length} trường ·{' '}
                {new Set(selected.fields.map((field) => field.group)).size} nhóm
              </span>
            </div>
            <CustomSelect
              label="Chọn phiên bản"
              value={String(selected.version)}
              onChange={(value) => {
                setEditingRevision(undefined)
                setParams(
                  value === String(current.version) ? {} : { v: value },
                  { replace: true }
                )
                setQuery('')
              }}
              options={template.versions.map((v) => ({
                value: String(v.version),
                label: `Phiên bản ${v.version}${v.taxYear ? ` · ${v.taxYear}` : ''}${v.status ? ` · ${t(`templateApproval.status.${v.status}`)}` : ''}`,
              }))}
              className="w-full sm:w-56 [&>span:first-child]:sr-only"
              floating
            />
          </div>
          {selected.fileName && (
            <p className="text-fg-muted mt-3 flex items-center gap-1.5 text-sm">
              <FileText size={14} aria-hidden="true" />
              Tệp mẫu:{' '}
              <span className="text-fg-strong break-all">
                {selected.fileName}
              </span>
            </p>
          )}
          {selected !== current && (
            <p className="bg-sunken rounded-surface text-fg-muted mt-3 px-3 py-2 text-sm">
              Đang xem phiên bản {selected.version}.
            </p>
          )}
          {selected.fields.length > 10 && (
            <ListSearchInput
              label="Tìm trường"
              className="mt-4"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm theo tên hoặc mã trường"
            />
          )}
          {selected.fields.length === 0 ? (
            <p className="text-fg-muted mt-4 text-sm">
              Phiên bản này chưa có cấu trúc trường.
            </p>
          ) : groups.size === 0 ? (
            <p className="text-fg-muted mt-4 text-sm">
              Không có trường nào khớp với “{query.trim()}”.
            </p>
          ) : (
            <div className="mt-4 space-y-2">
              {[...groups].map(([group, fields], gi) => (
                // Keyed by the search too, so typing reopens groups the admin had folded
                <details
                  key={`${group}:${needle}`}
                  open={!manyFields || gi === 0 || Boolean(needle)}
                  className="border-border-subtle group/grp overflow-hidden rounded-xl border"
                >
                  <summary className="bg-sunken/50 hover:bg-sunken focus-visible:bg-accent-soft focus-visible:outline-fg-muted flex cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors outline-none group-open/grp:rounded-b-none focus-visible:outline-2 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
                    <ChevronDown
                      size={16}
                      aria-hidden="true"
                      className="text-fg-muted -rotate-90 transition-transform group-open/grp:rotate-0"
                    />
                    <span className="text-fg-strong min-w-0 flex-1 break-words">
                      {group || 'Chưa đặt nhóm'}
                    </span>
                    <span className="text-fg-muted num shrink-0 font-normal whitespace-nowrap">
                      {fields.length} trường
                    </span>
                  </summary>
                  <ul className="divide-border-subtle border-border-subtle divide-y border-t px-3 text-sm">
                    {fields.map((f) => (
                      <li
                        key={f.id}
                        className="hover:bg-sunken/40 flex items-center gap-3 py-3"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <p className="text-fg-strong">
                            {f.label}
                            {f.required && (
                              <span
                                className="text-danger"
                                aria-label="bắt buộc"
                              >
                                {' '}
                                *
                              </span>
                            )}
                          </p>
                          {(f.hint || f.pattern || f.maxLength) && (
                            <HelpTip label={`Hướng dẫn ${f.label}`}>
                              {[
                                f.hint,
                                f.pattern && `Mẫu: ${f.pattern}`,
                                f.maxLength && `Tối đa ${f.maxLength} ký tự`,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </HelpTip>
                          )}
                        </div>
                        <span className="bg-surface-muted text-fg-muted text-caption shrink-0 rounded-md px-2 py-0.5">
                          {FIELD_TYPE[f.type]}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          )}
        </section>

        {/* A column taller than the window (long log) pins under the header and scrolls inside */}
        <div
          // Set through a variable so the pin and the cap only apply on wide screens
          ref={setPinSide}
          style={{ '--pin': `${pinTop ?? PIN_MIN}px` } as CSSProperties}
          className="space-y-4 xl:sticky xl:top-(--pin) xl:max-h-[calc(100svh-var(--pin)-16px)] xl:overflow-y-auto xl:overscroll-y-contain"
        >
          <section className="paper p-5" aria-labelledby="tpl-status">
            <div className="flex items-center justify-between gap-3">
              <h2 id="tpl-status" className="text-h3">
                Quản lý mẫu
              </h2>
              <HelpTip label="Về trạng thái mẫu">
                {active
                  ? 'Người dùng có thể chọn mẫu này khi soạn nháp.'
                  : 'Mẫu đang ngưng nhận bản nháp mới.'}{' '}
                Tạm ngưng mẫu không ảnh hưởng các bản nháp đã tạo.
              </HelpTip>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <StatusBadge status={TEMPLATE_STATUS[template.status]} />
              <span className="num text-fg-muted text-sm">
                {totalWorkspaces} bản nháp
              </span>
            </div>
            {current.status === 'REJECTED' && selected === current && (
              <p role="status" className="text-warning mt-3 text-sm">
                Chọn “Chỉnh sửa và lưu nháp” ở phía trên, rồi lưu nháp để thay file mẫu.
              </p>
            )}
            {missingFile && (
              <p role="status" className="text-warning mt-3 text-sm">
                Phiên bản {current.version} chưa có file mẫu nên chưa phát hành
                được. Tải file .docx lên trước.
              </p>
            )}
            {publishedNoFile && (
              <p role="status" className="text-warning mt-3 text-sm">
                Phiên bản {current.version} chưa có file mẫu. Để bổ sung, tạo
                phiên bản {current.version + 1} kèm file.
              </p>
            )}
            {(published || !current.status) && (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={editing}
                className={cn(
                  'btn btn-press mt-4 w-full',
                  active
                    ? 'btn-secondary bg-sunken border-transparent'
                    : 'btn-primary'
                )}
              >
                {active ? 'Tạm ngưng mẫu' : `${activateLabel} mẫu`}
              </button>
            )}
            {/* Changing the file or field structure of a released version means starting the next one in the editor */}
            {current.status === 'PUBLISHED' && !template.draftPending && !editing && (
              <Link
                to={`/knowledge/templates/new?code=${encodeURIComponent(template.code ?? '')}`}
                className="btn btn-press btn-secondary bg-accent-soft text-accent-text mt-2 w-full border-transparent"
              >
                <FilePlus2 size={16} aria-hidden="true" />
                Tạo phiên bản {current.version + 1}
              </Link>
            )}
            {draft && selected === current && !editing && !submitting && (
              <label
                className={cn(
                  'btn btn-press btn-secondary bg-accent-soft text-accent-text mt-2 w-full cursor-pointer border-transparent has-focus-visible:outline-2 has-focus-visible:outline-offset-2',
                  uploading && 'pointer-events-none opacity-60'
                )}
              >
                <Upload size={16} aria-hidden="true" />
                {uploading
                  ? 'Đang tải lên…'
                  : current.hasFile
                    ? 'Thay file mẫu'
                    : 'Tải file mẫu'}
                <input
                  type="file"
                  accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => {
                    pickFile(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </label>
            )}
          </section>

          <section className="paper p-5" aria-labelledby="tpl-versions">
            <h2 id="tpl-versions" className="text-h3">
              Phiên bản
            </h2>
            <ul className="mt-4 max-h-80 space-y-2 overflow-y-auto text-sm">
              {template.versions.map((v) => (
                <li key={v.id}>
                  <button
                    type="button"
                    aria-current={v === selected ? 'true' : undefined}
                    disabled={editing}
                    onClick={() =>
                      setParams(v === current ? {} : { v: String(v.version) }, {
                        replace: true,
                      })
                    }
                    className={cn(
                      'border-border-subtle focus-visible:outline-accent w-full rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2',
                      v === selected
                        ? 'border-accent/30 bg-accent-soft'
                        : 'hover:bg-sunken'
                    )}
                  >
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="num text-fg-strong font-semibold whitespace-nowrap">
                        Phiên bản {v.version}
                        {v.taxYear && (
                          <span className="text-fg-muted ml-2 font-normal">
                            {v.taxYear}
                          </span>
                        )}
                      </span>
                      <StatusBadge
                        status={
                          v.status
                            ? {
                                label: t(`templateApproval.status.${v.status}`),
                                tone:
                                  v.status === 'PUBLISHED'
                                    ? 'success'
                                    : v.status === 'DEPRECATED'
                                      ? 'neutral'
                                      : 'warning',
                              }
                            : TEMPLATE_STATUS[template.status]
                        }
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {/* The server keeps no activity log yet, so the card only shows when there is something in it */}
          {template.history.length > 0 && (
            <section className="paper p-5" aria-labelledby="tpl-history">
              <h2 id="tpl-history" className="text-h2">
                Nhật ký
              </h2>
              <ul className="mt-3 space-y-2 text-sm">
                {template.history.map((h) => (
                  <li key={h.at + h.text} className="flex gap-3">
                    <span className="num text-fg-muted w-12 shrink-0">
                      {formatDate(h.at)}
                    </span>
                    <span>
                      <span className="text-fg-strong">{h.actor}</span> ·{' '}
                      {h.text}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {/* Existing workspaces retain their pinned version. */}
      {previewing && (
        <TemplatePreview
          template={template}
          version={selected}
          onClose={() => setPreviewing(false)}
        />
      )}
      {confirming && (
        <Modal
          title={active ? 'Tạm ngưng mẫu?' : `${activateLabel} mẫu?`}
          description={
            active
              ? `Khách sẽ không tạo bản nháp mới và không đặt chuyên gia rà soát mới cho "${template.title}". Loại này tạm ẩn khỏi sàn, chuyên gia đang nhận loại này được báo qua chuông và email. ${totalWorkspaces} bản nháp đang dùng và các hồ sơ đã thanh toán vẫn tiếp tục bình thường.`
              : `Người dùng chọn được lại "${template.title}" khi soạn nháp, với phiên bản ${published?.version ?? current.version}. Khách đặt chuyên gia lại được; chuyên gia nhận loại này được báo qua chuông và email.`
          }
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="btn btn-press btn-secondary"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirming(false)
                  setStatus(active ? 'INACTIVE' : 'ACTIVE')
                    .then(() =>
                      setToast(
                        active
                          ? 'Đã tạm ngưng mẫu'
                          : `Đã ${activateLabel.toLowerCase()} mẫu`
                      )
                    )
                    .catch((e: Error) => setToast(errorToast(e.message)))
                }}
                className="btn btn-press btn-primary"
              >
                {active ? 'Tạm ngưng' : activateLabel}
              </button>
            </>
          }
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </KnowledgeLayout>
  )
}

/** Just below the sticky app header, the highest a pinned column may sit */
const PIN_MIN = 96
/** Gap kept between a pinned column and the bottom of the window */
const PIN_GAP = 16

/**
 * Sticky offset for a side column that should stay put. It pins where it starts on the page, so it never
 * slides before pinning; when that spot leaves too little room for the whole column, it pins only as high as
 * needed to show the column in full (never above the header). Re-measured when the column, the content above
 * the grid or the window changes size.
 */
function useStartPin() {
  const [grid, setGrid] = useState<HTMLDivElement | null>(null)
  const [side, setSide] = useState<HTMLDivElement | null>(null)
  const [top, setTop] = useState<number>()
  useLayoutEffect(() => {
    if (!grid || !side) return
    const measure = () => {
      // Page coordinates: the grid's offset from the window top when scrolled to the top
      const start = grid.getBoundingClientRect().top + window.scrollY
      const room = window.innerHeight - side.scrollHeight - PIN_GAP
      setTop(Math.round(Math.max(PIN_MIN, Math.min(start, room))))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(side)
    if (grid.previousElementSibling)
      observer.observe(grid.previousElementSibling)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [grid, side])
  return [setGrid, setSide, top] as const
}
