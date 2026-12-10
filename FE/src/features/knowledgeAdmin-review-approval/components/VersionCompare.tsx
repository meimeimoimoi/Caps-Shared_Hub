import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { DOCUMENT_STATUS, type StatusMeta } from '@/lib/constants'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { CHANGE_LABEL } from '../constants'
import type { ArticleChange, Clause } from '../types'

interface VersionCompareProps {
  changes: ArticleChange[]
  prevVersion: number
  version: number
}

function ClauseLine({ c }: { c: Clause }) {
  if (c.change === 'removed')
    return (
      <p>
        <span className="text-danger text-caption mr-2 font-semibold">Bỏ</span>
        <del className="text-fg-muted">{c.text}</del>
      </p>
    )
  if (c.change === 'added')
    return (
      <p className="bg-success-soft/50 rounded-control px-3 py-2">
        <span className="text-success text-caption mr-2 font-semibold">
          Thêm
        </span>
        <ins className="text-revised">{c.text}</ins>
      </p>
    )
  return <p>{c.text}</p>
}

function VersionCard(props: {
  title: string
  status: StatusMeta
  heading: string
  clauses: Clause[] | null
  missing: string
}) {
  return (
    <section className="paper min-w-0 overflow-hidden shadow-none">
      <div className="border-border-subtle bg-sunken/50 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <h3 className="text-fg-strong text-sm font-semibold">{props.title}</h3>
        <StatusBadge status={props.status} />
      </div>
      <div className="space-y-4 p-5 leading-relaxed break-words md:p-6">
        {props.clauses ? (
          <>
            <p className="text-fg-strong font-semibold">{props.heading}</p>
            {props.clauses.map((c, i) => (
              <ClauseLine key={i} c={c} />
            ))}
          </>
        ) : (
          <p className="text-fg-muted">{props.missing}</p>
        )}
      </div>
    </section>
  )
}

/** Select a changed article to compare both versions side by side. */
export function VersionCompare({
  changes,
  prevVersion,
  version,
}: VersionCompareProps) {
  const [article, setArticle] = useState(changes[0]?.article)
  const current = changes.find((c) => c.article === article)

  const list: ReactNode = (
    <nav aria-label="Điều có thay đổi" className="min-w-0 md:sticky md:top-20">
      <p className="text-fg-strong mb-3 text-sm font-semibold">
        Điều có thay đổi
      </p>
      <ul className="space-y-1">
        {changes.map((c) => (
          <li key={c.article}>
            <button
              type="button"
              aria-current={c.article === article ? 'true' : undefined}
              onClick={() => setArticle(c.article)}
              className={cn(
                'rounded-control focus-visible:outline-accent flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2',
                c.article === article
                  ? 'bg-accent-soft text-fg-strong font-semibold'
                  : 'hover:bg-sunken'
              )}
            >
              Điều {c.article}
              <span className="text-fg-muted text-caption font-normal">
                {CHANGE_LABEL[c.kind]}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )

  if (changes.length === 0) {
    return <EmptyState title="Không có điều khoản thay đổi" />
  }

  return (
    <div className="grid items-start gap-4 md:grid-cols-[180px_minmax(0,1fr)] md:gap-6">
      {list}
      {current && (
        <div className="grid min-w-0 gap-4 xl:grid-cols-2">
          <VersionCard
            title={`Phiên bản ${prevVersion} · đang dùng`}
            status={DOCUMENT_STATUS.INDEXED}
            heading={current.heading}
            clauses={current.before}
            missing={`Điều này chưa có ở phiên bản ${prevVersion}.`}
          />
          <VersionCard
            title={`Phiên bản ${version} · bản mới thu thập`}
            status={DOCUMENT_STATUS.PENDING_REVIEW}
            heading={current.heading}
            clauses={current.after}
            missing={`Điều này đã bỏ ở phiên bản ${version}.`}
          />
        </div>
      )}
    </div>
  )
}
