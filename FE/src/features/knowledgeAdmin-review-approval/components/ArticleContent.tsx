import { Check, TriangleAlert } from 'lucide-react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { cn } from '@/lib/utils'
import { UNIT_STATUS } from '../constants'
import type { ReviewArticle } from '../types'

interface ArticleContentProps {
  article: ReviewArticle
  /** Render editable text for each unit. */
  editing?: boolean
  disabled?: boolean
  edits?: Record<string, string>
  onEdit?: (unitId: string, text: string) => void
  /** Omit for read-only content without review actions. */
  onMarkReviewed?: (unitId: string) => void
}

/** Article text, units and their review status. */
export function ArticleContent({
  article,
  editing = false,
  disabled = false,
  edits = {},
  onEdit,
  onMarkReviewed,
}: ArticleContentProps) {
  return (
    <div
      className={onMarkReviewed ? 'divide-border-subtle divide-y' : 'space-y-4'}
    >
      {/* A one-line article has no clauses: the parser keeps its whole text in the title */}
      {article.units.length === 0 && (
        <p className="text-base">{article.title}</p>
      )}
      {article.units.map((u) => (
        <div
          key={u.id}
          className={cn(
            onMarkReviewed
              ? 'py-5 first:pt-3 last:pb-0'
              : u.status === 'AUTO'
                ? 'para-ai'
                : u.status === 'WARNING'
                  ? 'para-check'
                  : undefined
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-fg-strong font-semibold">{u.label}</span>
            <StatusBadge
              status={{
                label: UNIT_STATUS[u.status].short,
                tone:
                  u.status === 'REVIEWED'
                    ? 'success'
                    : u.status === 'WARNING'
                      ? 'warning'
                      : 'info',
              }}
              showIndicator={u.status !== 'REVIEWED'}
              className="text-xs"
            />
          </div>
          {editing ? (
            <textarea
              aria-label={`Nội dung ${u.label}`}
              rows={2}
              disabled={disabled}
              value={edits[u.id] ?? u.text}
              onChange={(e) => onEdit?.(u.id, e.target.value)}
              className="border-border bg-sunken/40 focus:border-accent focus:bg-paper focus-visible:ring-accent/15 mt-3 block [field-sizing:content] min-h-24 w-full resize-y rounded-lg border px-4 py-3 text-sm leading-relaxed transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
            />
          ) : (
            <p
              className={cn(
                'mt-2 max-w-prose leading-[1.85] break-words',
                u.heading ? 'text-fg-strong text-base font-semibold' : 'text-sm'
              )}
            >
              {u.text}
            </p>
          )}
          {u.warning && (
            <p className="text-warning mt-2 flex gap-1.5 text-sm">
              <TriangleAlert
                size={14}
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              {u.warning}
            </p>
          )}
          {!editing && onMarkReviewed && u.status !== 'REVIEWED' && (
            <button
              type="button"
              onClick={() => onMarkReviewed(u.id)}
              className="text-accent-text hover:bg-accent/10 focus-visible:outline-accent rounded-control mt-3 inline-flex min-h-11 items-center gap-1.5 px-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Check size={15} aria-hidden="true" />
              {u.status === 'WARNING'
                ? 'Đã kiểm tra, khớp bản gốc'
                : 'Đánh dấu đã rà soát'}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
