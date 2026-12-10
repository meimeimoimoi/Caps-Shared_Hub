import { useId } from 'react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { DOC_TYPES } from '../constants'
import type { UploadMeta } from '../types'

const inputCls =
  'rounded-control bg-paper text-fg-strong placeholder:text-fg-muted h-11 w-full border border-border-subtle px-3 text-sm font-normal shadow-none transition-colors hover:border-fg-muted/40 focus:!border-border-subtle focus:!outline-none focus:!shadow-none focus-visible:!ring-2 focus-visible:!ring-fg-muted/20 aria-expanded:!border-border-subtle'

interface MetaFieldsProps {
  value: UploadMeta
  onChange: (value: UploadMeta) => void
  narrow?: boolean
}

/** Shared document metadata controls; dates remain ISO values for the API. */
export function MetaFields({ value, onChange, narrow }: MetaFieldsProps) {
  const id = useId()
  const controlCls = narrow
    ? 'bg-sunken text-fg-strong placeholder:text-fg-muted h-11 w-full rounded-lg border-0! px-3 text-sm font-normal shadow-none! transition-colors hover:bg-sunken/70 focus:outline-none! focus-visible:ring-2! focus-visible:ring-fg-muted/20!'
    : inputCls
  const labelCls = narrow
    ? 'text-fg-muted text-xs font-medium'
    : 'text-sm font-semibold'
  const set = (key: keyof UploadMeta) => (next: string) =>
    onChange({ ...value, [key]: next })
  const pair = narrow ? 'grid gap-4' : 'grid gap-4 sm:grid-cols-2'
  const textField = (
    key: 'title' | 'number' | 'issuer',
    label: string,
    placeholder: string
  ) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`${id}-${key}`} className={labelCls}>
        {label}{' '}
        <span className="text-accent-text" aria-hidden="true">
          *
        </span>
      </label>
      <input
        id={`${id}-${key}`}
        required
        value={value[key] ?? ''}
        onChange={(event) => set(key)(event.target.value)}
        placeholder={placeholder}
        className={controlCls}
      />
    </div>
  )

  return (
    <div
      className={
        narrow
          ? '[&>div>div>div>button]:bg-sunken! [&>div>div>div>button]:focus-visible:ring-fg-muted/20! space-y-5 [&>div>div>div>button]:rounded-lg [&>div>div>div>button]:border-0!'
          : 'space-y-4'
      }
    >
      {value.title !== undefined &&
        textField('title', 'Tên văn bản', 'Nhập tên đầy đủ của văn bản')}
      <div className={pair}>
        {textField('number', 'Số hiệu văn bản', 'Ví dụ: 78/2014/TT-BTC')}
        <CustomSelect
          floating
          label="Loại văn bản *"
          className={
            narrow
              ? '[&>span]:text-fg-muted [&>span]:text-xs [&>span]:font-medium'
              : undefined
          }
          value={value.docType}
          onChange={set('docType')}
          placeholder="Chọn loại văn bản"
          options={DOC_TYPES.map((type) => ({ value: type, label: type }))}
          triggerClassName={controlCls}
        />
      </div>
      {textField('issuer', 'Cơ quan ban hành', 'Ví dụ: Bộ Tài chính')}
      <div className={pair}>
        <div className="[&>div>button]:border-border-subtle [&>div>button]:bg-paper [&>div>button]:text-fg-strong [&>div>button]:focus-visible:ring-fg-muted/20 [&>div>button]:focus:!border-border-subtle [&_button:focus-visible]:!outline-fg-muted flex flex-col gap-1.5 [&>div>button]:shadow-none [&>div>button]:focus:!shadow-none [&>div>button]:focus:!outline-none [&>div>button]:focus-visible:ring-2 [&>div>button]:focus-visible:outline-none">
          <label htmlFor={`${id}-issued`} className={labelCls}>
            Ngày ban hành{' '}
            <span className="text-accent-text" aria-hidden="true">
              *
            </span>
          </label>
          <DatePicker
            floating
            initialDate={new Date().toISOString().slice(0, 10)}
            id={`${id}-issued`}
            name="issuedAt"
            value={value.issuedAt}
            onChange={set('issuedAt')}
            min="0100-01-01"
            max={null}
          />
        </div>
        <div className="[&>div>button]:border-border-subtle [&>div>button]:bg-paper [&>div>button]:text-fg-strong [&>div>button]:focus-visible:ring-fg-muted/20 [&>div>button]:focus:!border-border-subtle [&_button:focus-visible]:!outline-fg-muted flex flex-col gap-1.5 [&>div>button]:shadow-none [&>div>button]:focus:!shadow-none [&>div>button]:focus:!outline-none [&>div>button]:focus-visible:ring-2 [&>div>button]:focus-visible:outline-none">
          <label htmlFor={`${id}-effective`} className={labelCls}>
            Ngày hiệu lực{' '}
            <span className="text-accent-text" aria-hidden="true">
              *
            </span>
          </label>
          <DatePicker
            floating
            initialDate={new Date().toISOString().slice(0, 10)}
            id={`${id}-effective`}
            name="effectiveAt"
            value={value.effectiveAt}
            onChange={set('effectiveAt')}
            min={value.issuedAt || '0100-01-01'}
            max={null}
          />
        </div>
      </div>
    </div>
  )
}
