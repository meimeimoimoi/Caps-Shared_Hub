import { Check, Minus, Play, Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { revealOnMount } from '@/lib/utils'
import type { CollectionSource, RunInput } from '../types'

const inputCls =
  'num bg-paper text-fg-strong h-11 min-w-0 w-16 border-x border-border-subtle text-center text-sm font-semibold outline-none focus-visible:bg-sunken disabled:opacity-50 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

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
  const id = useId()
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
      size="lg"
      bodyClassName="max-h-[calc(100dvh-9rem)] overscroll-contain"
      titleAddon={
        <HelpTip label="Về chạy thu thập">
          Chọn nguồn và phạm vi cần thu thập. Văn bản mới hoặc có thay đổi sẽ
          được đưa vào hàng đợi duyệt; văn bản không đổi được bỏ qua.
        </HelpTip>
      }
      onClose={onClose}
      preventClose={busy}
      noValidate
      onSubmit={() => {
        setTried(true)
        if (
          busy ||
          topError ||
          sourceError ||
          (scope === 'keywords' && !searchCount)
        )
          return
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
            disabled={
              busy ||
              active.length === 0 ||
              (scope === 'keywords' && !searchCount)
            }
            className="btn btn-press btn-primary"
          >
            <Play size={16} aria-hidden="true" />
            {busy ? 'Đang bắt đầu…' : 'Chạy thu thập'}
          </button>
        </>
      }
    >
      <fieldset disabled={busy} className="mt-6 min-w-0 space-y-6 text-sm">
        <fieldset
          aria-describedby={
            tried && sourceError ? `${id}-source-error` : undefined
          }
        >
          <legend className="text-fg-strong font-semibold">
            Nguồn thu thập{' '}
            <span className="text-fg-muted ml-2 font-normal">
              {picked.length} / {active.length} đã chọn
            </span>
          </legend>
          <div className="mt-3 grid gap-3">
            {active.map((source) => (
              <label
                key={source.id}
                className={`rounded-control flex cursor-pointer items-start gap-3 border p-4 transition-colors ${picked.includes(source.id) ? 'border-accent/30 bg-accent-soft/50' : 'border-border-subtle hover:bg-sunken/60'}`}
              >
                <input
                  type="checkbox"
                  checked={picked.includes(source.id)}
                  onChange={(event) =>
                    setPicked((current) =>
                      event.target.checked
                        ? [...current, source.id]
                        : current.filter((value) => value !== source.id)
                    )
                  }
                  className="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  className="border-fg-muted/40 bg-paper peer-checked:border-accent peer-checked:bg-accent peer-checked:text-on-accent peer-focus-visible:outline-fg-muted mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border text-transparent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2"
                >
                  <Check size={14} strokeWidth={3} />
                </span>
                <span className="min-w-0">
                  <span className="text-fg-strong block font-semibold">
                    {source.name}
                  </span>
                  {source.url && (
                    <span className="text-fg-muted mt-1 block break-all">
                      {source.url}
                    </span>
                  )}
                </span>
              </label>
            ))}
            {active.length === 0 && (
              <p className="text-fg-muted rounded-control border-border-subtle border p-4">
                Chưa có nguồn đang hoạt động để thu thập.
              </p>
            )}
          </div>
          {tried && sourceError && (
            <p
              id={`${id}-source-error`}
              role="alert"
              className="text-danger mt-2"
            >
              {sourceError}
            </p>
          )}
        </fieldset>

        <fieldset>
          <legend className="sr-only">Phạm vi thu thập</legend>
          <div className="flex items-center gap-2">
            <span className="text-fg-strong font-semibold">
              Phạm vi thu thập
            </span>
            <HelpTip label="Về các chế độ thu thập">
              Hai chế độ đầu tìm theo từ khóa “thuế thu nhập doanh nghiệp” cho
              từng loại văn bản, chưa kể văn bản liên quan. Bộ từ khóa đầy đủ
              tìm mọi từ khóa và số hiệu đã lưu, bỏ qua văn bản đã thu thập; phù
              hợp cho lần nạp đầu và có thể mất nhiều thời gian.
            </HelpTip>
          </div>
          <div className="mt-3 space-y-3">
            {(
              [
                { value: 'top', label: 'Văn bản mới nhất theo từng loại' },
                { value: 'all', label: 'Toàn bộ kết quả' },
                { value: 'keywords', label: 'Bộ từ khóa đầy đủ' },
              ] as const
            ).map((option) => (
              <div
                key={option.value}
                className={`rounded-control overflow-hidden border ${scope === option.value ? 'border-accent/30 bg-accent-soft/50' : 'border-border-subtle'}`}
              >
                <label
                  className={`flex min-h-14 items-center gap-3 p-4 ${option.value === 'keywords' && !searchCount ? 'cursor-not-allowed opacity-50' : 'hover:bg-sunken/40 cursor-pointer'}`}
                >
                  <input
                    type="radio"
                    name={`${id}-scope`}
                    checked={scope === option.value}
                    disabled={option.value === 'keywords' && !searchCount}
                    onChange={() => setScope(option.value)}
                    className="peer sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className="border-fg-muted/40 bg-paper peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-fg-muted flex size-5 shrink-0 items-center justify-center rounded-full border peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2"
                  >
                    <span
                      className={`size-2 rounded-full ${scope === option.value ? 'bg-on-accent' : 'bg-transparent'}`}
                    />
                  </span>
                  <span className="text-fg-strong min-w-0 flex-1 font-medium">
                    {option.label}
                  </span>
                  {option.value === 'keywords' && (
                    <span className="text-fg-muted num shrink-0 text-xs">
                      {searchCount
                        ? `${searchCount} lượt tìm`
                        : 'Chưa có bộ từ khóa'}
                    </span>
                  )}
                </label>
                {option.value === 'top' && scope === 'top' && (
                  <div className="border-border-subtle flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
                    <label htmlFor={`${id}-top`} className="text-fg-muted">
                      Số văn bản mỗi loại <span className="num">(1–50)</span>
                    </label>
                    <div className="border-border-subtle rounded-control bg-paper inline-flex overflow-hidden border">
                      <button
                        type="button"
                        disabled={!Number.isFinite(top) || top <= MIN_TOP}
                        aria-label="Giảm số văn bản"
                        onClick={() =>
                          setTopN(String(Math.max(MIN_TOP, top - 1)))
                        }
                        className="hover:bg-sunken focus-visible:bg-sunken inline-flex size-11 items-center justify-center focus-visible:outline-none disabled:opacity-35"
                      >
                        <Minus size={16} aria-hidden="true" />
                      </button>
                      <input
                        id={`${id}-top`}
                        type="number"
                        inputMode="numeric"
                        min={MIN_TOP}
                        max={MAX_TOP}
                        value={topN}
                        aria-invalid={tried && !!topError}
                        aria-describedby={
                          tried && topError ? `${id}-top-error` : undefined
                        }
                        onChange={(event) => setTopN(event.target.value)}
                        className={inputCls}
                      />
                      <button
                        type="button"
                        disabled={!Number.isFinite(top) || top >= MAX_TOP}
                        aria-label="Tăng số văn bản"
                        onClick={() =>
                          setTopN(String(Math.min(MAX_TOP, top + 1)))
                        }
                        className="hover:bg-sunken focus-visible:bg-sunken inline-flex size-11 items-center justify-center focus-visible:outline-none disabled:opacity-35"
                      >
                        <Plus size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          {tried && topError && (
            <p
              ref={revealOnMount}
              id={`${id}-top-error`}
              role="alert"
              className="text-danger mt-2"
            >
              {topError}
            </p>
          )}
        </fieldset>
        {error && (
          <p
            ref={revealOnMount}
            role="alert"
            className="text-danger bg-danger-soft rounded-control p-3"
          >
            {error}
          </p>
        )}
      </fieldset>
    </Modal>
  )
}
