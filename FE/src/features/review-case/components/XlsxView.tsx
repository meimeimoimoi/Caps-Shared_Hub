import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LoaderCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { readXlsx, type XlsxSheet } from './xlsx'

// A ledger can run to thousands of rows; the rest come on request so the page stays quick
const PAGE_ROWS = 500

/** An Excel file as read-only tables, one tab per sheet. */
export function XlsxView({ blob, onFail }: { blob: Blob; onFail: () => void }) {
  const { t, i18n } = useTranslation('reviewCase')
  const [sheets, setSheets] = useState<XlsxSheet[]>()
  const [active, setActive] = useState(0)
  const [limit, setLimit] = useState(PAGE_ROWS)
  const fail = useRef(onFail)
  useEffect(() => {
    fail.current = onFail
  })
  useEffect(() => {
    let cancelled = false
    readXlsx(blob, i18n.language)
      .then((read) => !cancelled && setSheets(read))
      .catch(() => !cancelled && fail.current())
    return () => {
      cancelled = true
    }
  }, [blob, i18n.language])

  if (!sheets)
    return (
      <LoaderCircle
        size={24}
        aria-label={t('live.files.previewLoading')}
        className="text-fg-muted animate-spin"
      />
    )
  const sheet = sheets[active]
  const rest = (sheet?.rows.length ?? 0) - limit

  return (
    <div className="bg-paper flex h-full w-full flex-col">
      {sheets.length > 1 && (
        <div className="border-border flex shrink-0 gap-1 overflow-x-auto border-b p-2">
          {sheets.map((s, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === active}
              onClick={() => {
                setActive(i)
                setLimit(PAGE_ROWS)
              }}
              className={cn(
                'btn shrink-0',
                i === active ? 'btn-secondary' : 'btn-ghost'
              )}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      {sheet?.rows.length ? (
        // A new sheet starts from its top-left corner
        <div key={active} className="min-h-0 flex-1 overflow-auto">
          <table className="text-fg-strong [&_td]:border-border [&_th]:border-border border-separate border-spacing-0 text-sm [&_td]:border-r [&_td]:border-b [&_th]:border-r [&_th]:border-b">
            <thead>
              <tr>
                <td className="bg-sunken sticky top-0 left-0 z-[2]" />
                {sheet.columns.map((c) => (
                  <th
                    key={c}
                    scope="col"
                    className="bg-sunken text-fg-muted sticky top-0 z-[1] px-2 py-1 text-center font-medium"
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.slice(0, limit).map((row) => (
                <tr key={row.number}>
                  <th
                    scope="row"
                    className="bg-sunken text-fg-muted num sticky left-0 z-[1] px-2 py-1 text-right font-medium"
                  >
                    {row.number}
                  </th>
                  {row.cells.map((cell, i) => (
                    <td
                      key={i}
                      colSpan={cell.colSpan}
                      rowSpan={cell.rowSpan}
                      className={cn(
                        'px-2 py-1 align-top',
                        cell.numeric
                          ? 'num text-right whitespace-nowrap'
                          : 'max-w-96 whitespace-pre-wrap'
                      )}
                    >
                      {cell.text}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {rest > 0 && (
            <button
              type="button"
              onClick={() => setLimit(limit + PAGE_ROWS)}
              className="btn btn-secondary sticky left-2 m-2"
            >
              {t('live.files.moreRows', { count: rest })}
            </button>
          )}
        </div>
      ) : (
        <p className="text-fg-muted m-auto text-sm">
          {t('live.files.emptySheet')}
        </p>
      )}
    </div>
  )
}
