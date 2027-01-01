import { ApiError, refreshAccessToken } from '@/lib/api-client'
import { usePublicationUpdates } from '@/features/legal/usePublicationUpdates'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { usePageTitle } from '@/hooks/usePageTitle'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import {
  ArrowLeft, BookOpen, CalendarDays, ChevronRight, CircleCheck, CreditCard,
  FileSignature, FileText, Handshake, History, LockKeyhole, Scale,
  ShieldCheck, Sparkles, RefreshCw, CircleMinus,
} from 'lucide-react'
import { BrandLogo } from '@/components/ui/display/brand-logo'
import { LanguageSwitcher } from '@/components/ui/layout/language-switcher'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/features/auth'
import { staffHomePath } from '@/features/auth/utils/permissions'
import {
  acceptLegal,
  original,
  readLegal,
  type Kind,
  kinds,
  legalPath,
} from '@/features/legal/api/legal'
import { LegalPaper } from '@/features/legal/LegalPaper'
import { SERVICE_CONTRACT_VERSION } from '@/features/review-case/api/reviewCaseApi'
import { useEffect, useState } from 'react'

const documentIcons = {
  terms: FileText,
  privacy: ShieldCheck,
  contract: FileSignature,
  'expert-agreement': Handshake,
  guide: BookOpen,
  payments: CreditCard,
  nda: LockKeyhole,
  'ai-terms': Sparkles,
  complaints: Scale,
}

