import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FormField } from '@/components/ui/forms/form-field'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { LoadError } from '@/components/ui/feedback/load-error'
import { Toast } from '@/components/ui/feedback/toast'
import { cn, formatDateTime } from '@/lib/utils'
import { useAiBilling } from '../hooks/usePricing'
import type { AiBillingSwitch } from '../types'

const inputCls =
  'border-border-control rounded-control shadow-control bg-paper h-control w-full border px-3 text-base font-normal disabled:opacity-60'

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
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (data && form === null) setForm(toForm(data))
  }, [data, form])

  const readValues = () => {
    if (!form) return null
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
    set({
      enabled: next,
      freeQuotaEnabled: data.freeQuotaEnabled,
      initialFreeQuota: data.initialFreeQuota,
      chatCreditCost: data.chatCreditCost,
      draftCreditCost: data.draftCreditCost,
    })
      .then((saved) => {
        setForm(toForm(saved))
        setToast(
          t(next ? 'pricing.aiBilling.saved' : 'pricing.aiBilling.savedOff')
        )
      })
      .catch(() => setToast(t('pricing.aiBilling.failed')))
  }

  const saveValues = () => {
    if (!data || !form || saving) return
    const values = readValues()
    if (!values) {
      setToast(t('pricing.aiBilling.invalid'))
      return
    }
    set({ enabled: data.enabled, ...values })
      .then((saved) => {
        setForm(toForm(saved))
        setToast(t('pricing.aiBilling.savedConfig'))
      })
      .catch(() => setToast(t('pricing.aiBilling.failed')))
  }

  return (
    <section className="paper mt-8 p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <h2 id="ai-billing-title" className="text-h2">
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
            className="flex items-center gap-3 disabled:opacity-60"
          >
            <span
              aria-hidden="true"
              className={cn(
                'relative h-7 w-12 rounded-full transition-colors',
                data.enabled ? 'bg-accent' : 'bg-sunken border-border border'
              )}
            >
              <span
                className={cn(
                  'absolute top-1 left-1 size-5 rounded-full bg-white shadow transition-transform',
                  data.enabled && 'translate-x-5'
                )}
              />
            </span>
            <span className="text-fg-strong font-semibold">
              {t(data.enabled ? 'pricing.aiBilling.on' : 'pricing.aiBilling.off')}
            </span>
          </button>
        )}
      </div>

      {!isLoading && data && form && (
        <>
          <div className="border-border-subtle mt-5 grid gap-4 border-t pt-5 sm:grid-cols-2">
            <FormField
              label={t('pricing.aiBilling.freeQuotaEnabled')}
              help={t('pricing.aiBilling.freeQuotaEnabledHelp')}
              className="!mb-0"
            >
              <span className="flex h-control items-center">
                <input
                  type="checkbox"
                  checked={form.freeQuotaEnabled}
                  onChange={(e) =>
                    setForm({ ...form, freeQuotaEnabled: e.target.checked })
                  }
                  disabled={saving}
                  className="accent-accent size-4"
                />
              </span>
            </FormField>

            <FormField
              label={t('pricing.aiBilling.initialFreeQuota')}
              help={t('pricing.aiBilling.initialFreeQuotaHelp')}
              className="!mb-0"
            >
              <span className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={form.initialFreeQuota}
                  onChange={(e) =>
                    setForm({ ...form, initialFreeQuota: e.target.value })
                  }
                  disabled={saving}
                  className={`${inputCls} num text-right`}
                />
                <span className="text-fg-muted font-normal">
                  {t('pricing.aiBilling.quotaSuffix')}
                </span>
              </span>
            </FormField>

            <FormField
              label={t('pricing.aiBilling.chatCreditCost')}
              help={t('pricing.aiBilling.chatCreditCostHelp')}
              className="!mb-0"
            >
              <span className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={form.chatCreditCost}
                  onChange={(e) =>
                    setForm({ ...form, chatCreditCost: e.target.value })
                  }
                  disabled={saving}
                  className={`${inputCls} num text-right`}
                />
                <span className="text-fg-muted font-normal">
                  {t('pricing.aiBilling.creditSuffix')}
                </span>
              </span>
            </FormField>

            <FormField
              label={t('pricing.aiBilling.draftCreditCost')}
              help={t('pricing.aiBilling.draftCreditCostHelp')}
              className="!mb-0"
            >
              <span className="flex items-center gap-2">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={form.draftCreditCost}
                  onChange={(e) =>
                    setForm({ ...form, draftCreditCost: e.target.value })
                  }
                  disabled={saving}
                  className={`${inputCls} num text-right`}
                />
                <span className="text-fg-muted font-normal">
                  {t('pricing.aiBilling.creditSuffix')}
                </span>
              </span>
            </FormField>
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={saveValues}
              disabled={saving}
              className="btn btn-press btn-primary"
            >
              {saving
                ? t('pricing.aiBilling.saving')
                : t('pricing.aiBilling.save')}
            </button>
          </div>
        </>
      )}

      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </section>
  )
}
