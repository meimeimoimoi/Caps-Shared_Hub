import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Landmark, Pencil, Plus, Trash2 } from 'lucide-react'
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
  'border-border-control rounded-lg bg-paper h-control w-full border px-3 text-base font-normal focus:border-fg-strong focus:outline-none!'

// Staff verify each account once; payouts only go to VERIFIED ones
const STATUS_CLASS: Record<BankAccount['status'], string> = {
  UNVERIFIED: 'ep-status-paused',
  VERIFIED: 'ep-status-ready',
  REJECTED: 'ep-status-danger',
}

/* Accounts that receive payouts: billing stores the number encrypted and shows only its last 4 digits.
   ownerKind says which page this is, so staff review it with the experts' or the clients' accounts */
export function BankAccountsSection({
  ownerKind,
}: {
  ownerKind: BankAccountOwnerKind
}) {
  const { t } = useTranslation('expert')
  const { accounts, isLoading, error, add, remove } = useBankAccounts()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<BankAccount | null>(null)
  const [removing, setRemoving] = useState<BankAccount | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const full = accounts.length >= MAX_ACCOUNTS

  const confirmRemove = (account: BankAccount) => {
    setBusy(true)
    remove(account.id)
      .then(() => setToast(t('bankAccounts.removed')))
      .catch((e: Error) => setToast(e.message))
      .finally(() => {
        setBusy(false)
        setRemoving(null)
      })
  }

  return (
    <section className="mt-8" aria-labelledby="bank-accounts">
      <div className="ep-cases-toolbar">
        <h3 id="bank-accounts">{t('bankAccounts.title')}</h3>
        <div className="ep-heading-actions">
          <button
            type="button"
            className="ep-button"
            disabled={full}
            title={
              full
                ? t('bankAccounts.limit', { count: MAX_ACCOUNTS })
                : undefined
            }
            onClick={() => setAdding(true)}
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
              <th>{t('bankAccounts.bank')}</th>
              <th>{t('bankAccounts.accountNumber')}</th>
              <th>{t('bankAccounts.holder')}</th>
              <th>
                <span className="sr-only">{t('bankAccounts.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id}>
                <td className="text-sm font-medium">
                  {a.bankName}
                  {a.isDefault && (
                    <span className="ep-status ep-status-ready ml-2">
                      {t('bankAccounts.default')}
                    </span>
                  )}
                </td>
                <td className="font-mono text-xs">•••• {a.accountLast4}</td>
                <td className="text-xs">
                  {a.accountHolderName}
                  <span
                    className={`ep-status ${STATUS_CLASS[a.status] ?? 'ep-status-neutral'} ml-2`}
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
                  <button
                    type="button"
                    className="ep-button mr-2"
                    onClick={() => setEditing(a)}
                    aria-label={t('bankAccounts.editLabel', {
                      account: `${a.bankName} ${a.accountLast4}`,
                    })}
                  >
                    <Pencil size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="ep-button"
                    onClick={() => setRemoving(a)}
                    aria-label={t('bankAccounts.removeLabel', {
                      account: `${a.bankName} ${a.accountLast4}`,
                    })}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
            {accounts.length === 0 && (
              <tr>
                <td colSpan={4} className="text-xs">
                  {isLoading
                    ? t('bankAccounts.loading')
                    : (error?.message ?? t('bankAccounts.empty'))}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {adding && (
        <AddBankAccountDialog
          first={accounts.length === 0}
          onClose={() => setAdding(false)}
          onSave={(input) =>
            add({ ...input, ownerKind }).then(() => {
              setAdding(false)
              setToast(t('bankAccounts.added'))
            })
          }
        />
      )}
      {editing && (
        <AddBankAccountDialog
          first={false}
          editing={editing}
          onClose={() => setEditing(null)}
          // Billing has no update endpoint: link the new details, then unlink the old account.
          // Adding first means a failed save never loses the account that still receives payouts.
          onSave={(input) =>
            add({
              ...input,
              ownerKind,
              isDefault: editing.isDefault || input.isDefault,
            })
              .then(() => remove(editing.id))
              .then(() => {
                setEditing(null)
                setToast(t('bankAccounts.updated'))
              })
          }
        />
      )}
      {removing && (
        <Modal
          title={t('bankAccounts.removeTitle', {
            account: `${removing.bankName} ${removing.accountLast4}`,
          })}
          description={t('bankAccounts.removeBody')}
          onClose={() => setRemoving(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setRemoving(null)}
                className="btn btn-press btn-secondary"
              >
                {t('bankAccounts.cancel')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => confirmRemove(removing)}
                className="btn btn-press bg-danger text-paper"
              >
                {t('bankAccounts.removeConfirm')}
              </button>
            </>
          }
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </section>
  )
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
  const [holder, setHolder] = useState(editing?.accountHolderName ?? '')
  const [isDefault, setIsDefault] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Money goes to this number: show it back once before saving, like a bank app does
  const [checking, setChecking] = useState(false)

  const submit = () => {
    const bank = BANKS.find((b) => b.bin === bankBin)
    if (!bank) return setError(t('bankAccounts.pickBank'))
    if (!checking) return setChecking(true)
    setBusy(true)
    setError(null)
    onSave({
      bankBin: bank.bin,
      bankName: bank.name,
      accountNumber,
      accountHolderName: holder,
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
      bodyClassName="hide-scrollbar [&_h2]:font-sans [&_h2]:font-semibold"
      preventClose={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <button
            type="button"
            onClick={checking ? () => setChecking(false) : onClose}
            disabled={busy}
            className="btn btn-press btn-secondary h-9! min-h-9! px-3! text-sm!"
          >
            {checking ? t('bankAccounts.edit') : t('bankAccounts.cancel')}
          </button>
          <button
            type="submit"
            disabled={busy || !bankBin}
            className="btn btn-press btn-primary h-9! min-h-9! px-3! text-sm!"
          >
            {busy
              ? t('bankAccounts.saving')
              : checking
                ? editing?.status === 'VERIFIED'
                  ? t('bankAccounts.reverify')
                  : editing
                    ? t('bankAccounts.confirm')
                    : t('bankAccounts.confirmSave')
                : t('bankAccounts.save')}
          </button>
        </>
      }
    >
      {checking ? (
        <div className="space-y-4">
          <p className="text-sm">{t('bankAccounts.checkBody')}</p>
          <dl className="rounded-control bg-sunken grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 p-4 text-sm">
            <dt className="text-fg-muted">{t('bankAccounts.bank')}</dt>
            <dd className="text-fg-strong font-semibold">
              {BANKS.find((b) => b.bin === bankBin)?.name}
            </dd>
            <dt className="text-fg-muted">{t('bankAccounts.accountNumber')}</dt>
            <dd className="num text-fg-strong text-base font-semibold tracking-wider">
              {accountNumber.replace(/[\s-]/g, '')}
            </dd>
            <dt className="text-fg-muted">{t('bankAccounts.holder')}</dt>
            <dd className="text-fg-strong font-semibold">{holder.trim()}</dd>
          </dl>
          {error && (
            <p
              role="alert"
              className="bg-danger-soft text-danger rounded-lg px-3 py-2 text-sm"
            >
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-5 pt-2">
          <CustomSelect
            inlineMenu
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
            {t('bankAccounts.accountNumber')}
            <input
              required
              inputMode="numeric"
              pattern="[0-9 \-]{6,24}"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              className={`${inputCls} num`}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold">
            {t('bankAccounts.holder')}
            <input
              required
              maxLength={128}
              value={holder}
              onChange={(e) => setHolder(e.target.value)}
              className={inputCls}
            />
          </label>
          {!first && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              {t('bankAccounts.makeDefault')}
            </label>
          )}
          {error && (
            <p
              role="alert"
              className="bg-danger-soft text-danger rounded-lg px-3 py-2 text-sm"
            >
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
