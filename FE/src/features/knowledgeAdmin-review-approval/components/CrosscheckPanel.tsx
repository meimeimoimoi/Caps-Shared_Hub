import { Check } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { CROSSCHECK, type CrosscheckKey } from '../constants'

interface CrosscheckPanelProps {
  checked: CrosscheckKey[]
  onToggle: (key: CrosscheckKey) => void
}

/** Explicit confirmations remain mandatory before approving the document. */
export function CrosscheckPanel({ checked, onToggle }: CrosscheckPanelProps) {
  return (
    <fieldset className="w-full min-w-0">
      <legend className="w-full">
        <span className="flex items-center gap-1.5">
          <span className="text-fg-strong flex-1 text-base font-semibold">
            Đối chiếu bản gốc
          </span>
          <HelpTip label="Về đối chiếu bản gốc">
            Xác nhận từng mục sau khi kiểm tra với tài liệu gốc. Cần hoàn tất
            tất cả các mục trước khi duyệt văn bản.
          </HelpTip>
        </span>
      </legend>
      <p className="text-fg-muted num mt-3 text-xs" aria-live="polite">
        Đã xác nhận {checked.length}/{Object.keys(CROSSCHECK).length} mục
      </p>
      <div className="mt-3 space-y-2">
        {(Object.keys(CROSSCHECK) as CrosscheckKey[]).map((key) => (
          <div
            key={key}
            className={`rounded-control flex items-center gap-1 border px-3 ${checked.includes(key) ? 'bg-success-soft/50 border-success/20' : 'border-border-subtle'}`}
          >
            <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={checked.includes(key)}
                onChange={() => onToggle(key)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="bg-paper border-fg-muted/40 peer-checked:bg-success peer-checked:border-success peer-checked:text-paper peer-focus-visible:outline-fg-muted flex size-5 shrink-0 items-center justify-center rounded border text-transparent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2"
              >
                <Check size={14} strokeWidth={3} />
              </span>
              <span className="text-fg-strong min-w-0 font-medium">
                {CROSSCHECK[key].label}
              </span>
            </label>
            <HelpTip label={`Kiểm tra ${CROSSCHECK[key].label.toLowerCase()}`}>
              {CROSSCHECK[key].hint}
            </HelpTip>
          </div>
        ))}
      </div>
    </fieldset>
  )
}