export default function LegalPage({ kind }: { kind: Kind }) {
  const { t, i18n } = useTranslation('legal')
  const lang = i18n.language.startsWith('vi') ? 'vi' : 'en'
  const vi = lang === 'vi'
  const signedIn = useAuthStore((s) => s.isAuthenticated)
  const user = useAuthStore((s) => s.user)
  const scope = useAuthStore((s) => s.sessionScope)
  const [params] = useSearchParams()
  const pinned =
    import.meta.env.DEV && kind === 'contract' ? params.get('signed') : null
  // Only the current version's text ships with the app; an older base version (1.3) has no copy to show
  const base = pinned === SERVICE_CONTRACT_VERSION
  const archive = pinned?.match(/^\d+\.\d+\.([1-9]\d*)$/)?.[1]
  const [selected, select] = useState(params.get('revision') ?? '')
  const query = useQuery({
    queryKey: ['legal', kind, scope, signedIn, pinned],
    queryFn: () =>
      readLegal(
        kind,
        archive ? `/archive/${Number(archive)}` : signedIn ? '/mine' : ''
      ),
    enabled: import.meta.env.DEV && !base,
    refetchOnWindowFocus: 'always',
    // Retry a transient read once, never an acceptance or a rejected session.
    retry: (count, error) => count === 0 && error instanceof ApiError &&
      (!error.status || error.status === 429 || error.status >= 500),
    retryDelay: (_, error) => error instanceof ApiError && error.status === 429
      ? Math.max(1000, (error.retryAt ?? Date.now() + 60_000) - Date.now())
      : 1500,
    gcTime: 0,
  })
  const inactive = query.error instanceof ApiError && query.error.code === 'LEGAL_INACTIVE'
  const data = inactive ? undefined : query.data
  const { refetch } = query
  usePublicationUpdates(!pinned, refetch, kind)

  // Scheduled publications can take effect without another write.
  useEffect(() => {
    if (pinned || !data) return
    const now = Date.now()
    const next = Math.min(...data.versions.map(v => Date.parse(v.effectiveAt ?? '')).filter(t => t > now))
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => void refetch(), Math.min(next - now + 500, 2147483647))
    return () => clearTimeout(timer)
  }, [data, pinned, refetch, query.dataUpdatedAt])
  const version =
    data?.versions.find((v) => v.id === (selected || data.currentId)) ??
    data?.versions.find((v) => v.id === data.currentId)
  const { title, intro, sections, markup } = (version?.copy ?? original(kind))[
    lang
  ]
  const client = useQueryClient()
  const accept = useMutation({
    onSuccess: () =>
      client.invalidateQueries({ queryKey: ['private', 'legal-notices'] }),
    mutationFn: (id: string) => acceptLegal(kind, id, lang),
    onSettled: () => query.refetch(),
  })

  const formatDate = (date: string) =>
    new Date(date).toLocaleDateString(vi ? 'vi-VN' : 'en-US', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  const versionLabel = vi ? 'Phiên bản' : 'Version'
  const requiresConsent = !pinned && version?.requireAcceptance && version.id === data?.currentId
  const needsSession = !!requiresConsent && !signedIn && !query.isError
  useEffect(() => {
    if (!needsSession) return
    // A background tab may have missed the sign-in broadcast. Check the cookie once on return.
    const restore = () => {
      if (document.hidden) return
      document.removeEventListener('visibilitychange', restore)
      const session = useAuthStore.getState()
      if (!session.isAuthenticated && session.sessionScope === scope)
        void refreshAccessToken().catch(() => undefined)
    }
    document.addEventListener('visibilitychange', restore)
    return () => document.removeEventListener('visibilitychange', restore)
  }, [needsSession, scope, version?.id])
  const confirmation = requiresConsent && signedIn && user && !(kind === 'terms' && staffHomePath(user)) && !query.isError
    ? data
    : null
  const acceptedAt = confirmation?.acceptedAt
  const DocumentIcon = documentIcons[kind]

  usePageTitle(title)
  if (pinned && !base && (!archive || !version))
    return (
      <main className="p-8" role="status">
        {query.isLoading
          ? '…'
          : vi
            ? 'Không tìm thấy phiên bản đã ký.'
            : 'Signed version unavailable.'}
      </main>
    )

  return (
    <div className="bg-surface text-text-strong min-h-svh px-5 text-[16px] sm:px-10">
      <header className="border-border mx-auto flex min-h-20 max-w-[1200px] flex-wrap items-center justify-between gap-4 border-b py-4 sm:min-h-24">
        <Link
          to="/"
          aria-label="Shared Hub"
          className="focus-visible:outline-accent-text rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4"
        >
          <BrandLogo className="h-10 w-[152px] sm:h-12 sm:w-[184px]" />
        </Link>
        <LanguageSwitcher />
      </header>
      <main className={inactive ? 'mx-auto w-full max-w-[960px] py-5 sm:py-7' : 'mx-auto w-full max-w-[1200px] py-7 sm:py-10'}>
        <Link
          to="/"
          className="text-fg-muted hover:text-accent-text mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-medium transition-colors"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t('home')}
        </Link>
        {query.isError && !inactive && (
          <p role="alert">
            {vi
              ? 'Không xác minh được phiên bản hiện hành. Nội dung chỉ để tham khảo.'
              : 'Version unavailable. For reference only.'}
          </p>
        )}
        {!inactive && !version && !intro && !query.isLoading && (
          <p role="status">
            {vi ? 'Chưa có bản đang áp dụng.' : 'No effective version yet.'}
          </p>
        )}
        {pinned && (
          <p className="mb-4 font-semibold">
            {vi ? 'Phiên bản hợp đồng' : 'Contract version'} {pinned}
          </p>
        )}
        {!pinned && !!data?.versions.length && (
          <div className="border-border-subtle mb-6 flex flex-wrap items-center gap-x-5 gap-y-3 border-b pb-5">
            <CustomSelect<string>
              label={versionLabel}
              className="w-full min-w-0 sm:w-96 [&>span:first-child]:sr-only"
              triggerClassName="text-sm font-medium"
              triggerLeading={<History size={17} className="text-accent-text shrink-0" aria-hidden />}
              value={version?.id ?? ''}
              onChange={select}
              options={[
                ...(!data.currentId
                  ? [{ value: '', label: vi ? 'Bản mặc định' : 'Default version' }]
                  : []),
                ...data.versions.map((v) => {
                  const status = query.isError
                    ? (vi ? 'Chưa xác minh' : 'Unverified')
                    : v.id === data.currentId
                    ? (vi ? 'Hiện hành' : 'Current')
                    : (vi ? 'Sắp áp dụng' : 'Upcoming')
                  const date = v.effectiveAt ? ' · ' + formatDate(v.effectiveAt) : ''
                  return {
                    value: v.id,
                    label: `${versionLabel} ${v.version} · ${status}${date}`,
                  }
                }),
              ]}
            />
            {version?.publishedAt && (
              <span className="text-fg-muted inline-flex items-center gap-2 text-sm">
                <CalendarDays size={16} aria-hidden />
                {vi ? 'Công bố ngày' : 'Published'}
                <time className="text-fg-strong font-medium tabular-nums" dateTime={version.publishedAt}>
                  {formatDate(version.publishedAt)}
                </time>
              </span>
            )}
            {acceptedAt && (
              <div role="status" className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:ml-auto print:hidden">
                <span className="text-success inline-flex items-center gap-1.5 font-semibold">
                  <CircleCheck size={17} aria-hidden />
                  {vi ? 'Đã xác nhận' : 'Confirmed'}
                </span>
                <time dateTime={acceptedAt} className="text-fg-muted whitespace-nowrap tabular-nums">
                  {formatDate(acceptedAt)}{' '}
                  {new Date(acceptedAt).toLocaleTimeString(vi ? 'vi-VN' : 'en-US', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                    hourCycle: 'h23',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </time>
              </div>
            )}
          </div>
        )}
        {query.isLoading ? (
          <div role="status" className="text-fg-muted grid min-h-56 place-items-center text-sm">
            {vi ? 'Đang tải văn bản…' : 'Loading document…'}
          </div>
        ) : inactive ? (
          <section className="border-border-subtle bg-sunken flex flex-col items-center gap-5 rounded-2xl border px-5 py-8 text-center sm:flex-row sm:px-8 sm:py-9 sm:text-left">
            <div aria-hidden className="bg-paper text-accent-text relative grid size-16 shrink-0 place-items-center rounded-2xl shadow-sm">
              <DocumentIcon size={32} strokeWidth={1.6} />
              <CircleMinus size={23} className="bg-paper absolute right-1 bottom-1 rounded-full" />
            </div>
            <div role="status" className="min-w-0 flex-1">
              <h1 className="font-sans text-2xl font-bold tracking-tight">{title}</h1>
              <p className="text-fg mt-2 text-sm leading-6">
                {vi ? 'Văn bản này hiện không áp dụng. Bạn chưa thể xem hoặc xác nhận nội dung.' : 'This document is not in effect. Viewing and acceptance are unavailable.'}
              </p>
            </div>
            <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()}
              className="bg-paper border-border-control text-fg-muted action-hover inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-4 text-sm font-semibold motion-safe:transition-colors disabled:cursor-wait">
              <RefreshCw size={16} aria-hidden className={query.isFetching ? 'motion-safe:animate-spin' : ''} />
              {vi ? 'Kiểm tra lại' : 'Check again'}
            </button>
          </section>
        ) : markup ? (
          <div className="legal-print">
            <LegalPaper html={markup} label={title} />
          </div>
        ) : (
          <>
            <h1 className="font-serif text-[32px] leading-[1.2] text-balance sm:text-[44px]">
              {title}
            </h1>
            <p className="text-text-muted mt-4 text-[16px] leading-7 sm:text-[17px]">
              {intro}
            </p>
            <div className="mt-8 space-y-7">
              {sections.map((section, index) => (
                <section key={index}>
                  <h2 className="text-[20px] leading-7 font-semibold sm:text-[22px]">
                    {section.title}
                  </h2>
                  <p className="text-text-muted mt-2 text-[16px] leading-[1.75] whitespace-pre-line sm:text-[17px]">
                    {section.body}
                  </p>
                </section>
              ))}
            </div>
          </>
        )}
        {needsSession && (
          <div className="mt-8 flex justify-end print:hidden">
            <Link to="/login" state={{ from: legalPath(kind) }} className="btn btn-primary">
              {vi ? 'Đăng nhập để xác nhận' : 'Sign in to confirm'}
            </Link>
          </div>
        )}
        {query.isError && !inactive && !pinned && (
          <div className="mt-8 flex justify-end print:hidden">
            <button className="btn btn-outline" disabled={query.isFetching} onClick={() => void refetch()}>
              <RefreshCw size={16} aria-hidden />
              {vi ? 'Kiểm tra lại' : 'Check again'}
            </button>
          </div>
        )}
        {confirmation && version && !acceptedAt && (
            <div className="mt-8 grid justify-items-end">
                <button
                  className="btn btn-primary"
                  disabled={accept.isPending}
                  onClick={() => accept.mutate(version.id)}
                >
                  {vi
                    ? 'Tôi đồng ý với phiên bản thử nghiệm'
                    : 'I agree to this demo version'}{' '}
                  {version.version}
                </button>
              {accept.isError && (
                <p role="alert">
                  {vi
                    ? 'Chưa ghi nhận. Hãy kiểm tra lại phiên bản.'
                    : 'Confirmation failed. Check the version.'}
                </p>
              )}
            </div>
          )}
        <nav
          className={inactive ? 'mt-8 print:hidden' : 'border-border mt-10 border-t pt-6 print:hidden'}
          aria-labelledby="legal-nav-title"
        >
          <h2 id="legal-nav-title" className="text-fg-strong mb-3 font-sans text-lg font-semibold">
            {inactive ? (vi ? 'Văn bản pháp lý khác' : 'Other legal documents') : (vi ? 'Văn bản pháp lý' : 'Legal documents')}
          </h2>
          <ul className={inactive ? 'grid gap-x-7 sm:grid-cols-2 [&>li]:border-b [&>li]:border-border-subtle' : `grid gap-x-4 gap-y-1 sm:grid-cols-2 ${import.meta.env.DEV ? 'lg:grid-cols-3' : ''}`}>
            {(import.meta.env.DEV ? kinds : kinds.slice(0, 4)).map((page) => {
              const Icon = documentIcons[page]
              const active = page === kind
              if (inactive && active) return null
              return (
                <li key={page}>
                  <Link
                    to={legalPath(page)}
                    aria-current={active ? 'page' : undefined}
                    className="group text-fg hover:bg-sunken hover:text-fg-strong aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-text focus-visible:outline-accent flex h-full min-h-12 items-center gap-3 rounded-lg px-3 py-3 text-sm leading-5 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 motion-safe:transition-colors"
                  >
                    <Icon size={18} aria-hidden className="group-hover:text-accent-text shrink-0" />
                    {original(page)[lang].title}
                    {!active && (
                      <ChevronRight size={16} aria-hidden className="text-fg-muted group-hover:text-accent-text ml-auto shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
                    )}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>
      </main>
    </div>
  )
}
