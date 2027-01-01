import { errorToast, type ToastContent } from '@/components/ui/feedback/toast-content'
import { RequiredMark } from '@/components/ui/forms/required-mark'
import { RowAction } from '@/components/ui/actions/row-action'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Landmark, Pencil, Plus, Trash2, Loader2, Check, ArrowRight } from 'lucide-react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Toast } from '@/components/ui/feedback/toast'
import { BANKS, MAX_ACCOUNTS } from '../constants'
import { useBankAccounts } from '../hooks/useBankAccounts'
import type {
  BankAccount,
  BankAccountOwnerKind,
  NewBankAccount,
} from '../types'

const inputCls =
  'border-border-control rounded-lg bg-paper h-control w-full border px-3 text-sm font-normal focus:border-border-control focus:outline-none! focus:ring-0 focus:shadow-none!'

// Staff verify each account once; payouts only go to VERIFIED ones
const STATUS_CLASS: Record<BankAccount['status'], string> = {
  UNVERIFIED: 'ep-status-paused',
  VERIFIED: 'ep-status-ready',
  REJECTED: 'ep-status-danger',
}
const STATUS_TONE = {
  UNVERIFIED: 'warning',
  VERIFIED: 'success',
  REJECTED: 'danger',
} as const

/** What the add/edit dialog shows: a new account, the one being edited, or nothing */
export type BankFormState = [
  BankAccount | 'new' | null,
  (form: BankAccount | 'new' | null) => void,
]

/* Accounts that receive payouts: billing stores the number encrypted and shows only its last 4 digits.
   ownerKind says which page this is, so staff review it with the experts' or the clients' accounts.
   form lets the page open the add/edit dialog from elsewhere (the Wallet's alert) */
