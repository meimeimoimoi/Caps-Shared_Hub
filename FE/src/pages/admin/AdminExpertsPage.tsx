import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useCallback, useState } from 'react'
import { Search, FilterX, RefreshCw, ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SERVICE_STATUS } from '@/lib/constants'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { TablePager } from '@/components/ui/navigation/table-pager'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { formatVnd } from '@/lib/format-money'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { useExperts, ALL } from '../../features/expert-vetting/hooks/useExperts'
import { ExpertDrawer } from '../../features/expert-vetting/components/ExpertDrawer'
import type { Expert } from '../../features/expert-vetting/types'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { EmptyState } from '@/components/ui/feedback/empty-state'

// Match the full-width knowledge administration filters.
const filterCls = 'w-full sm:w-56 [&>span]:sr-only'
const filterTriggerCls = 'border-border-subtle'

export default function AdminExpertsPage() {
  const nav = useAdminNav()
  const experts = useExperts()
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const { paged } = experts
  const { t } = useTranslation(['admin', 'common'])
  const filtered =
    !!experts.query || experts.status !== ALL || experts.field !== ALL
  const clearFilters = () => {
    experts.setQuery('')
    experts.setStatus(ALL)
    experts.setField(ALL)
  }

  const statusOptions = [
    { value: ALL, label: t('admin:experts.allStatuses') },
    ...(Object.keys(SERVICE_STATUS) as Expert['serviceStatus'][]).map(
      (key) => ({
        value: key,
        label: t(`admin:serviceStatus.${key}.label`),
      })
    ),
  ]
  const fieldOptions = [
    { value: ALL, label: t('admin:experts.allFields') },
    ...experts.fields.map((f) => ({ value: f, label: f })),
  ]

  return (
    <AdminLayout
      {...nav}
      section="experts"
      breadcrumb={t('admin:navigation.manageExperts')}
      pendingCount={nav.pendingCount}
    >
      <PageHeader
        title={t('admin:experts.title')}
        help={t('admin:experts.description')}
        helpLabel={t('admin:experts.helpLabel')}
        actions={
          <button
            type="button"
            onClick={() => void experts.refetch()}
            disabled={experts.isFetching}
            className="btn btn-press btn-primary"
          >
            <RefreshCw
              size={16}
              className={experts.isFetching ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            {t('admin:listUi.refresh')}
          </button>
        }
      />

      <div className="mt-6 mb-5 flex flex-wrap items-center gap-3">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">{t('admin:listUi.searchExpert')}</span>
          <Search
            size={18}
            aria-hidden="true"
            className="text-fg-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          />
          <input
            type="search"
            value={experts.query}
            onChange={(event) => experts.setQuery(event.target.value)}
            placeholder={t('admin:listUi.searchExpert')}
            className="ui-search-input ui-list-search bg-paper border-border-subtle focus:border-fg-muted rounded-control h-11 w-full border pr-3 pl-10 text-sm outline-none"
          />
        </label>
        <CustomSelect
          label={t('admin:experts.serviceStatus')}
          value={experts.status}
          options={statusOptions}
          onChange={(value) =>
            experts.setStatus(value as Expert['serviceStatus'] | typeof ALL)
          }
          floating
          className={filterCls}
          triggerClassName={filterTriggerCls}
        />
        <CustomSelect
          label={t('admin:experts.field')}
          value={experts.field}
          options={fieldOptions}
          onChange={experts.setField}
          floating
          className={filterCls}
          triggerClassName={filterTriggerCls}
          menuClassName="min-w-64"
        />
        {filtered && (
          <button
            type="button"
            onClick={clearFilters}
            aria-label={t('admin:listUi.clear')}
            title={t('admin:listUi.clear')}
            className="text-fg-muted hover:text-accent-text hover:bg-accent-soft grid size-11 shrink-0 place-items-center rounded-lg"
          >
            <FilterX size={19} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        className="mb-3 flex flex-wrap items-center gap-3 text-sm"
        role="status"
      >
        {experts.isFetching ? (
          <span className="text-fg-muted inline-flex items-center gap-2">
            <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
            {t('admin:listUi.updating')}
          </span>
        ) : (
          !experts.error && (
            <span className="text-fg-muted">
              {t('admin:experts.expertCount', { count: paged.total })}
            </span>
          )
        )}
        {experts.error && paged.rows.length > 0 && (
          <span className="text-warning">{t('admin:listUi.stale')}</span>
        )}
      </div>
      <section className="paper overflow-x-auto">
        <table className="w-full min-w-200 text-sm">
          <caption className="sr-only">{t('admin:experts.title')}</caption>
          <thead className="bg-sunken text-fg-muted text-left [&_th]:!text-center [&_th>button]:!justify-center [&_th>button]:!text-center">
            <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
              <SortableTh
                column="name"
                sort={experts.sort}
                onSort={experts.onSort}
              >
                {t('admin:experts.table.expert')}
              </SortableTh>
              <SortableTh
                column="service"
                sort={experts.sort}
                onSort={experts.onSort}
              >
                {t('admin:experts.table.service')}
              </SortableTh>
              <th scope="col">{t('admin:experts.table.serviceStatus')}</th>
              <SortableTh
                className="text-right"
                column="fee"
                sort={experts.sort}
                onSort={experts.onSort}
              >
                {t('admin:experts.table.reviewFee')}
              </SortableTh>
              <SortableTh
                className="text-right"
                column="activeCases"
                sort={experts.sort}
                onSort={experts.onSort}
              >
                {t('admin:experts.table.activeCases')}
              </SortableTh>
              <th scope="col" className="bg-sunken sticky right-0 text-right">
                {t('admin:listUi.actions')}
              </th>
            </tr>
          </thead>
          <tbody>
            {paged.rows.map((e) => {
              const load =
                e.capacity > 0 ? Math.min(1, e.activeCases / e.capacity) : 0
              return (
                <tr
                  key={e.id}
                  // The whole row opens the drawer; the name button keeps keyboard access.
                  onClick={(event) => {
                    if (
                      event.defaultPrevented ||
                      event.button !== 0 ||
                      event.ctrlKey ||
                      event.metaKey ||
                      event.shiftKey ||
                      event.altKey
                    )
                      return
                    if (
                      event.target instanceof Element &&
                      event.target.closest(
                        'button, a, summary, input, [role="button"]'
                      )
                    )
                      return
                    if (window.getSelection()?.toString()) return
                    experts.select(e.id)
                  }}
                  className={cn(
                    'border-border-subtle bg-paper group cursor-pointer border-b transition-colors last:border-b-0 [&>td]:px-4 [&>td]:py-4',
                    !experts.selected &&
                      'hover:bg-sunken focus-within:bg-sunken'
                  )}
                >
                  <td>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        experts.select(e.id)
                      }}
                      className="text-fg-strong hover:text-accent-text focus-visible:outline-accent-text text-left font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      {e.name}
                    </button>
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <span
                        className="bg-info-soft text-info inline-block max-w-60 truncate rounded-md px-2 py-1 text-sm font-medium"
                        title={e.serviceName ?? undefined}
                      >
                        {e.serviceName ?? '—'}
                      </span>
                      {e.fields.length > 0 && (
                        <HelpTip label={t('admin:experts.table.field')}>
                          {e.fields.join(', ')}
                        </HelpTip>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap">
                    <StatusBadge
                      showIndicator={false}
                      status={{
                        tone:
                          e.serviceStatus === 'ACTIVE'
                            ? 'success'
                            : SERVICE_STATUS[e.serviceStatus].tone,
                        label: t(
                          `admin:serviceStatus.${e.serviceStatus}.label`
                        ),
                      }}
                    />
                  </td>
                  <td className="num text-fg-strong text-right whitespace-nowrap">
                    {e.fee === null ? '—' : formatVnd(e.fee)}
                  </td>
                  <td className="text-right">
                    <StatusBadge
                      showIndicator={false}
                      className="num font-medium"
                      status={{
                        label: `${e.activeCases}/${e.capacity}`,
                        tone:
                          e.capacity <= 0 || e.activeCases === 0
                            ? 'neutral'
                            : load >= 1
                              ? 'warning'
                              : 'success',
                      }}
                    />
                  </td>
                  <td
                    className={cn(
                      'bg-paper sticky right-0 text-right transition-colors',
                      !experts.selected &&
                        'group-hover:bg-sunken group-focus-within:bg-sunken'
                    )}
                  >
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation()
                        experts.select(e.id)
                      }}
                      aria-label={`${t('admin:listUi.details')}: ${e.name}`}
                      className="text-accent-text hover:bg-accent-soft inline-flex min-h-11 items-center gap-2 rounded-lg px-3 font-semibold whitespace-nowrap"
                    >
                      {t('admin:listUi.details')}
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              )
            })}
            {experts.isLoading && <SkeletonRows cols={6} />}
            {!experts.isLoading && paged.rows.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="text-fg-muted px-4 py-10 text-center"
                >
                  {experts.error ? (
                    <LoadError
                      error={experts.error}
                      className="[&_.btn-secondary]:bg-accent [&_.btn-secondary]:text-on-accent [&_.btn-secondary]:border-transparent"
                    />
                  ) : (
                    <EmptyState
                      title={t('admin:experts.noResults')}
                      actions={
                        filtered ? (
                          <button
                            type="button"
                            onClick={clearFilters}
                            className="btn btn-primary btn-press"
                          >
                            {t('admin:listUi.clear')}
                          </button>
                        ) : undefined
                      }
                    />
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <TablePager
          paged={paged}
          onPrev={experts.prev}
          onNext={experts.next}
          onPageChange={experts.setPage}
          onPageSizeChange={experts.setPageSize}
        />
      </section>

      {experts.selected && (
        <ExpertDrawer
          key={`${experts.selected.id}-${experts.selected.serviceStatus}`}
          expert={experts.selected}
          onClose={() => experts.select(null)}
          onSetServiceStatus={(status, note) =>
            experts
              .setServiceStatus(experts.selected!.id, status, note)
              .then(() =>
                setToast(
                  status === 'SUSPENDED'
                    ? t('admin:experts.toast.suspended')
                    : t('admin:experts.toast.reinstated')
                )
              )
              .catch(() =>
                setToast(errorToast(t('common:states.actionFailed')))
              )
          }
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </AdminLayout>
  )
}
