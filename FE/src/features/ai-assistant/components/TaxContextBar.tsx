import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Building2, CalendarDays, ChevronDown, X } from 'lucide-react'
import { Button } from '@/components/ui/actions/button'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import {
  CustomSelect,
  type SelectOption,
} from '@/components/ui/forms/custom-select'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { useFormatters } from '@/hooks/useFormatters'
import { cn } from '@/lib/utils'
import type {
  PeriodOverride,
  RevenueTier,
  UpdateUserTaxProfileInput,
  UserTaxProfile,
} from '../types'

export type TaxContextBarHandle = {
  openPeriodPicker: () => void
  focusRevenueTier: () => void
}

type TaxContextBarProps = {
  ref?: Ref<TaxContextBarHandle>
  taxProfile: UserTaxProfile | null
  isLoading?: boolean
  isBusy: boolean
  disabled?: boolean
  periodOverride: PeriodOverride
  onPeriodOverrideChange: (override: PeriodOverride) => void
  onSaveProfile: (input: UpdateUserTaxProfileInput) => Promise<void>
}

type RevenueTierOptionValue = 'NONE' | RevenueTier

type PeriodPreset = {
  id: string
  start: string
  end: string
  type: 'year' | 'quarter'
  year: number
  quarter?: number
}

const PERIOD_PRESETS: readonly PeriodPreset[] = [
  { id: 'y2024', start: '2024-01-01', end: '2024-12-31', type: 'year', year: 2024 },
  { id: 'y2025', start: '2025-01-01', end: '2025-12-31', type: 'year', year: 2025 },
  { id: 'y2026', start: '2026-01-01', end: '2026-12-31', type: 'year', year: 2026 },
  {
    id: 'q1-2026',
    start: '2026-01-01',
    end: '2026-03-31',
    type: 'quarter',
    year: 2026,
    quarter: 1,
  },
  {
    id: 'q2-2026',
    start: '2026-04-01',
    end: '2026-06-30',
    type: 'quarter',
    year: 2026,
    quarter: 2,
  },
  {
    id: 'q3-2026',
    start: '2026-07-01',
    end: '2026-09-30',
    type: 'quarter',
    year: 2026,
    quarter: 3,
  },
  {
    id: 'q4-2026',
    start: '2026-10-01',
    end: '2026-12-31',
    type: 'quarter',
    year: 2026,
    quarter: 4,
  },
]

const FULL_YEAR_RE = /^(\d{4})-01-01$/
const PERIOD_PRESET_GROUPS = [
  { type: 'year', gridClassName: 'grid-cols-3' },
  { type: 'quarter', gridClassName: 'grid-cols-4' },
] as const
const taxPopoverClassName = 'border-border rounded-2xl p-3 sm:p-4'
const dateTriggerClassName =
  'border-border bg-surface hover:border-border-strong hover:bg-surface-muted focus:border-accent focus:shadow-[0_0_0_2px_var(--color-accent-soft)] focus-visible:outline-hidden aria-expanded:border-accent aria-expanded:bg-accent-soft/30 gap-2 rounded-lg px-2.5 py-2 text-sm tabular-nums [&>span]:whitespace-nowrap'

