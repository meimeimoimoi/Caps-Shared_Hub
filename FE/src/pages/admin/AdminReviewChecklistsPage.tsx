import { useState } from 'react'
import { ArrowLeft, LoaderCircle, Pencil, Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { DecisionBar } from '@/components/ui/actions/decision-bar'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import {
  ListFilter,
  ListSearchInput,
  ListToolbar,
} from '@/components/ui/forms/list-toolbar'
import { PageHeader } from '@/components/ui/layout/page-header'
import {
  LEVEL_TONE,
  MAX_ITEMS,
  MIN_TAX_YEAR,
  type ChecklistItem,
} from '@/features/review-checklists/api/reviewChecklistApi'
import { ChecklistItemDialog } from '@/features/review-checklists/components/ChecklistItemDialog'
import { ChecklistTable } from '@/features/review-checklists/components/ChecklistTable'
import { ExpertFieldsPanel } from '@/features/review-checklists/components/ExpertFieldsPanel'
import { useReviewChecklists } from '@/features/review-checklists/hooks/useReviewChecklists'
import { ApiError } from '@/lib/api-client'
import { foldVietnamese, formatDateTime } from '@/lib/utils'

const statusTone = {
  DRAFT: 'warning',
  PUBLISHED: 'success',
  DEPRECATED: 'neutral',
} as const

const ERROR_CODES = [
  'CHECKLIST_INVALID',
  'CHECKLIST_NOT_FOUND',
  'CHECKLIST_NO_DRAFT',
  'TEMPLATE_INVALID',
  'TEMPLATE_NOT_FOUND',
] as const

// Next year's list can be prepared ahead
const currentYear = new Date().getFullYear()
const years = Array.from(
  { length: currentYear + 2 - MIN_TAX_YEAR },
  (_, i) => String(currentYear + 1 - i)
)

/**
 * The documents a client is asked for when booking a review, per document type and tax year: a list of the
 * templates, then the checklist of the one in `?type=`. Every change to a row saves the draft; clients only
 * get a version once it is published.
 */
export default function AdminReviewChecklistsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation(['admin', 'common'])
  const { query, templates, save, publish, expertFields } =
    useReviewChecklists()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const documentType = params.get('type') ?? ''
  const taxYear =
    years.find((x) => x === params.get('year')) ?? String(currentYear)
  /** The published version being read while a draft is open; without it the newest one shows */
  const versionId = params.get('version')
  const showVersion = (version?: string) =>
    setParams(
      { type: documentType, year: taxYear, ...(version && { version }) },
      { replace: true }
    )
  const [editing, setEditing] = useState<ChecklistItem | 'new' | null>(null)
  const [removing, setRemoving] = useState<ChecklistItem | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [toast, setToast] = useState<ToastContent | null>(null)

  // A retired template keeps its checklists readable here
  const documentTypes = new Map([
    ...(templates.data ?? []).map((x) => [x.code, x.name] as const),
    ...(query.data ?? []).map((x) => [x.documentType, x.documentName] as const),
  ])
  // At most two: the draft and the version clients use. Retired ones only pile up here
  const versionsOf = (code: string) =>
    (query.data ?? []).filter(
      (x) =>
        x.documentType === code &&
        x.taxYear === Number(taxYear) &&
        x.status !== 'DEPRECATED'
    )
  const needle = foldVietnamese(search.trim())
  const rows = [...documentTypes]
    .filter(([, name]) => foldVietnamese(name).includes(needle))
    .map(([code, name]) => ({
      code,
      name,
      to: `?${new URLSearchParams({ type: code, year: taxYear })}`,
      versions: versionsOf(code),
    }))
  /** The open checklist's template; undefined shows the list */
  const documentName = documentTypes.get(documentType)
  /** Undefined for a retired template: it has no published version left, so its fields cannot change */
  const template = templates.data?.find((x) => x.code === documentType)
  const versions = versionsOf(documentType)
  const published = versions.find((x) => x.status === 'PUBLISHED')
  const latest = versions[0]
  const shown = versions.find((x) => x.id === versionId) ?? latest
  const items = shown?.items ?? []
  const editable = shown === latest
  const busy = save.isPending || publish.isPending

  const fail = (error: unknown) => {
    const code = error instanceof ApiError ? error.code : undefined
    const known = ERROR_CODES.find((x) => x === code) ?? 'failed'
    setToast(errorToast(t(`reviewChecklists.errors.${known}`)))
  }

  // ponytail: sends the whole list, so the last of two admins editing at once wins; add a version check
  // to the save API if that starts to happen
  const saveItems = (next: ChecklistItem[]) =>
    save.mutate(
      { documentType, taxYear: Number(taxYear), items: next },
      {
        onSuccess: () => {
          showVersion()
          setEditing(null)
          setRemoving(null)
          setToast(t('reviewChecklists.saved'))
        },
        onError: fail,
      }
    )

  // Rows are matched by code: a refetch while the dialog is open replaces the objects
  const editingCode = editing && editing !== 'new' ? editing.code : null
  const saveItem = (item: ChecklistItem) =>
    saveItems(
      items.some((x) => x.code === editingCode)
        ? items.map((x) => (x.code === editingCode ? item : x))
        : [...items, item]
    )

  const addButton = (
    <button
      type="button"
      disabled={busy || items.length >= MAX_ITEMS}
      onClick={() => setEditing('new')}
      className="btn btn-press btn-secondary"
    >
      <Plus size={16} aria-hidden="true" />
      {t('reviewChecklists.addItem')}
    </button>
  )

  return (
    <AdminLayout
      {...nav}
      section="reviewChecklists"
      breadcrumb={t('reviewChecklists.title')}
    >
      {documentName && (
        <Link
          to={`?${new URLSearchParams({ year: taxYear })}`}
          className="text-fg-muted hover:text-accent-text mb-5 inline-flex items-center gap-2 text-sm no-underline"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t('reviewChecklists.back')}
        </Link>
      )}
      <PageHeader
        title={documentName ?? t('reviewChecklists.title')}
        help={t('reviewChecklists.help')}
      />
      {/* Not tied to a tax year, so it sits above the year's checklist */}
      {template && (
        <ExpertFieldsPanel
          key={template.code}
          saved={template.expertFields ?? []}
          pending={expertFields.isPending}
          onSave={(fields) =>
            expertFields.mutate(
              { documentType: template.code, fields },
              {
                onSuccess: () =>
                  setToast(t('reviewChecklists.expertFields.saved')),
                onError: fail,
              }
            )
          }
        />
      )}

      {query.isLoading || templates.isLoading ? (
        <div
          role="status"
          className="paper mt-6 h-72 motion-safe:animate-pulse"
        >
          <span className="sr-only">{t('common:loading')}</span>
        </div>
      ) : !query.data || !templates.data ? (
        <LoadError
          error={query.error ?? templates.error}
          className="paper mt-6 px-4 py-10"
        />
      ) : !documentName ? (
        <>
          <ListToolbar className="mt-6">
            <ListSearchInput
              className="min-w-56 flex-1"
              placeholder={t('reviewChecklists.search')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <ListFilter
              label={t('reviewChecklists.taxYear')}
              value={taxYear}
              onChange={(year) => setParams({ year }, { replace: true })}
              options={years.map((value) => ({
                value,
                label: t('reviewChecklists.year', { year: value }),
              }))}
            />
          </ListToolbar>
          {rows.length ? (
            <ChecklistTable rows={rows} resetKey={`${needle}-${taxYear}`} />
          ) : (
            <section className="paper mt-5 px-6 py-10">
              <EmptyState
                title={t(
                  needle
                    ? 'reviewChecklists.noMatch'
                    : 'reviewChecklists.noTemplates'
                )}
              />
            </section>
          )}
        </>
      ) : !shown ? (
        <section className="paper mt-6 px-6 py-10">
          <EmptyState
            title={t('reviewChecklists.empty', { year: taxYear })}
            actions={addButton}
          />
        </section>
      ) : (
        <section className="paper mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h2 className="text-h3">
                {t('reviewChecklists.year', { year: taxYear })}
              </h2>
              <StatusBadge
                showIndicator={false}
                status={{
                  tone: statusTone[shown.status],
                  label: t(`reviewChecklists.status.${shown.status}`),
                }}
              />
              <span className="text-fg-muted text-sm">
                {shown.publishedAt
                  ? t('reviewChecklists.publishedAt', {
                      at: formatDateTime(shown.publishedAt),
                    })
                  : t('reviewChecklists.updatedAt', {
                      at: formatDateTime(shown.updatedAt),
                    })}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
              {versions.length > 1 && (
                <ListFilter
                  className="w-full sm:w-64"
                  label={t('reviewChecklists.version')}
                  value={shown.id}
                  onChange={showVersion}
                  options={versions.map((x) => ({
                    value: x.id,
                    label: `${t('reviewChecklists.versionNo', { version: x.versionNo })} · ${t(`reviewChecklists.status.${x.status}`)}`,
                  }))}
                />
              )}
              {editable && addButton}
            </div>
          </div>
          <div className="border-border-subtle overflow-x-auto border-t">
            <table className="w-full min-w-220 text-sm">
              <caption className="sr-only">
                {t('reviewChecklists.title')}
              </caption>
              <thead>
                <tr className="bg-sunken text-fg-muted text-left [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold">
                  <th scope="col">{t('reviewChecklists.form.name')}</th>
                  <th scope="col" className="whitespace-nowrap">
                    {t('reviewChecklists.form.level')}
                  </th>
                  <th scope="col">{t('reviewChecklists.form.purpose')}</th>
                  <th scope="col">{t('reviewChecklists.form.basis')}</th>
                  <th scope="col">{t('reviewChecklists.form.source')}</th>
                  {editable && (
                    <th scope="col">
                      <span className="sr-only">{t('listUi.actions')}</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.code}
                    className="border-border-subtle border-t [&>td]:px-4 [&>td]:py-4 [&>td]:break-words"
                  >
                    <td className="min-w-44">
                      <span className="text-fg-strong block font-semibold">
                        {item.name}
                      </span>
                    </td>
                    <td>
                      <StatusBadge
                        showIndicator={false}
                        status={{
                          tone: LEVEL_TONE[item.level],
                          label: t(`reviewChecklists.level.${item.level}`),
                        }}
                      />
                    </td>
                    <td className="min-w-40">{item.purpose}</td>
                    <td className="min-w-40">{item.basis}</td>
                    <td className="min-w-32">{item.source ?? '–'}</td>
                    {editable && (
                      <td className="!px-2">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setEditing(item)}
                            aria-label={t('reviewChecklists.editNamed', {
                              name: item.name,
                            })}
                            className="btn btn-ghost size-11 p-0"
                          >
                            <Pencil size={16} aria-hidden="true" />
                          </button>
                          {/* A checklist cannot be empty, so its last row stays */}
                          <button
                            type="button"
                            disabled={busy || items.length === 1}
                            onClick={() => setRemoving(item)}
                            aria-label={t('reviewChecklists.removeNamed', {
                              name: item.name,
                            })}
                            className="btn btn-ghost size-11 p-0"
                          >
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.status === 'DRAFT' && (
            <DecisionBar
              className="rounded-b-[inherit] px-5!"
              // The server refuses a checklist without a required row too
              blockers={
                items.some((x) => x.level === 'REQUIRED')
                  ? []
                  : [
                      {
                        text: t('reviewChecklists.needRequired'),
                        tone: 'warning',
                      },
                    ]
              }
              ready={
                published
                  ? t('reviewChecklists.draftOver', {
                      version: published.versionNo,
                    })
                  : t('reviewChecklists.draftOnly')
              }
              primary={{
                label: t('reviewChecklists.publish'),
                onClick: () => setPublishing(true),
                disabled:
                  busy || items.every((x) => x.level !== 'REQUIRED'),
              }}
            />
          )}
        </section>
      )}

      {editing && (
        <ChecklistItemDialog
          item={editing === 'new' ? null : editing}
          otherCodes={items
            .map((x) => x.code)
            .filter((code) => code !== editingCode)}
          saving={save.isPending}
          onSave={saveItem}
          onClose={() => setEditing(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={t('reviewChecklists.removeNamed', { name: removing.name })}
          body={t('reviewChecklists.removeBody')}
          action={t('reviewChecklists.remove')}
          danger
          pending={save.isPending}
          onClose={() => setRemoving(null)}
          onConfirm={() =>
            saveItems(items.filter((x) => x.code !== removing.code))
          }
        />
      )}
      {publishing && shown && (
        <ConfirmDialog
          title={t('reviewChecklists.publishTitle', {
            version: shown.versionNo,
          })}
          body={t('reviewChecklists.publishBody')}
          action={t('reviewChecklists.publish')}
          pending={publish.isPending}
          onClose={() => setPublishing(false)}
          onConfirm={() =>
            publish.mutate(shown.id, {
              onSuccess: () => setToast(t('reviewChecklists.published')),
              onError: fail,
              onSettled: () => setPublishing(false),
            })
          }
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </AdminLayout>
  )
}

function ConfirmDialog({
  title,
  body,
  action,
  danger = false,
  pending,
  onClose,
  onConfirm,
}: {
  title: string
  body: string
  action: string
  danger?: boolean
  pending: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation('common')
  return (
    <Modal
      title={title}
      description={body}
      onClose={onClose}
      preventClose={pending}
      footer={
        <>
          <button
            type="button"
            autoFocus
            disabled={pending}
            onClick={onClose}
            className="btn btn-press btn-secondary"
          >
            {t('actions.cancel')}
          </button>
          <button
            type="button"
            disabled={pending}
            aria-busy={pending}
            onClick={onConfirm}
            className={`btn btn-press ${danger ? 'btn-danger' : 'btn-primary'}`}
          >
            {pending && (
              <LoaderCircle
                size={16}
                className="animate-spin"
                aria-hidden="true"
              />
            )}
            {action}
          </button>
        </>
      }
    />
  )
}
