import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { FilterX, ListFilter, RefreshCw, Search } from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { QualificationsTable } from '../../features/expert-vetting/components/QualificationsTable'
import {
  tabsOf,
  useQualificationQueue,
} from '../../features/expert-vetting/hooks/useQualificationQueue'
import type { QualificationScope } from '../../features/expert-vetting/types'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { EmptyState } from '@/components/ui/feedback/empty-state'

/** Gate 2 queue for reviewers, or the final approval queue for System Admins */
export default function AdminQualificationsPage({
  scope = 'review',
}: {
  scope?: QualificationScope
}) {
  const nav = useAdminNav()
  const { t } = useTranslation(['admin', 'common'])
  const {
    tab,
    setTab,
    query,
    setQuery,
    countOf,
    paged,
    prev,
    next,
    setPage,
    setPageSize,
    sort,
    onSort,
    isLoading,
    isFetching,
    refetch,
    error,
  } = useQualificationQueue(scope)
  const review = scope === 'review'

  return (
    <AdminLayout
      {...nav}
      section={review ? 'competency' : 'approvals'}
      breadcrumb={
        review
          ? t('navigation.competencyReview')
          : t('navigation.finalApproval')
      }
      {...(review ? { search: query, onSearchChange: setQuery } : {})}
    >
      <PageHeader
        title={review ? t('qualifications.title') : t('finalApproval.title')}
        help={
          review
            ? t('qualifications.description')
            : t('finalApproval.description')
        }
        helpLabel={review ? undefined : t('finalApproval.helpLabel')}
        actions={
          !review ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isFetching}
              onClick={() => void refetch()}
              aria-busy={isFetching}
            >
              <RefreshCw
                size={17}
                className={isFetching ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              {t('listUi.refresh')}
            </button>
          ) : undefined
        }
      />

      {/* Status filter as one compact dropdown; the count of each status sits in its option */}
      <div
        className={
          review ? 'mt-8 mb-4' : 'mt-6 mb-5 flex flex-col gap-3 sm:flex-row'
        }
      >
        {!review && (
          <label className="border-border-control bg-paper focus-within:border-accent rounded-control flex min-h-11 min-w-0 shrink-0 flex-1 items-center gap-3 border px-4">
            <Search
              size={19}
              className="text-fg-muted shrink-0"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('finalApproval.ui.search')}
              placeholder={t('finalApproval.ui.search')}
              className="ui-search-input ui-list-search placeholder:text-fg-muted text-fg-strong w-full min-w-0 bg-transparent text-sm outline-none"
            />
          </label>
        )}
        <CustomSelect
          label={t('pendingExperts.filterAria')}
          value={tab}
          options={tabsOf(scope).map(({ key, showCount }) => ({
            value: key,
            label:
              review && showCount
                ? `${t(`qualifications.tabs.${key}`)} (${countOf(key)})`
                : t(`qualifications.tabs.${key}`),
          }))}
          onChange={setTab}
          triggerLeading={
            <ListFilter
              size={14}
              aria-hidden="true"
              className="text-text-muted"
            />
          }
          floating
          className={
            review
              ? 'inline-flex min-w-0 flex-col items-start text-xs [&>span]:sr-only'
              : 'w-full sm:w-72 [&>span]:sr-only'
          }
          size={review ? 'sm' : 'md'}
          triggerClassName={review ? 'w-auto' : '!h-11'}
        />
        {!review && (query || tab !== tabsOf(scope)[0].key) && (
          <button
            type="button"
            className="btn btn-secondary !px-3"
            aria-label={t('bankReview.ui.reset')}
            title={t('bankReview.ui.reset')}
            onClick={() => {
              setQuery('')
              setTab(tabsOf(scope)[0].key)
            }}
          >
            <FilterX size={18} />
          </button>
        )}
      </div>

      <QualificationsTable
        streamlined={!review}
        sort={sort}
        onSort={onSort}
        paged={paged}
        onPrev={prev}
        onNext={next}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        loading={isLoading}
        empty={
          error ? (
            <LoadError error={error} />
          ) : review ? undefined : (
            // Say which filter is empty and where earlier files are, instead of a bare "no files"
            <EmptyState
              title={
                query.trim()
                  ? t('finalApproval.emptySearch', { query: query.trim() })
                  : t('finalApproval.emptyQueue', {
                      status: t(`qualifications.tabs.${tab}`),
                    })
              }
              actions={
                <Link
                  to="/admin/experts/assignments"
                  className="btn btn-primary no-underline"
                >
                  {t('finalApproval.seeEarlier')}
                </Link>
              }
            />
          )
        }
        linkBase={review ? '/reviewer/gate-2' : '/admin/experts/approvals'}
      />
    </AdminLayout>
  )
}
