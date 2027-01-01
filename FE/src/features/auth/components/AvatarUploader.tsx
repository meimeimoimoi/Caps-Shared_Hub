import { Toast } from '@/components/ui/feedback/toast'
import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, Check, LoaderCircle } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { authApi } from '../api/authApi'

const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_BYTES = 2 * 1024 * 1024

interface AvatarUploaderProps {
  name: string
  client?: boolean
  avatarUrl?: string
  /** Uploaded avatar URL; null removes the picture. */
  onChange: (avatarUrl: string | null) => void
  /** Who the account is (name, email, role), shown between the picture and its buttons */
  children?: ReactNode
}

/** Use the first two name parts, matching AppAccountMenu. */
const initialsOf = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()

/* Validate avatar type and size before uploading or removing it. */
export function AvatarUploader({
  name,
  avatarUrl,
  onChange,
  children,
  client = false,
}: AvatarUploaderProps) {
  const { t } = useTranslation('auth')
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const run = (action: Promise<string | null>, message: string) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    action
      .then((url) => {
        onChange(url)
        setNotice(message)
      })
      .catch((e: Error) => setActionError(e.message))
      .finally(() => setBusy(false))
  }

  const pick = (file?: File) => {
    if (!file) return
    if (!TYPES.includes(file.type)) return setError(t('avatar.typeError'))
    if (file.size > MAX_BYTES) return setError(t('avatar.sizeError'))
    run(authApi.uploadAvatar(file), t('avatar.updated'))
  }

  return (
    <div>
      <div className={client ? "grid grid-cols-[4rem_minmax(0,1fr)] items-center gap-4 sm:flex sm:flex-wrap" : "flex flex-wrap items-center gap-4"}>
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={t('avatar.alt', { name })}
            className="size-16 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="bg-accent-soft text-accent-text grid size-16 shrink-0 place-items-center rounded-full text-lg font-semibold"
          >
            {initialsOf(name)}
          </span>
        )}
        <div className="min-w-0 flex-1">{children}</div>
        {/* Picture actions at the right edge; the accepted formats sit in the HelpTip */}
        <div className={client ? "col-span-2 flex items-center justify-end gap-1.5 sm:col-auto" : "flex items-center gap-1.5"}>
          {avatarUrl && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(
                  authApi.removeAvatar().then(() => null),
                  t('avatar.removed')
                )
              }
              className="btn btn-ghost h-9 px-3 text-sm"
            >
              {t('avatar.remove')}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className={`btn btn-press btn-secondary h-9 px-3 text-sm ${client ? 'min-w-36' : ''}`}
          >
            {busy && client ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <Camera size={16} aria-hidden="true" />}
            {busy && !client
              ? t('avatar.uploading')
              : avatarUrl
                ? t('avatar.change')
                : t('avatar.upload')}
          </button>
          <HelpTip label={t('avatar.upload')}>{t('avatar.hint')}</HelpTip>
        </div>
      </div>
      {actionError && <Toast message={{ tone: 'error', text: actionError }} onDone={() => setActionError(null)} />}
      {error && (
        <p role="alert" className="text-danger text-caption mt-2">
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="text-success text-caption mt-2 flex items-center gap-1"
        >
          <Check size={13} aria-hidden="true" />
          {notice}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept={TYPES.join(',')}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          pick(e.target.files?.[0])
          e.target.value = '' // Allow selecting the same file again.
        }}
      />
    </div>
  )
}
