import { Check } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { CROSSCHECK, type CrosscheckKey } from '../constants'

interface CrosscheckPanelProps {
  checked: CrosscheckKey[]
  onToggle: (key: CrosscheckKey) => void
}

/** Explicit confirmations remain mandatory before approving the document. */
export function CrosscheckPanel({ checked, onToggle }: CrosscheckPanelProps) {
  const total = Object.keys(CROSSCHECK).length
  const complete = checked.length === total

  return (
    <fieldset className="w-full min-w-0">
      <legend className="w-full px-5 py-4">
        <span className="flex min-h-8 items-center gap-2">
          <span className="text-fg-strong flex-1 text-base font-semibold">
            Đối chiếu bản gốc
          </span>
          <HelpTip label="Về đối chiếu bản gốc">
            Xác nhận từng mục sau khi kiểm tra với tài liệu gốc. Cần hoàn tất
            tất cả các mục trước khi duyệt văn bản.
          </HelpTip>
        </span>
      </legend>
      <div className="border-border-subtle mx-5 border-t pt-4 pb-5">
        <div
          className="flex items-center justify-between gap-2 text-xs"
          aria-live="polite"
        >
          <span
            className={complete ? 'text-success font-medium' : 'text-fg-muted'}
          >
            {complete ? 'Đã đối chiếu đầy đủ' : 'Tiến độ đối chiếu'}
          </span>
          <span
            className={`num font-medium ${complete ? 'text-success' : 'text-fg-strong'}`}
          >
            {checked.length}/{total} mục
          </span>
        </div>
        <progress
          value={checked.length}
          max={total}
          aria-label="Tiến độ đối chiếu bản gốc"
          className="bg-sunken [&::-moz-progress-bar]:bg-success [&::-webkit-progress-bar]:bg-sunken [&::-webkit-progress-value]:bg-success mt-2.5 h-1 w-full appearance-none overflow-hidden rounded-full"
        />
        <div className="mt-4 space-y-2">
          {(Object.keys(CROSSCHECK) as CrosscheckKey[]).map((key) => (
            <div
              key={key}
              className={`flex items-center gap-1 rounded-lg px-3 transition-colors ${checked.includes(key) ? 'bg-success-soft/60' : 'bg-sunken hover:bg-sunken/70'}`}
            >
              <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 text-sm">
                <input
                  type="checkbox"
                  checked={checked.includes(key)}
                  onChange={() => onToggle(key)}
                  className="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  className="bg-paper border-fg-muted/40 peer-checked:bg-success peer-checked:border-success peer-checked:text-paper peer-focus-visible:outline-fg-muted flex size-4 shrink-0 items-center justify-center rounded border text-transparent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2"
                >
                  <Check size={14} strokeWidth={3} />
                </span>
                <span className="text-fg-strong min-w-0 text-sm font-normal">
                  {CROSSCHECK[key].label}
                </span>
              </label>
              <HelpTip
                label={`Kiểm tra ${CROSSCHECK[key].label.toLowerCase()}`}
              >
                {CROSSCHECK[key].hint}
              </HelpTip>
            </div>
          ))}
        </div>
      </div>
    </fieldset>
  )
}