export function BankAccountsSection({
  ownerKind,
  form: pageForm,
}: {
  ownerKind: BankAccountOwnerKind
  form?: BankFormState
}) {
  const { t } = useTranslation('expert')
  const { accounts, isLoading, error, add, remove } = useBankAccounts()
  const sorting = useTableSort(accounts, {
    bank: (account) => account.bankName,
    holder: (account) => account.accountHolderName,
    status: (account) => t(`bankAccounts.status.${account.status}`),
  })
  const ownForm = useState<BankAccount | 'new' | null>(null)
  const [form, setForm] = pageForm ?? ownForm
  const [removing, setRemoving] = useState<BankAccount | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const full = accounts.length >= MAX_ACCOUNTS

  const confirmRemove = (account: BankAccount) => {
    setBusy(true)
    remove(account.id)
      .then(() => setToast(t('bankAccounts.removed')))
      .catch((e: Error) => setToast(errorToast(e.message)))
      .finally(() => {
        setBusy(false)
        setRemoving(null)
      })
  }

  return (
    <section className={ownerKind === 'EXPERT' ? 'mt-8' : 'border-border-subtle bg-paper rounded-2xl border px-5 pt-4 pb-2'} aria-labelledby="bank-accounts">
      {ownerKind === 'CLIENT' ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <h2 id="bank-accounts" className="text-fg-strong font-sans text-lg font-semibold">{t('bankAccounts.title')}</h2>
              <HelpTip label={t('bankAccounts.title')}>{t('bankUi.help')}</HelpTip>
            </div>
            <button type="button" className="btn btn-secondary" disabled={full} title={full ? t('bankAccounts.limit', { count: MAX_ACCOUNTS }) : undefined} aria-label={t('bankAccounts.add')} onClick={() => setForm('new')}>
              {t('wallet.account.add', { ns: 'reviewCase' })}
            </button>
          </div>
          <ul className="divide-border-subtle mt-2 divide-y text-sm">
            {accounts.map((a) => (
              <li key={a.id} className="data-row py-3">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="text-fg-strong num text-base font-semibold">{a.bankName} •••• {a.accountLast4}</span>
                  <StatusBadge showIndicator={false} status={{ label: t(`bankAccounts.status.${a.status}`), tone: STATUS_TONE[a.status] }} />
                </div>
                <p className="text-fg-muted mt-0.5 break-words">{a.accountHolderName}{a.isDefault && `, ${t('bankAccounts.default').toLowerCase()}`}</p>
                {a.rejectionReason && <p className="text-danger mt-1">{a.rejectionReason}</p>}
                <div className="flex justify-end gap-1">
                  <RowAction
                    label={t('wallet.account.edit', { ns: 'reviewCase' })}
                    icon={Pencil}
                    onClick={() => setForm(a)}
                    aria-label={t('bankAccounts.editLabel', { account: `${a.bankName} ${a.accountLast4}` })}
                  />
                  <RowAction
                    label={t('bankAccounts.removeConfirm')}
                    icon={Trash2}
                    onClick={() => setRemoving(a)}
                    aria-label={t('bankAccounts.removeLabel', { account: `${a.bankName} ${a.accountLast4}` })}
                  />
                </div>
              </li>
            ))}
            {accounts.length === 0 && <li className="py-4" role={error ? 'alert' : 'status'}>{isLoading ? t('bankAccounts.loading') : error?.message ?? t('bankUi.empty')}</li>}
          </ul>
        </>
      ) : (
        <>
          <div className="ep-cases-toolbar">
            <div className="flex items-center gap-2"><h3 id="bank-accounts">{t('bankAccounts.title')}</h3><HelpTip label={t('bankAccounts.title')}>{t('bankUi.help')}</HelpTip></div>
            <div className="ep-heading-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={full}
                title={
                  full
                    ? t('bankAccounts.limit', { count: MAX_ACCOUNTS })
                    : undefined
                }
                onClick={() => setForm('new')}
              >
                <Plus size={16} aria-hidden="true" />
                {t('bankAccounts.add')}
              </button>
            </div>
          </div>
          <div className="ep-cases-table-wrapper">
            <table className="ep-cases-table">
              <thead>
                <tr>
                  <SortableTh column="bank" sort={sorting.sort} onSort={sorting.onSort}>{t('bankAccounts.bank')}</SortableTh>
                  <th>{t('bankAccounts.accountNumber')}</th>
                  <SortableTh column="holder" sort={sorting.sort} onSort={sorting.onSort}>{t('bankAccounts.holder')}</SortableTh>
                  <SortableTh column="status" sort={sorting.sort} onSort={sorting.onSort}>{t('status')}</SortableTh>
                  <th className="text-right">
                    {t('bankAccounts.actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorting.rows.map((a) => (
                  <tr key={a.id}>
                    <td data-label={t('bankAccounts.bank')} className="text-sm font-medium">
                      {a.bankName}
                      {a.isDefault && (
                        <span className="ep-status ep-status-ready ml-2">
                          {t('bankAccounts.default')}
                        </span>
                      )}
                    </td>
                    <td data-label={t('bankAccounts.accountNumber')} className="text-sm whitespace-nowrap tabular-nums">•••• {a.accountLast4}</td>
                    <td data-label={t('bankAccounts.holder')} className="text-sm">
                      {a.accountHolderName}
                    </td>
                    <td data-label={t('status')} className="text-sm">
                      <span
                        className={`ep-status ${STATUS_CLASS[a.status] ?? 'ep-status-neutral'}`}
                      >
                        {a.status in STATUS_CLASS
                          ? t(`bankAccounts.status.${a.status}`)
                          : a.status}
                      </span>
                      {a.rejectionReason && (
                        <p className="text-danger mt-1">{a.rejectionReason}</p>
                      )}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <RowAction
                        label={t('wallet.account.edit', { ns: 'reviewCase' })}
                        icon={Pencil}
                        onClick={() => setForm(a)}
                        aria-label={t('bankAccounts.editLabel', {
                          account: `${a.bankName} ${a.accountLast4}`,
                        })}
                      />
                      <RowAction
                        label={t('bankAccounts.removeConfirm')}
                        icon={Trash2}
                        onClick={() => setRemoving(a)}
                        aria-label={t('bankAccounts.removeLabel', {
                          account: `${a.bankName} ${a.accountLast4}`,
                        })}
                      />
                    </td>
                  </tr>
                ))}
                {accounts.length === 0 && (
                  <tr>
                    <td colSpan={5} className="text-sm">
                      <div className="flex min-h-28 flex-col items-center justify-center gap-3 px-4 py-5 text-center" role={error ? 'alert' : 'status'}>
                        <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent-text"><Landmark size={20} aria-hidden="true" /></span>
                        <span>{isLoading ? t('bankAccounts.loading') : error?.message ?? t('bankUi.empty')}</span>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {form === 'new' && (
        <AddBankAccountDialog
          first={accounts.length === 0}
          onClose={() => setForm(null)}
          onSave={(input) =>
            add({ ...input, ownerKind }).then(() => {
              setForm(null)
              setToast(t('bankAccounts.added'))
            })
          }
        />
      )}
      {form && form !== 'new' && (
        <AddBankAccountDialog
          first={false}
          editing={form}
          onClose={() => setForm(null)}
          // Billing has no update endpoint: link the new details, then unlink the old account.
          // Adding first means a failed save never loses the account that still receives payouts.
          onSave={(input) =>
            add({
              ...input,
              ownerKind,
              isDefault: form.isDefault || input.isDefault,
            })
              .then(() => remove(form.id))
              .then(() => {
                setForm(null)
                setToast(t('bankAccounts.updated'))
              })
          }
        />
      )}
      {removing && (
        <Modal
          title={t('bankUi.removeTitle')}
          titleAddon={<HelpTip label={t('bankUi.removeTitle')}>{t('bankAccounts.removeBody')}</HelpTip>}
          bodyClassName="[&_h2]:font-sans [&_h2]:text-xl"
          onClose={() => setRemoving(null)}
          preventClose={busy}
          footer={<button type="button" disabled={busy} aria-busy={busy} onClick={() => confirmRemove(removing)} className="btn bg-danger text-white hover:opacity-90 min-w-40 max-sm:w-full">
            {busy ? <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Trash2 size={16} aria-hidden="true" />}{t(busy ? 'bankUi.removing' : 'bankAccounts.removeConfirm')}
          </button>}
        >
          <div className="mt-5 flex items-center gap-3 rounded-lg bg-sunken p-4"><span className="grid size-10 shrink-0 place-items-center rounded-lg bg-paper text-accent-text"><Landmark size={20} aria-hidden="true" /></span><div className="min-w-0"><div className="font-semibold text-sm">{removing.bankName}<span className="ml-2 font-normal text-fg-muted tabular-nums">•••• {removing.accountLast4}</span></div><div className="mt-1 text-sm text-fg-muted break-words">{removing.accountHolderName}</div></div></div>
        </Modal>
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </section>
  )
}

function formatAccountNumber(value: string) {
  return value.replace(/\D/g, '').slice(0, 19)
}

function AddBankAccountDialog({
  first,
  editing,
  onClose,
  onSave,
}: {
  /** The first account is always the default */
  first: boolean
  /** Prefills the form; the full number is never sent back, so it is typed again */
  editing?: BankAccount
  onClose: () => void
  /** Rejects with the message to show */
  onSave: (input: Omit<NewBankAccount, 'ownerKind'>) => Promise<unknown>
}) {
  const { t } = useTranslation('expert')
  const [bankBin, setBankBin] = useState(editing?.bankBin ?? '')
  const [accountNumber, setAccountNumber] = useState('')
  const numberInput = useRef<HTMLInputElement>(null)
  const composingNumber = useRef(false)
  const numberCaret = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (numberCaret.current !== null && numberInput.current === document.activeElement) {
      numberInput.current?.setSelectionRange(numberCaret.current, numberCaret.current)
      numberCaret.current = null
    }
  })
  const updateNumber = (input: HTMLInputElement) => {
    // Leave the IME draft intact until composition ends; formatting it earlier can lose characters.
    if (composingNumber.current) {
      setAccountNumber(input.value)
      return
    }
    const digitOffset = input.value.slice(0, input.selectionStart ?? input.value.length).replace(/\D/g, '').length
    const formatted = formatAccountNumber(input.value)
    let caret = 0
    let digits = 0
    while (caret < formatted.length && digits < digitOffset) {
      if (/\d/.test(formatted[caret])) digits++
      caret++
    }
    numberCaret.current = caret
    setAccountNumber(formatted)
    // A separator-only edit may leave React state unchanged, so also restore the native selection.
    input.value = formatted
    input.setSelectionRange(caret, caret)
  }
  const [holder, setHolder] = useState(editing?.accountHolderName ?? '')
  const [isDefault, setIsDefault] = useState(editing?.isDefault ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempted, setAttempted] = useState(false)
  const invalidNumber = !/^[0-9]{6,19}$/.test(accountNumber.replace(/\D/g, ''))
  // Money goes to this number: show it back once before saving, like a bank app does
  const [checking, setChecking] = useState(false)

  const submit = () => {
    if (busy || composingNumber.current) return
    const bank = BANKS.find((b) => b.bin === bankBin)
    setAttempted(true)
    if (!bank || invalidNumber || !holder.trim()) return
    if (!checking) return setChecking(true)
    setBusy(true)
    setError(null)
    onSave({
      bankBin: bank.bin,
      bankName: bank.name,
      accountNumber: accountNumber.replace(/\D/g, ''),
      accountHolderName: holder.trim(),
      isDefault: first || isDefault,
    })
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }

  return (
    <Modal
      title={
        checking
          ? t('bankAccounts.checkTitle')
          : editing
            ? t('bankAccounts.editTitle')
            : t('bankAccounts.addTitle')
      }
      size="md"
      bodyClassName="[&_h2]:font-sans [&_h2]:text-xl [&_h2]:font-semibold"
      titleAddon={<HelpTip label={t('bankAccounts.title')}>{t(checking ? 'bankAccounts.checkBody' : 'bankUi.help')}</HelpTip>}
      preventClose={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          {checking && <button
            type="button"
            onClick={() => setChecking(false)}
            disabled={busy}
            className="btn btn-secondary min-h-10 text-sm"
          >
            {t('bankAccounts.edit')}
          </button>}
          <button
            type="submit"
            disabled={busy || !bankBin}
            aria-busy={busy}
            className="btn btn-primary min-h-10 min-w-40 text-sm max-sm:flex-1"
          >
            {busy ? <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : checking ? <Check size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
            {busy
              ? t('bankAccounts.saving')
              : checking
                ? editing?.status === 'VERIFIED'
                  ? t('bankAccounts.reverify')
                  : editing
                    ? t('bankAccounts.confirm')
                    : t('bankAccounts.confirmSave')
                : t('bankUi.continue')}
          </button>
        </>
      }
    >
      {checking ? (
        <div className="mt-5 space-y-4">
          <dl className="rounded-lg bg-sunken grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-4 p-4 text-sm">
            <dt className="text-fg-muted">{t('bankAccounts.bank')}</dt>
            <dd className="text-fg-strong font-semibold">
              {BANKS.find((b) => b.bin === bankBin)?.name}
            </dd>
            <dt className="text-fg-muted">{t('bankAccounts.accountNumber')}</dt>
            <dd className="text-fg-strong text-base font-semibold tabular-nums break-all">
              {formatAccountNumber(accountNumber)}
            </dd>
            <dt className="text-fg-muted">{t('bankAccounts.holder')}</dt>
            <dd className="text-fg-strong font-semibold">{holder.trim()}</dd>
          </dl>
          {error && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          <CustomSelect
            floating
            triggerClassName="aria-expanded:border-border-control! focus-visible:border-border-control! focus:outline-none! focus:shadow-none!"
            menuClassName="border-0! max-h-[min(13rem,32dvh)]! shadow-lg! [&>li]:min-h-9 [&>li]:py-2 [&>li]:text-sm"
            className="[&>span:first-child]:mb-1.5 [&>span:first-child]:block [&>span:first-child]:text-sm [&>span:first-child]:font-semibold"
            label={t('bankAccounts.bank')}
            placeholder={t('bankAccounts.pickBank')}
            value={bankBin}
            onChange={(value) => {
              setBankBin(value)
              setError(null)
            }}
            options={BANKS.map(({ bin, name }) => ({
              value: bin,
              label: name,
            }))}
            disabled={busy}
            triggerLeading={<Landmark size={16} aria-hidden="true" />}
          />
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            <span className="flex items-center gap-1.5">{t('bankAccounts.accountNumber')}<RequiredMark /><HelpTip label={t('bankAccounts.accountNumber')}>{editing ? t('bankUi.editNumber', { last4: editing.accountLast4 }) : t('bankUi.numberHelp')}</HelpTip></span>
            <input
              required
              autoComplete="off"
              disabled={busy}
              ref={numberInput}
              lang="en"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              placeholder={t('bankUi.numberPlaceholder')}
              inputMode="numeric"
              pattern="[0-9]{6,19}"
              aria-invalid={attempted && invalidNumber}
              value={accountNumber}
              onCompositionStart={() => { composingNumber.current = true }}
              onCompositionEnd={(e) => { composingNumber.current = false; updateNumber(e.currentTarget) }}
              onChange={(e) => updateNumber(e.currentTarget)}
              className={`${inputCls} num`}
            />
            {attempted && invalidNumber && <span role="alert" className="text-danger text-sm">{t('bankAccounts.invalidNumber')}</span>}
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            <span className="flex items-center gap-1.5">{t('bankAccounts.holder')}<RequiredMark /><HelpTip label={t('bankAccounts.holder')}>{t('bankUi.holderHelp')}</HelpTip></span>
            <input
              required
              disabled={busy}
              autoComplete="off"
              placeholder={t('bankUi.holderPlaceholder')}
              maxLength={128}
              aria-invalid={attempted && !holder.trim()}
              value={holder}
              onChange={(e) => setHolder(e.target.value)}
              className={inputCls}
            />
            {attempted && !holder.trim() && <span role="alert" className="text-danger text-sm">{t('bankAccounts.missingHolder')}</span>}
          </label>
          {!first && (
            <label className="flex items-center gap-2.5 rounded-lg bg-sunken px-3 py-3 text-sm">
              <input
                type="checkbox"
                disabled={busy}
                className="size-4 accent-accent"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              {t('bankAccounts.makeDefault')}
            </label>
          )}

        </div>
      )}
    </Modal>
  )
}
