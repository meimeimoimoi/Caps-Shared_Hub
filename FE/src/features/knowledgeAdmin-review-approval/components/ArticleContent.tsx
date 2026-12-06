import { Check, TriangleAlert } from 'lucide-react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { cn } from '@/lib/utils'
import { UNIT_STATUS } from '../constants'
import type { ReviewArticle } from '../types'

interface ArticleContentProps {
  article: ReviewArticle
  /** Render editable text for each unit. */
  editing?: boolean
  edits?: Record<string, string>
  onEdit?: (unitId: string, text: string) => void
  /** Omit for read-only content without review actions. */
  onMarkReviewed?: (unitId: string) => void
}

/** Article text, units and their review status. */
export function ArticleContent({
  article,
  editing = false,
  edits = {},
  onEdit,
  onMarkReviewed,
}: ArticleContentProps) {
  return (
    <div className="space-y-5">
      {/* A one-line article has no clauses: the parser keeps its whole text in the title */}
      {article.units.length === 0 && (
        <p className="text-base">{article.title}</p>
      )}
      {article.units.map((u) => (
        <div
          key={u.id}
          className={cn(
            onMarkReviewed
              ? 'border-border-subtle rounded-control border p-4'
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
              className="text-xs"
            />
          </div>
          {editing ? (
            <textarea
              aria-label={`Nội dung ${u.label}`}
              rows={u.heading ? 2 : 3}
              value={edits[u.id] ?? u.text}
              onChange={(e) => onEdit?.(u.id, e.target.value)}
              className="border-border-subtle rounded-control bg-paper focus:border-accent focus-visible:ring-accent/20 mt-3 w-full resize-y border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none"
            />
          ) : (
            <p
              className={cn(
                'mt-3 leading-relaxed break-words',
                u.heading ? 'text-fg-strong text-lg font-semibold' : 'text-base'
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
