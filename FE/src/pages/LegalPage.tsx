import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { usePageTitle } from '@/hooks/usePageTitle'
import { ArrowLeft } from 'lucide-react'
import { BrandLogo } from '@/components/ui/display/brand-logo'
import { LanguageSwitcher } from '@/components/ui/layout/language-switcher'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/features/auth'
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
import { useState } from 'react'

export default function LegalPage({ kind }: { kind: Kind }) {
  const { t, i18n } = useTranslation('legal')
  const lang = i18n.language.startsWith('vi') ? 'vi' : 'en'
  const vi = lang === 'vi'
  const signedIn = useAuthStore((s) => s.isAuthenticated)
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
    refetchInterval: 60000,
    retry: false,
    gcTime: 0,
  })
  const data = query.data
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
      <main className="mx-auto w-full max-w-[1200px] py-7 sm:py-10">
        <Link
          to="/"
          className="text-accent-text mb-5 inline-flex min-h-11 items-center gap-2 text-[14px] underline underline-offset-4"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t('home')}
        </Link>
        {query.isError && (
          <p role="alert">
            {vi
              ? 'Không xác minh được phiên bản hiện hành. Nội dung chỉ để tham khảo.'
              : 'Version unavailable. For reference only.'}
          </p>
        )}
        {!version && !intro && !query.isLoading && (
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
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <select
              aria-label={vi ? 'Phiên bản' : 'Version'}
              className="rounded-lg border p-2"
              value={version?.id ?? ''}
              onChange={(e) => select(e.target.value)}
            >
              {!data.currentId && (
                <option value="">
                  {vi ? 'Bản mặc định' : 'Default version'}
                </option>
              )}
              {data.versions.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version} ·{' '}
                  {v.id === data.currentId
                    ? vi
                      ? 'Hiện hành'
                      : 'Current'
                    : vi
                      ? 'Sắp áp dụng'
                      : 'Upcoming'}{' '}
                  ·{' '}
                  {new Date(v.effectiveAt!).toLocaleDateString(
                    vi ? 'vi-VN' : 'en-US',
                    { timeZone: 'Asia/Ho_Chi_Minh' }
                  )}
                </option>
              ))}
            </select>
            {version?.publishedAt && (
              <span>
                {vi ? 'Công bố ngày ' : 'Published '}
                {new Date(version.publishedAt).toLocaleDateString(
                  vi ? 'vi-VN' : 'en-US',
                  { timeZone: 'Asia/Ho_Chi_Minh' }
                )}
              </span>
            )}
          </div>
        )}
        {markup ? (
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
        {!pinned &&
          signedIn &&
          !query.isError &&
          version &&
          version.id === data?.currentId && (
            <div className="mt-8">
              {data.acceptedAt ? (
                <p role="status">
                  {vi ? 'Đã xác nhận lúc ' : 'Confirmed '}
                  {new Date(data.acceptedAt).toLocaleString()}
                </p>
              ) : (
                <button
                  className="btn btn-primary"
                  disabled={accept.isPending}
                  onClick={() => accept.mutate(version.id)}
                >
                  {vi
                    ? 'Tôi đồng ý với phiên bản thử nghiệm'
                    : 'I agree to this demo version'}{' '}
                  v{version.version}
                </button>
              )}
              {accept.isError && !data.acceptedAt && (
                <p role="alert">
                  {vi
                    ? 'Chưa ghi nhận. Hãy kiểm tra lại phiên bản.'
                    : 'Confirmation failed. Check the version.'}
                </p>
              )}
            </div>
          )}
        <nav
          className="border-border mt-10 flex flex-wrap gap-x-6 gap-y-2 border-t pt-5 text-[15px]"
          aria-label={title}
        >
          {(import.meta.env.DEV ? kinds : kinds.slice(0, 4)).map((page) => (
            <Link
              key={page}
              to={legalPath(page)}
              aria-current={page === kind ? 'page' : undefined}
              className="text-accent-text inline-flex min-h-11 items-center underline underline-offset-4"
            >
              {original(page)[lang].title}
            </Link>
          ))}
        </nav>
      </main>
    </div>
  )
}
