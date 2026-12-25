import type { ExpertBio } from '@/features/expert-bio/types'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import {
  ArrowLeft,
  ChevronRight,
  BadgeCheck,
  Lock,
  Info,
  RotateCw,
  ShieldCheck,
  Star,
  UserX,
  WifiOff,
} from 'lucide-react'
import { ApiError } from '@/lib/api-client'
import { isExpertDemo } from '@/lib/expert-data-source'
import { useAuthStore } from '@/features/auth/store/authStore'
import { useExpertContext } from '@/features/expert-context/hooks/useExpertContext'
import { useApprovedExpert } from '@/features/expert-context/hooks/useApprovedExpert'
import { useFormatters } from '@/hooks/useFormatters'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { MarketplaceFrame } from '@/features/marketplace/components/MarketplaceFrame'
import {
  AvailabilityTag,
  Avatar,
} from '@/features/marketplace/components/ListingParts'
import { useSlaLabel } from '@/features/marketplace/hooks/useSlaLabel'
import { useServiceText } from '@/features/marketplace/hooks/useServiceText'
import { useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import {
  useMarketplace,
  usePublicExpert,
} from '@/features/marketplace/hooks/useMarketplace'
import {
  featuredExperts,
  initialsOf,
  priceRange,
  typePrices,
} from '@/features/marketplace/model'
import { useDocumentTypes } from '@/features/marketplace/hooks/useDocumentTypes'
import { FeaturedExperts } from '@/features/marketplace/components/FeaturedExperts'
import profilePhoto from '@/assets/generated/expert-profile-workspace.png'

/* The expert's single public profile: opened from the Marketplace ("Xem hồ sơ", "Gửi yêu cầu" with
   #gui-yeu-cau) and from the expert's "Xem trang công khai" button. It uses the same ExpertBio contract
   as the bio editor preview; in API mode it comes from the public marketplace endpoint. */

const REQUEST_ID = 'gui-yeu-cau'

type Service = ExpertBio['services'][number]

function ProfileHead({
  bio,
  marketplaceHref,
}: {
  bio: ExpertBio
  marketplaceHref: string
}) {
  const { t } = useTranslation('marketplace')
  const format = useFormatters()
  const listing = bio.listing
  return (
    <header className="mk-head mk-head-profile">
      <figure className="mk-plate" aria-hidden="true">
        <img
          src={profilePhoto}
          alt=""
          width="1672"
          height="941"
          decoding="async"
        />
      </figure>
      <div className="wrap">
        <nav className="mk-crumbs" aria-label={t('profile.breadcrumb')}>
          <Link className="mk-back" to={marketplaceHref}>
            <span className="mk-back-icon" aria-hidden="true">
              <ArrowLeft size={15} />
            </span>
            {t('profile.back')}
          </Link>
          <ChevronRight size={16} aria-hidden="true" />
          <span aria-current="page">{bio.displayName}</span>
        </nav>
        <div className="mk-person">
          <Avatar
            src={bio.avatarUrl}
            text={initialsOf(bio.displayName)}
            large
          />
          <div className="mk-person-text">
            <h1>{bio.displayName}</h1>
            {bio.headline && <p className="mk-lead">{bio.headline}</p>}
            {listing?.eligibleSince && (
              <p className="mk-eligible">
                <ShieldCheck size={16} aria-hidden="true" />
                {t('profile.verifiedSince', {
                  date: format.dateOnly(listing.eligibleSince),
                })}
              </p>
            )}
          </div>
        </div>

        <dl className="mk-stats">
          {listing && listing.reviews > 0 && (
            <div>
              <dt>{t('row.reviews', { count: listing.reviews })}</dt>
              <dd>
                <Star size={18} aria-hidden="true" className="mk-star" />
                {format.number(listing.rating, { minimumFractionDigits: 2 })}
              </dd>
            </div>
          )}
          {listing?.completedCases != null && (
            <div>
              <dt>{t('profile.casesLabel')}</dt>
              <dd>{format.number(listing.completedCases)}</dd>
            </div>
          )}
          {bio.yearsOfExperience > 0 && (
            <div>
              <dt>{t('profile.yearsLabel')}</dt>
              <dd>{format.number(bio.yearsOfExperience)}</dd>
            </div>
          )}
          {listing?.credential && (
            <div className="mk-stat-text">
              <dt>{t('profile.credential')}</dt>
              <dd>{listing.credential}</dd>
            </div>
          )}
          {bio.location && (
            <div className="mk-stat-text">
              <dt>{t('profile.location')}</dt>
              <dd>{bio.location}</dd>
            </div>
          )}
        </dl>
      </div>
    </header>
  )
}

function ServiceList({
  bio,
  picked,
  onPick,
}: {
  bio: ExpertBio
  picked: string | undefined
  onPick: (serviceId: string) => void
}) {
  const { t } = useTranslation('marketplace')
  const format = useFormatters()
  const sla = useSlaLabel()
  const text = useServiceText()
  // Demo listing shows the full catalog: services without Gate 2 stay visible but cannot be picked.
  const catalog: Service[] = bio.listing?.catalog
    ? bio.listing.catalog.map(
        (c) =>
          bio.services.find((s) => s.serviceId === c.serviceId) ?? {
            ...c,
            price: null,
          }
      )
    : bio.services
  return (
    <fieldset className="mk-offers">
      <legend className="sr-only">{t('profile.servicesTitle')}</legend>
      {catalog.map((s, index) => {
        const approved = s.price != null
        const on = approved && s.serviceId === picked
        return (
          <label
            key={s.serviceId}
            className="mk-offer"
            data-on={on}
            data-approved={approved}
            style={{ '--i': index } as CSSProperties}
          >
            <input
              type="radio"
              name="profile-service"
              checked={on}
              disabled={!approved}
              onChange={() => onPick(s.serviceId)}
            />
            <span className="mk-offer-main">
              <span className="mk-offer-name">
                {text.name(s.serviceId, s.serviceName)}
              </span>
              {text.deliverable(s.serviceId) && (
                <span className="mk-offer-desc">
                  {text.deliverable(s.serviceId)}
                </span>
              )}
              {approved && s.approvedAt && (
                <span className="mk-offer-gate">
                  <BadgeCheck size={15} aria-hidden="true" />
                  {t('profile.approvedOn', {
                    date: format.dateOnly(s.approvedAt),
                  })}
                </span>
              )}
            </span>
            {approved ? (
              <span className="mk-offer-price">
                <OfferFee service={s} topics={bio.expertise} />
                {s.slaHours != null && (
                  <small>
                    {t('profile.deliveredIn', { duration: sla(s.slaHours) })}
                  </small>
                )}
              </span>
            ) : (
              <span className="mk-offer-none">{t('profile.notOffered')}</span>
            )}
          </label>
        )
      })}
    </fieldset>
  )
}

/** One service's fee in the list beside the booking panel. */
function OfferFee({ service, topics }: { service: ExpertBio['services'][number]; topics: string[] }) {
  return <b>{useServicePrices(service, topics).fee}</b>
}

/** What the client may pay for a service over the document types the expert takes, and each type's price. */
function useServicePrices(service: ExpertBio['services'][number] | undefined, topics: string[]) {
  const catalog = useDocumentTypes()
  const format = useFormatters()
  if (service?.price == null) return { fee: '—', types: [] }
  // Demo profiles carry a single price and no per-type prices
  if (!service.types) return { fee: format.money(Number(service.price)), types: [] }
  const range = priceRange(service.types, topics, catalog)
  const fee = !range
    ? '—'
    : range.min === range.max
      ? format.money(range.min)
      : `${format.money(range.min)} – ${format.money(range.max)}`
  const types = catalog ? typePrices(service.types, topics, catalog) : []
  return { fee, types }
}

/** An expert cannot book their own service (the backend refuses it with CASE_SELF_REVIEW). */
function OwnProfileGate({
  expertId,
  children,
}: {
  expertId: string
  children: ReactNode
}) {
  const { t } = useTranslation('marketplace')
  const own = useExpertContext().data?.expertId === expertId
  if (!own) return children
  return (
    <button type="button" className="mk-btn mk-btn-accent mk-wide mk-btn-lg" disabled>
      {t('profile.book.ctaOwnProfile')}
    </button>
  )
}

function RequestPanel({
  bio,
  picked,
  onPick,
}: {
  bio: ExpertBio
  picked: string | undefined
  onPick: (serviceId: string) => void
}) {
  const { t } = useTranslation('marketplace')
  const format = useFormatters()
  const sla = useSlaLabel()
  const text = useServiceText()
  const signedIn = useAuthStore((s) => s.isAuthenticated)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const selected = bio.services.find((s) => s.serviceId === picked)
  const prices = useServicePrices(selected, bio.expertise)
  const availability = bio.listing?.availability
  const open = !availability || availability.state === 'open'
  const isExpert = useApprovedExpert({ enabled: signedIn })
  const bookButton = selected && (
    <button
      type="button"
      className="mk-btn mk-btn-accent mk-wide mk-btn-lg"
      disabled={!open}
      onClick={() => {
        const request = new URLSearchParams(params)
        request.set('expert', bio.expertId)
        request.set('service', selected.serviceId)
        // A draft already names its type and year, so it opens on the papers step
        if (params.get('document')) request.set('step', 'papers')
        navigate(`/cases/new?${request}`)
      }}
    >
      {!open
        ? t('profile.book.ctaUnavailable')
        : signedIn
          ? t('profile.book.cta')
          : t('profile.book.ctaSignIn')}
    </button>
  )

  return (
    <aside
      id={REQUEST_ID}
      className="mk-request"
      aria-labelledby="mk-request-title"
    >
      <h2 id="mk-request-title">{t('profile.book.title')}</h2>
      {bio.services.length === 0 || !selected ? (
        <p className="mk-muted">{t('profile.book.noServices')}</p>
      ) : (
        <>
          {/* A single service is already shown, selected, in the list beside this panel */}
          {bio.services.length > 1 ? (
            <CustomSelect
              className="mk-select mk-select-block"
              triggerClassName="mk-select-trigger"
              menuClassName="mk-select-menu"
              label={t('profile.book.service')}
              value={selected.serviceId}
              onChange={onPick}
              options={bio.services.map((s) => ({
                value: s.serviceId,
                label: text.name(s.serviceId, s.serviceName),
              }))}
            />
          ) : null}

          <div className="mk-quote">
            <span className="mk-quote-label">{t('profile.book.fee')}</span>
            <strong className="mk-quote-fee">
              {prices.fee}
            </strong>
            {prices.types.length > 1 && (
              <dl>
                {prices.types.map((x) => (
                  <div key={x.code}>
                    <dt>{x.name}</dt>
                    <dd>{format.money(x.price)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {(selected.slaHours != null || availability) && (
              <dl>
                {selected.slaHours != null && (
                  <div>
                    <dt>{t('profile.book.delivery')}</dt>
                    <dd>{sla(selected.slaHours)}</dd>
                  </div>
                )}
                {availability && (
                  <div>
                    <dt>{t('profile.book.response')}</dt>
                    <dd>
                      <AvailabilityTag availability={availability} detailed />
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          {isExpert ? (
            <OwnProfileGate expertId={bio.expertId}>{bookButton}</OwnProfileGate>
          ) : (
            bookButton
          )}
          <p className="mk-lock">
            <Lock size={14} aria-hidden="true" />
            <span><Trans ns="marketplace" i18nKey="profile.book.lock" /></span>
          </p>

          <div className="mk-next">
            <h3>{t('profile.book.steps')}</h3>
            <ol>
              {(['step1', 'step2', 'step3', 'step4'] as const).map((step) => (
                <li key={step}>
                  <Trans ns="marketplace" i18nKey={`profile.book.${step}`} />
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </aside>
  )
}

function Profile({ bio, initial }: { bio: ExpertBio; initial: string | null }) {
  const { t } = useTranslation('marketplace')
  const [params] = useSearchParams()
  const listing = params.get('listing')
  const marketplaceHref = listing ? `/marketplace?${listing}` : '/marketplace'
  const fieldLabel = useFieldLabel()
  const [picked, setPicked] = useState(
    () =>
      bio.services.find((s) => s.serviceId === initial)?.serviceId ??
      bio.services[0]?.serviceId
  )

  return (
    <>
      <ProfileHead bio={bio} marketplaceHref={marketplaceHref} />
      <main className="mk-work" id="mk-profile" tabIndex={-1}>
        <div className="wrap mk-profile">
          <div className="mk-profile-body">
            {(bio.bio ||
              bio.highlights.length > 0 ||
              bio.expertise.length > 0) && (
              <section className="mk-about" aria-labelledby="mk-about">
                <h2 id="mk-about">{t('profile.about')}</h2>
                {bio.bio && <p className="mk-prose">{bio.bio}</p>}
                {bio.highlights.length > 0 && (
                  <ul className="mk-highlights">
                    {bio.highlights.map((item) => (
                      <li key={item}>
                        <BadgeCheck size={18} aria-hidden="true" />
                        {item}
                      </li>
                    ))}
                  </ul>
                )}
                {bio.expertise.length > 0 && (
                  <div className="mk-about-topics">
                    <h3 id="mk-topics">{t('profile.topics')}</h3>
                    <ul className="mk-topics" aria-labelledby="mk-topics">
                      {bio.expertise.map((item) => (
                        <li key={item}>{fieldLabel(item)}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

            <section aria-labelledby="mk-services">
              <div className="mk-section-title">
                <h2 id="mk-services">{t('profile.servicesTitle')}</h2>
                <HelpTip label={t('profile.servicesTitle')}>
                  {t('profile.servicesLead')}
                </HelpTip>
              </div>
              <ServiceList bio={bio} picked={picked} onPick={setPicked} />
            </section>
          </div>

          {/* Sticky side column: the request panel follows the reader while they compare services */}
          <div className="mk-profile-side">
            <RequestPanel bio={bio} picked={picked} onPick={setPicked} />
          </div>
        </div>
      </main>
    </>
  )
}

/** Hồ sơ không tải được. 404: hồ sơ không còn trên Sàn → hành động chính là quay về Sàn, kèm mã hồ sơ
 *  để báo hỗ trợ; lỗi khác (mạng, máy chủ) → hành động chính là thử lại. Cả hai gợi ý chuyên gia khác. */
function ProfileMissing({
  expertId,
  notFound,
  onRetry,
}: {
  expertId: string
  notFound: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation('marketplace')
  const [params] = useSearchParams()
  const listing = params.get('listing')
  const marketplaceHref = listing ? `/marketplace?${listing}` : '/marketplace'
  const market = useMarketplace()
  const suggestions = featuredExperts(
    market.data?.experts ?? [],
    3,
    expertId,
    useDocumentTypes()
  )
  return (
    <>
      <header className="mk-head mk-head-profile mk-head-missing">
        <figure className="mk-plate" aria-hidden="true">
          <img
            src={profilePhoto}
            alt=""
            width="1000"
            height="1250"
            decoding="async"
          />
        </figure>
        <div className="wrap">
          <nav className="mk-crumbs" aria-label={t('profile.breadcrumb')}>
            <Link className="mk-back" to={marketplaceHref}>
              <span className="mk-back-icon" aria-hidden="true">
                <ArrowLeft size={15} />
              </span>
              {t('profile.back')}
            </Link>
            <ChevronRight size={16} aria-hidden="true" />
            <span aria-current="page">
              {notFound ? t('profile.missingCrumb') : t('profile.failedCrumb')}
            </span>
          </nav>
          <div className="mk-missing">
            <span className="mk-missing-icon" aria-hidden="true">
              {notFound ? <UserX size={28} /> : <WifiOff size={28} />}
            </span>
            <h1>
              {notFound ? t('profile.notFound') : t('profile.unavailable')}
            </h1>
            <p className="mk-lead">
              {notFound
                ? t('profile.notFoundBody')
                : t('profile.unavailableBody')}
            </p>
            <div className="mk-missing-actions">
              {notFound ? (
                <>
                  <Link className="btn btn-primary" to={marketplaceHref}>
                    {t('profile.browse')}
                    <span className="arrow" aria-hidden="true">
                      →
                    </span>
                  </Link>
                  <Link className="btn btn-ghost" to="/">
                    {t('profile.home')}
                  </Link>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={onRetry}
                  >
                    <RotateCw size={18} aria-hidden="true" />
                    {t('profile.retry')}
                  </button>
                  <Link className="btn btn-ghost" to={marketplaceHref}>
                    {t('profile.browse')}
                  </Link>
                </>
              )}
            </div>

          </div>
        </div>
      </header>

      {suggestions.length > 0 && (
        <main className="mk-work" id="mk-profile" tabIndex={-1}>
          <div className="wrap mk-suggest">
            <h2>{t('featured.title')}</h2>
            <p className="mk-muted">{t('featured.lead')}</p>
            <FeaturedExperts experts={suggestions} />
            {isExpertDemo && (
              <p className="mk-demo">
                <Info size={15} aria-hidden="true" />
                {t('demo')}
              </p>
            )}
          </div>
        </main>
      )}
    </>
  )
}

export default function ExpertPublicProfilePage() {
  const { t } = useTranslation('marketplace')
  const { t: tc } = useTranslation('common')
  const { expertId } = useParams()
  const { hash } = useLocation()
  const [params] = useSearchParams()
  const query = usePublicExpert(expertId)
  const bio = query.data

  useEffect(() => {
    const previous = document.title
    document.title = tc('pageTitle', {
      page: bio?.displayName ?? t('profile.back'),
    })
    return () => {
      document.title = previous
    }
  }, [bio, t, tc])

  // ScrollRestoration already went to the top; the request panel only exists once data arrives, so scroll to #hash here.
  useEffect(() => {
    if (hash === `#${REQUEST_ID}` && bio)
      document.getElementById(REQUEST_ID)?.scrollIntoView({ block: 'start' })
  }, [hash, bio])

  return (
    <MarketplaceFrame skipTarget="mk-profile">
      {query.isPending ? (
        <>
          <header
            className="mk-head mk-head-profile"
            role="status"
            aria-label={t('profile.loading')}
          >
            <div className="wrap">
              <div className="mk-skel mk-skel-title" />
              <div className="mk-skel mk-skel-line" />
            </div>
          </header>
          <main className="mk-work" id="mk-profile">
            <div className="wrap mk-profile">
              <div className="mk-skel mk-skel-block" />
              <div className="mk-skel mk-skel-block" />
            </div>
          </main>
        </>
      ) : bio ? (
        <Profile key={bio.expertId} bio={bio} initial={params.get('service')} />
      ) : (
        <ProfileMissing
          expertId={expertId ?? ''}
          notFound={
            query.error instanceof ApiError && query.error.status === 404
          }
          onRetry={() => void query.refetch()}
        />
      )}
    </MarketplaceFrame>
  )
}
