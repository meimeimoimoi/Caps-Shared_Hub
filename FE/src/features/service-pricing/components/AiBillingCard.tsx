import { Coins, LoaderCircle, Save } from 'lucide-react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FormField } from '@/components/ui/forms/form-field'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { LoadError } from '@/components/ui/feedback/load-error'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { cn, formatDateTime } from '@/lib/utils'
import { useAiBilling } from '../hooks/usePricing'
import type { AiBillingSwitch } from '../types'

const inputCls =
  'border-border-control focus:border-accent rounded-control bg-paper h-11 w-full border px-3 text-sm font-normal outline-none disabled:cursor-wait'

type FormValues = {
  freeQuotaEnabled: boolean
  initialFreeQuota: string
  chatCreditCost: string
  draftCreditCost: string
}

const toForm = (data: AiBillingSwitch): FormValues => ({
  freeQuotaEnabled: data.freeQuotaEnabled,
  initialFreeQuota: String(data.initialFreeQuota),
  chatCreditCost: String(data.chatCreditCost),
  draftCreditCost: String(data.draftCreditCost),
})

/* The paid-AI switch and its free quota / credit costs, editable by pricing managers. */
export function AiBillingCard() {
  const { t } = useTranslation('admin')
  const { data, isLoading, set, saving } = useAiBilling()
  const [form, setForm] = useState<FormValues | null>(null)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const [action, setAction] = useState<'toggle' | 'save' | null>(null)
  const savingValues = saving && action === 'save'

  useEffect(() => {
    if (data && form === null) setForm(toForm(data))
  }, [data, form])

  const readValues = () => {
    if (!form) return null
    // A cleared field is not a price of zero
    if ([form.initialFreeQuota, form.chatCreditCost, form.draftCreditCost].some((v) => !v.trim())) return null
    const initialFreeQuota = Number(form.initialFreeQuota)
    const chatCreditCost = Number(form.chatCreditCost)
    const draftCreditCost = Number(form.draftCreditCost)
    const numbers = [initialFreeQuota, chatCreditCost, draftCreditCost]
    if (!numbers.every((n) => Number.isInteger(n) && n >= 0)) return null
    return {
      freeQuotaEnabled: form.freeQuotaEnabled,
      initialFreeQuota,
      chatCreditCost,
      draftCreditCost,
    }
  }

  const toggle = () => {
    if (!data || saving) return
    const next = !data.enabled
    setAction('toggle')
    set({
      enabled: next,
      freeQuotaEnabled: data.freeQuotaEnabled,
      initialFreeQuota: data.initialFreeQuota,
      chatCreditCost: data.chatCreditCost,
      draftCreditCost: data.draftCreditCost,
    })
      .then(() => {
        setToast(
          t(next ? 'pricing.aiBilling.saved' : 'pricing.aiBilling.savedOff')
        )
      })
      .catch(() => setToast(errorToast(t('pricing.aiBilling.failed'))))
      .finally(() => setAction(null))
  }

  const saveValues = () => {
    if (!data || !form || saving) return
    const values = readValues()
    if (!values) {
      setToast(errorToast(t('pricing.aiBilling.invalid')))
      return
    }
    setAction('save')
    set({ enabled: data.enabled, ...values })
      .then((saved) => {
        setForm(toForm(saved))
        setToast(t('pricing.aiBilling.savedConfig'))
      })
      .catch(() => setToast(errorToast(t('pricing.aiBilling.failed'))))
      .finally(() => setAction(null))
  }

  return (
    <section className="paper mt-6 overflow-hidden p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Coins
            size={20}
            className="text-fg-muted shrink-0"
            aria-hidden="true"
          />
          <h2 id="ai-billing-title" className="text-h3">
            {t('pricing.aiBilling.title')}
          </h2>
          <HelpTip label={t('pricing.aiBilling.title')}>
            {t('pricing.aiBilling.help')}{' '}
            {data &&
              (data.updatedAt
                ? t('pricing.aiBilling.updated', {
                    at: formatDateTime(data.updatedAt),
                  })
                : t('pricing.aiBilling.default'))}
          </HelpTip>
        </div>
        {isLoading ? (
          <span
            role="status"
            className="bg-sunken block h-7 w-32 rounded motion-safe:animate-pulse"
          />
        ) : !data ? (
          <LoadError />
        ) : (
          <button
            type="button"
            role="switch"
            aria-checked={data.enabled}
            aria-labelledby="ai-billing-title"
            onClick={toggle}
            disabled={saving}
            aria-busy={saving && action === 'toggle'}
            className="focus-visible:bg-sunken flex min-h-11 items-center gap-3 rounded-lg outline-none"
          >
            <span
              className="inline-flex size-4 items-center justify-center"
              aria-hidden="true"
            >
              {saving && action === 'toggle' && (
                <LoaderCircle
                  size={16}
                  className="text-fg-muted animate-spin"
                />
              )}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                'relative h-5 w-9 shrink-0 rounded-full transition-colors',
                data.enabled ? 'bg-accent' : 'bg-sunken border-border border'
              )}
            >
              <span
                className={cn(
                  'absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform',
                  data.enabled && 'translate-x-4'
                )}
              />
            </span>
            <StatusBadge
              showIndicator={false}
              className="min-w-22 justify-center"
              status={{
                tone: data.enabled ? 'success' : 'neutral',
                label: t(
                  data.enabled
                    ? 'pricing.aiBilling.on'
                    : 'pricing.aiBilling.off'
                ),
              }}
            />
          </button>
        )}
      </div>

      {!isLoading && data && form && (
        <>
          <div className="border-border-subtle mt-5 grid items-start gap-6 border-t pt-5 md:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-[7px]">
              <div className="flex min-h-5 items-center gap-2">
                <label className="text-fg-strong flex cursor-pointer items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={form.freeQuotaEnabled}
                    disabled={saving}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        freeQuotaEnabled: event.target.checked,
                      })
                    }
                    className="app-custom-checkbox shrink-0 focus-visible:!outline-none"
                  />
                  {t('pricing.aiBilling.freeQuotaEnabled')}
                </label>
                <HelpTip label={t('pricing.aiBilling.freeQuotaEnabled')}>
                  {t('pricing.aiBilling.freeQuotaEnabledHelp')}{' '}
                  {t('pricing.aiBilling.initialFreeQuotaHelp')}
                </HelpTip>
              </div>
              <span className="relative block">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  aria-label={t('pricing.aiBilling.initialFreeQuota')}
                  value={form.initialFreeQuota}
                  onChange={(event) =>
                    setForm({ ...form, initialFreeQuota: event.target.value })
                  }
                  disabled={saving}
                  className={`${inputCls} num pr-16`}
                />
                <span className="text-fg-muted border-border pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 border-l px-3 text-xs font-medium">
                  {t('pricing.aiBilling.quotaSuffix')}
                </span>
              </span>
            </div>
            <FormField
              label={t('pricing.aiBilling.chatCreditCost')}
              htmlFor="ai-chat-cost"
              help={t('pricing.aiBilling.chatCreditCostHelp')}
              className="!mb-0"
            >
              <span className="relative block">
                <input
                  id="ai-chat-cost"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={form.chatCreditCost}
                  onChange={(e) =>
                    setForm({ ...form, chatCreditCost: e.target.value })
                  }
                  disabled={saving}
                  className={`${inputCls} num pr-16`}
                />
                <span className="text-fg-muted border-border pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 border-l px-3 text-xs font-medium">
                  {t('pricing.aiBilling.creditSuffix')}
                </span>
              </span>
            </FormField>

            <FormField
              label={t('pricing.aiBilling.draftCreditCost')}
              htmlFor="ai-draft-cost"
              help={t('pricing.aiBilling.draftCreditCostHelp')}
              className="!mb-0"
            >
              <span className="relative block">
                <input
                  id="ai-draft-cost"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={form.draftCreditCost}
                  onChange={(e) =>
                    setForm({ ...form, draftCreditCost: e.target.value })
                  }
                  disabled={saving}
                  className={`${inputCls} num pr-16`}
                />
                <span className="text-fg-muted border-border pointer-events-none absolute top-1/2 right-0 -translate-y-1/2 border-l px-3 text-xs font-medium">
                  {t('pricing.aiBilling.creditSuffix')}
                </span>
              </span>
            </FormField>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={saveValues}
              disabled={saving}
              aria-busy={savingValues}
              className={cn(
                'btn btn-press btn-primary min-w-40',
                action === 'toggle' && 'disabled:opacity-100'
              )}
            >
              {savingValues ? (
                <LoaderCircle
                  size={16}
                  className="animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Save size={16} aria-hidden="true" />
              )}
              {t('pricing.aiBilling.save')}
            </button>
          </div>
        </>
      )}

      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </section>
  )
}
