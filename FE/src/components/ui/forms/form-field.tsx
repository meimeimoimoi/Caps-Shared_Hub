import type { ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import { RequiredMark } from './required-mark'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { cn } from '@/lib/utils'
import { useTranslation } from 'react-i18next'

export interface FormFieldProps {
  label: string
  children: ReactNode
  className?: string
  help?: ReactNode
  error?: string
  errorId?: string
  htmlFor?: string
  required?: boolean
}

export function FormField({
  label,
  className,
  help,
  children,
  error,
  errorId,
  htmlFor,
  required = false,
}: FormFieldProps) {
  const { t } = useTranslation('common')
  return (
    <div
      className={cn(
        'expert-form-field mb-[22px] flex flex-col gap-[7px]',
        className
      )}
    >
      {/* The help icon sits right after the label text, not at the far end of the row */}
      <div
        className={cn('flex gap-1.5', htmlFor ? 'items-center' : 'items-start')}
      >
        <label
          htmlFor={htmlFor}
          className={cn(
            'flex min-w-0 flex-col gap-[7px] text-sm font-semibold',
            !htmlFor && 'flex-1'
          )}
        >
          <span>{label}{required && <RequiredMark />}</span>
          {!htmlFor && children}
        </label>
        {help && (
          <HelpTip
            label={t('form.help', { label: label.replace(/\s*\*$/, '') })}
          >
            {help}
          </HelpTip>
        )}
      </div>
      {htmlFor && children}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="expert-field-error text-ex-error-text m-0 text-[13px] font-normal"
        >
          <CircleAlert size={15} aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  )
}
