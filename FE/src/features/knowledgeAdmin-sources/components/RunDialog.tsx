import { useState } from 'react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import type { CollectionSource, RunInput } from '../types'

const inputCls =
  'border-border-control rounded-control shadow-control bg-paper h-control w-24 border px-3 text-base font-normal'

// Ingestion accepts 1..50 newest documents per document type (TriggerCrawlRequest)
const MIN_TOP = 1
const MAX_TOP = 50

/* Picks the sources and how many documents a manual crawl takes before it starts */
export function RunDialog({
  sources,
  searchCount,
  onRun,
  onClose,
}: {
  sources: CollectionSource[]
  /** Searches of the saved keyword set; undefined while it loads or when it cannot be read */
  searchCount?: number
  onRun: (input: RunInput) => Promise<void>
  onClose: () => void
}) {
  const active = sources.filter((s) => s.status === 'ACTIVE')
  const [picked, setPicked] = useState<string[]>(active.map((s) => s.id))
  const [scope, setScope] = useState<'top' | 'all' | 'keywords'>('top')
  const all = scope !== 'top'
  const [topN, setTopN] = useState('3')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const top = Number(topN)
  const topError =
    !all && !(Number.isInteger(top) && top >= MIN_TOP && top <= MAX_TOP)
      ? `Nhập số nguyên từ ${MIN_TOP} đến ${MAX_TOP}.`
      : undefined
  const sourceError = picked.length ? undefined : 'Chọn ít nhất một nguồn.'

  return (
    <Modal
      title="Chạy thu thập"
      onClose={onClose}
      preventClose={busy}
      onSubmit={() => {
        setTried(true)
        if (topError || sourceError) return
        setBusy(true)
        setError(null)
        onRun({
          sources: picked,
          ...(scope === 'keywords'
            ? { keywordSet: true }
            : scope === 'all'
              ? { all: true }
              : { topN: top }),
        })
          .then(onClose)
          .catch((e: Error) => setError(e.message))
          .finally(() => setBusy(false))
      }}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="btn btn-press btn-secondary"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={busy}
            className="btn btn-press btn-primary"
          >
            {busy ? 'Đang bắt đầu…' : 'Chạy thu thập'}
          </button>
        </>
      }
    >
      <div className="mt-4 space-y-5 text-sm">
        <fieldset>
          <legend className="font-semibold">Nguồn</legend>
          <div className="mt-2 space-y-2">
            {active.map((s) => (
              <label
                key={s.id}
                className="flex cursor-pointer items-start gap-2"
              >
                <input
                  type="checkbox"
                  checked={picked.includes(s.id)}
                  onChange={(e) =>
                    setPicked((p) =>
                      e.target.checked
                        ? [...p, s.id]
                        : p.filter((id) => id !== s.id)
                    )
                  }
                  className="accent-ink mt-0.5 size-4"
                />
                <span>
                  {s.name}
                  <span className="text-fg-muted block">{s.url}</span>
                </span>
              </label>
            ))}
          </div>
          {tried && sourceError && (
            <p role="alert" className="text-danger text-caption mt-1.5">
              {sourceError}
            </p>
          )}
        </fieldset>

        <fieldset>
          <legend className="sr-only">Số văn bản</legend>
          <div className="flex items-center gap-1.5 font-semibold">
            <span aria-hidden="true">Số văn bản</span>
            <HelpTip label="Giải thích: Số văn bản">
              Hai lựa chọn đầu tìm một từ khoá "thuế thu nhập doanh nghiệp",
              tính riêng cho mỗi loại (Luật, Nghị định, Thông tư, Quyết định),
              chưa kể văn bản liên quan. Bộ từ khoá đầy đủ tìm hết kết quả của
              mọi từ khoá và số hiệu trong Bộ từ khoá, bỏ qua văn bản đã cào
              trước đó; rất lâu, dùng cho lần nạp đầu.
            </HelpTip>
          </div>
          <div className="mt-2 space-y-2">
            <div className="flex items-center gap-2">
              <input
                id="run-scope-top"
                type="radio"
                name="run-scope"
                checked={scope === 'top'}
                onChange={() => setScope('top')}
                className="accent-ink size-4"
              />
              <label htmlFor="run-scope-top" className="cursor-pointer">
                Mới nhất, mỗi loại
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={MIN_TOP}
                max={MAX_TOP}
                value={topN}
                disabled={all}
                aria-label="Số văn bản mới nhất mỗi loại"
                aria-invalid={tried && !!topError}
                onChange={(e) => setTopN(e.target.value)}
                className={inputCls}
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="run-scope"
                checked={scope === 'all'}
                onChange={() => setScope('all')}
                className="accent-ink size-4"
              />
              Toàn bộ kết quả
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="run-scope"
                checked={scope === 'keywords'}
                disabled={!searchCount}
                onChange={() => setScope('keywords')}
                className="accent-ink size-4"
              />
              <span>
                Bộ từ khoá đầy đủ
                {searchCount ? (
                  <span className="num"> ({searchCount} lượt tìm)</span>
                ) : null}
              </span>
            </label>
          </div>
          {tried && topError && (
            <p role="alert" className="text-danger text-caption mt-1.5">
              {topError}
            </p>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
