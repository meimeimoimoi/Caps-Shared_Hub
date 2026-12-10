import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { RELATION_LABEL } from '../constants'
import type { AmendmentNode } from '../types'

/* Amendment family tree: the original source first, each source indented under the one it changes */
export function AmendmentTree({
  node,
  currentId,
}: {
  node: AmendmentNode
  currentId: string
}) {
  const current = node.id === currentId
  return (
    <li>
      <div
        className={cn(
          'rounded-lg border p-4',
          current
            ? 'border-accent/20 bg-accent-soft/50'
            : 'border-border-subtle bg-sunken/50'
        )}
      >
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-fg-muted">{node.docType}</span>
          {current && (
            <span className="bg-accent-soft text-accent-text rounded px-2 py-0.5 font-medium">
              Đang xem
            </span>
          )}
          {node.relationType && (
            <span className="bg-paper text-fg-muted rounded px-2 py-0.5">
              {RELATION_LABEL[node.relationType] ?? node.relationType}
            </span>
          )}
        </div>
        <Link
          to={`/knowledge/legal-sources/${node.id}`}
          aria-current={current ? 'page' : undefined}
          className="text-fg-strong focus-visible:outline-accent num rounded text-sm font-semibold break-words underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {node.documentNumber}
        </Link>
        <p className="text-fg mt-1 text-sm leading-relaxed break-words">
          {node.title}
        </p>
      </div>
      {node.children.length > 0 && (
        <ul className="border-border-subtle mt-3 ml-2 space-y-3 border-l pl-3 sm:ml-4 sm:pl-5">
          {node.children.map((child) => (
            <AmendmentTree key={child.id} node={child} currentId={currentId} />
          ))}
        </ul>
      )}
    </li>
  )
}
