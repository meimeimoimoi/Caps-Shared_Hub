import {
  BadgeCheck,
  Check,
  Database,
  Inbox,
  ListChecks,
  ScanLine,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { PIPELINE, type PipelineStage, type QueueFilter } from '../constants'
import type { PipelineSummary } from '../types'

const ICON: Record<PipelineStage, LucideIcon> = {
  collect: Inbox,
  parse: ScanLine,
  review: ListChecks,
  index: Database,
  indexed: BadgeCheck,
}

interface PipelineStepsProps {
  summary?: PipelineSummary
  /** No pipeline stage is selected while viewing failed documents. */
  selected: QueueFilter
  onSelect: (stage: PipelineStage) => void
}

/** Counts match the documents in each stage; failures are included in indexing. */
function stat(stage: PipelineStage, s: PipelineSummary) {
  switch (stage) {
    case 'collect':
      // Equals every document the 'collect' table lists, so the tile matches the table.
      return {
        count:
          s.parsing +
          s.parseFailed +
          s.pending +
          s.indexing +
          s.indexFailed +
          s.indexed,
        note: `${s.collectedThisMonth} mới trong tháng ${new Date().getMonth() + 1}`,
      }
    case 'parse':
      return { count: s.parsing, note: 'Đang xử lý' }
    case 'review':
      return { count: s.pending, note: 'Cần bạn rà soát' }
    case 'index':
      return {
        count: s.indexing + s.indexFailed,
        note: `${s.indexing} đang chạy`,
        alert: s.indexFailed ? `${s.indexFailed} lỗi` : undefined,
      }
    case 'indexed':
      return { count: s.indexed, note: 'AI/RAG đang dùng' }
  }
}

/** Stage filters share a calm surface; selection stays distinct from status color. */
export function PipelineSteps({
  summary,
  selected,
  onSelect,
}: PipelineStepsProps) {
  return (
    <div
      role="group"
      aria-label="Lọc theo bước quy trình"
      className="paper grid grid-cols-1 gap-2 p-2 shadow-none sm:grid-cols-2 xl:grid-cols-5"
    >
      {PIPELINE.map(({ key, label }) => {
        const value = summary && stat(key, summary)
        const active = key === selected
        const Icon = ICON[key]
        const iconTone =
          key === 'review'
            ? 'text-warning bg-warning-soft'
            : key === 'indexed'
              ? 'text-success bg-success-soft'
              : key === 'parse' || key === 'index'
                ? 'text-info bg-info-soft'
                : 'text-fg-muted bg-sunken'
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            aria-busy={!summary}
            onClick={() => onSelect(key)}
            className={cn(
              'rounded-control focus-visible:outline-accent flex min-w-0 flex-col gap-3 border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none',
              active
                ? 'border-accent/30 bg-accent-soft/50'
                : 'hover:border-border-subtle hover:bg-sunken/60 border-transparent'
            )}
          >
            <span className="flex w-full items-center gap-2">
              <span
                className={cn(
                  'rounded-control inline-flex size-7 shrink-0 items-center justify-center',
                  iconTone
                )}
              >
                <Icon size={16} aria-hidden="true" />
              </span>
              <span
                className={cn(
                  'min-w-0 flex-1 text-sm font-medium',
                  active ? 'text-accent-text' : 'text-fg-strong'
                )}
              >
                {label}
              </span>
              {active && (
                <Check
                  size={15}
                  className="text-accent-text shrink-0"
                  aria-hidden="true"
                />
              )}
            </span>
            {value ? (
              <span className="num text-fg-strong text-2xl leading-none font-semibold">
                {value.count}
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="bg-border-subtle h-6 w-12 animate-pulse rounded motion-reduce:animate-none"
              />
            )}
            <span className="mt-auto flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <span className="text-fg-muted">{value?.note}</span>
              {value?.alert && (
                <span className="bg-danger-soft text-danger rounded-control inline-flex items-center gap-1 px-2 py-1 font-medium whitespace-nowrap">
                  <TriangleAlert size={12} aria-hidden="true" />
                  {value.alert}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