/** Compact quick-selector bar for default business tax period, per-question override, and revenue tier. */
export function TaxContextBar({
  ref,
  taxProfile,
  isLoading = false,
  isBusy,
  disabled = false,
  periodOverride,
  onPeriodOverrideChange,
  onSaveProfile,
}: TaxContextBarProps) {
  const { t } = useTranslation('aiAssistant')
  const format = useFormatters()
  const popoverId = useId()
  const fromDateId = useId()
  const toDateId = useId()
  const rangeErrorId = useId()

  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const [open, setOpen] = useState(false)
  const [draftStart, setDraftStart] = useState('')
  const [draftEnd, setDraftEnd] = useState('')
  const [rangeError, setRangeError] = useState<string | null>(null)

  const isDisabled = isBusy || disabled
  const hasSavedDefault = Boolean(
    taxProfile?.defaultPeriodStart && taxProfile?.defaultPeriodEnd
  )

  const formatPresetLabel = useCallback(
    (preset: PeriodPreset) =>
      preset.type === 'year'
        ? t('taxProfile.presets.year', { year: preset.year })
        : t('taxProfile.presets.quarter', {
            quarter: preset.quarter,
            year: preset.year,
          }),
    [t]
  )

  const formatPeriodLabel = useCallback(
    (start: string, end: string) => {
      const matchedPreset = PERIOD_PRESETS.find(
        (preset) => preset.start === start && preset.end === end
      )
      if (matchedPreset) {
        return formatPresetLabel(matchedPreset)
      }

      const yearMatch = FULL_YEAR_RE.exec(start)
      if (yearMatch && end === `${yearMatch[1]}-12-31`) {
        return t('taxProfile.presets.year', { year: Number(yearMatch[1]) })
      }

      const dateOpts: Intl.DateTimeFormatOptions = {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }
      return `${format.dateOnly(start, dateOpts)} – ${format.dateOnly(end, dateOpts)}`
    },
    [format, formatPresetLabel, t]
  )

  const periodPillText = periodOverride
    ? t('taxProfile.periodOverrideBadge', {
        period: formatPeriodLabel(
          periodOverride.periodStart,
          periodOverride.periodEnd
        ),
      })
    : hasSavedDefault
      ? formatPeriodLabel(
          taxProfile!.defaultPeriodStart!,
          taxProfile!.defaultPeriodEnd!
        )
      : t('taxProfile.periodUnset')

  const openPopover = useCallback(() => {
    if (isDisabled) return
    if (periodOverride) {
      setDraftStart(periodOverride.periodStart)
      setDraftEnd(periodOverride.periodEnd)
    } else if (hasSavedDefault) {
      setDraftStart(taxProfile!.defaultPeriodStart!)
      setDraftEnd(taxProfile!.defaultPeriodEnd!)
    } else {
      setDraftStart('')
      setDraftEnd('')
    }
    setRangeError(null)
    setOpen(true)
  }, [hasSavedDefault, isDisabled, periodOverride, taxProfile])

  const closePopover = useCallback(() => {
    setOpen(false)
    setRangeError(null)
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      openPeriodPicker: () => {
        triggerRef.current?.scrollIntoView?.({ block: 'nearest' })
        openPopover()
        triggerRef.current?.focus()
      },
      focusRevenueTier: () => {
        const revenueButton =
          containerRef.current?.querySelector<HTMLButtonElement>(
            'button[role="combobox"]'
          )
        revenueButton?.scrollIntoView?.({ block: 'nearest' })
        revenueButton?.focus()
      },
    }),
    [openPopover]
  )

  useLayoutEffect(() => {
    const panel = popoverRef.current
    if (!open || !panel) return

    const positionPanel = () => {
      const anchor = triggerRef.current?.getBoundingClientRect()
      if (!anchor) return
      const margin = 12
      const gap = 8

      panel.style.maxHeight = ''
      const height = panel.offsetHeight
      const below = window.innerHeight - anchor.bottom - gap - margin
      const above = anchor.top - gap - margin
      const openAbove = height > below && above > below
      const available = Math.max(0, openAbove ? above : below)

      panel.dataset.placement = openAbove ? 'above' : 'below'
      panel.style.maxHeight = `${Math.min(height, available)}px`
      panel.style.left = `${Math.max(
        margin,
        Math.min(anchor.left, window.innerWidth - panel.offsetWidth - margin)
      )}px`
      panel.style.top = `${
        openAbove
          ? Math.max(margin, anchor.top - gap - Math.min(height, available))
          : anchor.bottom + gap
      }px`
    }

    const onScroll = (event: Event) => {
      if (event.target instanceof Node && panel.contains(event.target)) return
      positionPanel()
    }

    if (!panel.matches(':popover-open')) {
      panel.showPopover()
    }
    positionPanel()
    window.addEventListener('resize', positionPanel)
    window.addEventListener('scroll', onScroll, true)

    return () => {
      if (panel.matches(':popover-open')) {
        panel.hidePopover()
      }
      window.removeEventListener('resize', positionPanel)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, rangeError, hasSavedDefault])

  useEffect(() => {
    if (!open) return

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return
      }
      closePopover()
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (popoverRef.current?.querySelector('[data-date-picker-panel]')) {
        return
      }
      event.preventDefault()
      closePopover()
      triggerRef.current?.focus()
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, closePopover])

  function validateDraftRange(): boolean {
    if (!draftStart || !draftEnd || draftStart > draftEnd) {
      setRangeError(t('taxProfile.invalidRange'))
      return false
    }
    setRangeError(null)
    return true
  }

  function handleSelectPreset(preset: PeriodPreset) {
    setDraftStart(preset.start)
    setDraftEnd(preset.end)
    setRangeError(null)
  }

  function handleApplyOnce() {
    if (isDisabled || !validateDraftRange()) return
    onPeriodOverrideChange({
      periodStart: draftStart,
      periodEnd: draftEnd,
    })
    closePopover()
    triggerRef.current?.focus()
  }

  async function handleSaveDefault() {
    if (isDisabled || !validateDraftRange()) return
    try {
      await onSaveProfile({
        defaultPeriodStart: draftStart,
        defaultPeriodEnd: draftEnd,
        revenueTier: taxProfile?.revenueTier ?? null,
        businessSector: taxProfile?.businessSector ?? null,
      })
      onPeriodOverrideChange(null)
      closePopover()
      triggerRef.current?.focus()
    } catch {
      // Caller reports error via toast; keep popover open for retry.
    }
  }

  async function handleClearDefault() {
    if (isDisabled) return
    try {
      await onSaveProfile({
        defaultPeriodStart: null,
        defaultPeriodEnd: null,
        revenueTier: taxProfile?.revenueTier ?? null,
        businessSector: taxProfile?.businessSector ?? null,
      })
      onPeriodOverrideChange(null)
      closePopover()
      triggerRef.current?.focus()
    } catch {
      // Caller reports error via toast; keep popover open for retry.
    }
  }

  async function handleRevenueTierChange(nextValue: RevenueTierOptionValue) {
    if (isDisabled) return
    const nextTier: RevenueTier | null =
      nextValue === 'NONE' ? null : nextValue
    try {
      await onSaveProfile({
        defaultPeriodStart: taxProfile?.defaultPeriodStart ?? null,
        defaultPeriodEnd: taxProfile?.defaultPeriodEnd ?? null,
        revenueTier: nextTier,
        businessSector: taxProfile?.businessSector ?? null,
      })
    } catch {
      // Caller reports error via toast; value remains synced with taxProfile.
    }
  }

  const revenueTierOptions: SelectOption<RevenueTierOptionValue>[] = [
    { value: 'NONE', label: t('taxProfile.revenueTiers.NONE') },
    { value: 'UNDER_3B', label: t('taxProfile.revenueTiers.UNDER_3B') },
    {
      value: 'FROM_3B_TO_50B',
      label: t('taxProfile.revenueTiers.FROM_3B_TO_50B'),
    },
    { value: 'OVER_50B', label: t('taxProfile.revenueTiers.OVER_50B') },
  ]

  return (
    <div
      ref={containerRef}
      className={cn(
        'flex flex-wrap items-center gap-2',
        isLoading && 'opacity-75'
      )}
    >
      {/* Tax period pill + inline override clear button */}
      <div className="inline-flex items-center">
        <button
          ref={triggerRef}
          type="button"
          disabled={isDisabled}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-controls={open ? popoverId : undefined}
          aria-label={`${t('taxProfile.periodLabel')}: ${periodPillText}`}
          title={t('taxProfile.periodLabel')}
          onClick={() => (open ? closePopover() : openPopover())}
          className={cn(
            'motion-interactive focus-visible:ring-accent inline-flex h-8 items-center gap-1.5 border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55',
            periodOverride
              ? 'border-accent/40 bg-accent-soft text-accent-text rounded-l-full border-r-0'
              : hasSavedDefault
                ? 'border-border-control bg-surface text-text-strong hover:bg-surface-muted rounded-full'
                : 'border-border bg-surface text-text-muted hover:border-border-control hover:text-text-strong rounded-full'
          )}
        >
          <CalendarDays size={14} aria-hidden="true" className="shrink-0" />
          <span className="max-w-52 truncate">{periodPillText}</span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className={cn(
              'shrink-0 opacity-70 transition-transform duration-150',
              open && 'rotate-180'
            )}
          />
        </button>
        {periodOverride && (
          <button
            type="button"
            disabled={isDisabled}
            aria-label={t('taxProfile.clearOverride')}
            title={t('taxProfile.clearOverride')}
            onClick={() => onPeriodOverrideChange(null)}
            className="motion-interactive border-accent/40 bg-accent-soft text-accent-text hover:bg-accent/15 focus-visible:ring-accent inline-flex h-8 items-center justify-center rounded-r-full border border-l-0 pr-2.5 pl-1.5 focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55"
          >
            <X size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Revenue tier compact selector */}
      <CustomSelect<RevenueTierOptionValue>
        value={taxProfile?.revenueTier ?? ''}
        onChange={(value) => {
          void handleRevenueTierChange(value)
        }}
        options={revenueTierOptions}
        label={t('taxProfile.revenueTierLabel')}
        placeholder={t('taxProfile.revenueTierUnset')}
        disabled={isDisabled}
        size="sm"
        floating
        className="[&>span]:sr-only"
        triggerLeading={
          <Building2
            size={14}
            aria-hidden="true"
            className="text-text-muted shrink-0"
          />
        }
        triggerClassName={cn(
          'w-auto max-w-56 gap-1.5 rounded-full px-3 text-xs font-medium [&>svg:last-child]:size-3.5',
          taxProfile?.revenueTier
            ? 'border-border-control text-text-strong'
            : 'border-border text-text-muted hover:border-border-control hover:text-text-strong'
        )}
        menuClassName={cn(
          taxPopoverClassName,
          'w-64! flex flex-col gap-1.5',
          '[&>li]:border-border [&>li]:min-h-10 [&>li]:rounded-lg [&>li]:border [&>li]:px-2.5 [&>li[aria-selected=true]]:border-accent'
        )}
      />

      <HelpTip label={t('taxProfile.helpLabel')}>
        <p>{t('taxProfile.helpBody')}</p>
      </HelpTip>

      {open && (
        <div
          ref={popoverRef}
          id={popoverId}
          popover="manual"
          role="dialog"
          aria-label={t('taxProfile.periodLabel')}
          className={cn(
            'bg-surface text-text shadow-overlay fixed inset-auto z-50 m-0 w-96 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain border',
            taxPopoverClassName
          )}
        >
          <fieldset
            disabled={isDisabled}
            className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-text-strong font-sans text-sm font-semibold">
                {t('taxProfile.presetsLabel')}
              </h2>
              {hasSavedDefault && (
                <button
                  type="button"
                  onClick={() => {
                    void handleClearDefault()
                  }}
                  className="text-text-muted hover:text-danger focus-visible:ring-accent cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t('taxProfile.clearDefault')}
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2">
              {PERIOD_PRESET_GROUPS.map(({ type, gridClassName }) => (
                <div key={type} className={cn('grid gap-1.5', gridClassName)}>
                  {PERIOD_PRESETS.filter((preset) => preset.type === type).map(
                    (preset) => {
                      const selected =
                        draftStart === preset.start && draftEnd === preset.end
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => handleSelectPreset(preset)}
                          className={cn(
                            'motion-interactive focus-visible:outline-accent min-h-9 cursor-pointer rounded-lg border px-1 py-1.5 text-xs font-semibold whitespace-nowrap tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
                            selected
                              ? 'border-accent bg-accent-soft text-accent-text'
                              : 'border-border bg-surface text-text hover:border-border-control hover:bg-surface-muted'
                          )}
                        >
                          {formatPresetLabel(preset)}
                        </button>
                      )
                    }
                  )}
                </div>
              ))}
            </div>

            <div className="border-border-subtle flex flex-col gap-2.5 border-t pt-3.5">
              <h2 className="text-text-strong font-sans text-sm font-semibold">
                {t('taxProfile.customRangeLabel')}
              </h2>
              <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={fromDateId}
                    className="text-text text-xs font-medium"
                  >
                    {t('taxProfile.fromDate')}
                  </label>
                  <DatePicker
                    id={fromDateId}
                    name="taxPeriodStart"
                    value={draftStart}
                    onChange={(value) => {
                      setDraftStart(value)
                      setRangeError(null)
                    }}
                    max={null}
                    floating
                    triggerClassName={dateTriggerClassName}
                    initialDate={draftStart || '2026-01-01'}
                    error={rangeError ? ' ' : undefined}
                    errorId={rangeErrorId}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={toDateId}
                    className="text-text text-xs font-medium"
                  >
                    {t('taxProfile.toDate')}
                  </label>
                  <DatePicker
                    id={toDateId}
                    name="taxPeriodEnd"
                    value={draftEnd}
                    onChange={(value) => {
                      setDraftEnd(value)
                      setRangeError(null)
                    }}
                    max={null}
                    floating
                    triggerClassName={dateTriggerClassName}
                    initialDate={draftEnd || draftStart || '2026-12-31'}
                    error={rangeError ? ' ' : undefined}
                    errorId={rangeErrorId}
                  />
                </div>
              </div>
              {rangeError && (
                <p
                  id={rangeErrorId}
                  role="alert"
                  className="text-danger text-xs font-medium"
                >
                  {rangeError}
                </p>
              )}
            </div>

            <div className="border-border-subtle grid gap-2 border-t pt-3.5 min-[400px]:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-10"
                disabled={isDisabled}
                onClick={handleApplyOnce}
              >
                {t('taxProfile.applyOnce')}
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                className="min-h-10"
                disabled={isDisabled}
                onClick={() => {
                  void handleSaveDefault()
                }}
              >
                {t('taxProfile.saveDefault')}
              </Button>
            </div>
          </fieldset>
        </div>
      )}
    </div>
  )
}
