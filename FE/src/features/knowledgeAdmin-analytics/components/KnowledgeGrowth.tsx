import { useFormatters } from '@/hooks/useFormatters'
import { DeltaTile } from '@/features/admin-analytics/components/DeltaTile'
import { StackedColumnChart } from '@/features/admin-analytics/components/StackedColumnChart'
import type { KnowledgeStatPeriod } from '../types'

const TABLE = {
  tableLabel: 'Xem dạng bảng',
  periodLabel: 'Tháng',
  totalLabel: 'Tổng',
}

/** Compare closed months while retaining charts for all available reporting periods. */
export function KnowledgeGrowth({
  months,
  stale = false,
}: {
  months: KnowledgeStatPeriod[]
  stale?: boolean
}) {
  const f = useFormatters()
  const label = (p: KnowledgeStatPeriod) =>
    f.dateOnly(p.start, { month: 'numeric', year: 'numeric' }) +
    (p.partial ? ' (đến nay)' : '')
  // Short axis ticks keep the year in the tooltip and accessible data table.
  const tick = (p: KnowledgeStatPeriod) =>
    `T${f.dateOnly(p.start, { month: 'numeric' })}`
  // Partial months must not be compared with completed months.
  const closed = months.filter((p) => !p.partial)
  const cur = closed.at(-1)
  const prev = closed.at(-2)
  if (!months.length)
    return (
      <p className="paper text-fg-muted mt-4 px-5 py-8 text-sm">
        Chưa có số liệu tăng trưởng. Biểu đồ sẽ xuất hiện khi có dữ liệu theo
        tháng.
      </p>
    )

  const versus = prev
    ? `so với ${f.dateOnly(prev.start, { month: 'numeric', year: 'numeric' })}`
    : ''
  const percent = (ratio: number) =>
    f.number(ratio, {
      style: 'percent',
      signDisplay: 'exceptZero',
      maximumFractionDigits: 1,
    })
  const collected = (p: KnowledgeStatPeriod) => p.crawled + p.uploaded

  return (
    <>
      {cur && prev ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {[
            { label: 'Văn bản thu thập', get: collected },
            {
              label: 'Văn bản mới vào kho',
              get: (p: KnowledgeStatPeriod) => p.newDocuments,
            },
            {
              label: 'Phiên bản cập nhật',
              get: (p: KnowledgeStatPeriod) => p.newVersions,
            },
          ].map((tile) => (
            <DeltaTile
              key={tile.label}
              label={tile.label}
              value={f.number(tile.get(cur))}
              current={tile.get(cur)}
              previous={tile.get(prev)}
              versus={versus}
              formatPercent={percent}
            />
          ))}
        </div>
      ) : (
        <p className="paper text-fg-muted mt-4 px-5 py-4 text-sm">
          Chưa đủ hai tháng đã chốt để so sánh tăng giảm. Biểu đồ bên dưới vẫn
          hiển thị các tháng đã có dữ liệu.
        </p>
      )}

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <div className="paper min-w-0 p-5">
          <StackedColumnChart
            stale={stale}
            title="Văn bản thu thập theo nguồn"
            series={[
              { name: 'Thu thập tự động', color: 'var(--ui-series-1)' },
              { name: 'Tải lên thủ công', color: 'var(--ui-series-2)' },
            ]}
            columns={months.map((p) => ({
              label: label(p),
              tick: tick(p),
              values: [p.crawled, p.uploaded],
            }))}
            format={(v) => f.number(v)}
            {...TABLE}
          />
        </div>
        <div className="paper min-w-0 p-5">
          <StackedColumnChart
            stale={stale}
            title="Văn bản được duyệt vào kho"
            series={[
              { name: 'Văn bản mới', color: 'var(--ui-series-1)' },
              { name: 'Phiên bản mới', color: 'var(--ui-series-2)' },
            ]}
            columns={months.map((p) => ({
              label: label(p),
              tick: tick(p),
              values: [p.newDocuments, p.newVersions],
            }))}
            format={(v) => f.number(v)}
            {...TABLE}
          />
        </div>
      </div>
    </>
  )
}
