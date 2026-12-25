import type { ExpertBio } from '@/features/expert-bio/types'
import type {
  Expert,
  MarketplaceData,
  MarketplaceExpertDto,
  MarketplaceService,
  ServiceOffer,
  TypeOffer,
} from './types'

/* Pure Marketplace rules shared by the demo fixtures and the expert service API. */

/** The document types clients can book, with the expert fields each one needs; no open year means closed (paused) */
type TypeCatalog = {
  code: string
  name: string
  expertFields: string[]
  openTaxYears?: number[]
}[]

/** A type with no open tax year (its template is paused, or no year is published) takes no booking */
export const isBookable = (c: { openTaxYears?: number[] }) =>
  c.openTaxYears?.length !== 0

export type Listing = { expert: Expert; offer: ServiceOffer }

/** Family name + given name initials, ignoring a leading title ("LS. Vũ Trọng Nghĩa" → "VN"). */
export function initialsOf(name: string) {
  const parts = name
    .replace(/^(ThS|TS|LS)\.\s*/i, '')
    .split(/\s+/)
    .filter(Boolean)
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')
  ).toUpperCase()
}

/** Highlights are free text on the profile: one item per line. */
const splitLines = (text: string | null) =>
  (text ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean)

// Vietnam has no daylight saving time; approval dates are business dates in UTC+7, as in the expert service
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000

/** Approval timestamp → its business date (YYYY-MM-DD) for date-only display. */
export function businessDate(iso: string | null) {
  const time = iso ? Date.parse(iso) : NaN
  return Number.isFinite(time)
    ? new Date(time + VIETNAM_OFFSET_MS).toISOString().slice(0, 10)
    : null
}

const headlineOf = (dto: MarketplaceExpertDto) =>
  [dto.title, dto.company].filter(Boolean).join(' · ')

export function expertFromDto(dto: MarketplaceExpertDto): Expert {
  const name = dto.displayName?.trim() || dto.expertId
  return {
    id: dto.expertId,
    name,
    initials: initialsOf(name),
    avatar: dto.avatarUrl ?? undefined,
    headline: headlineOf(dto),
    credential: null,
    location: dto.location,
    years: dto.yearsExperience,
    rating: dto.ratingAvg,
    reviews: dto.ratingCount,
    completedCases: null,
    eligibleSince: null,
    isNew: dto.isNew,
    // A full expert stays listed but cannot be requested until an accepted case ends
    availability:
      dto.freeSlots > 0
        ? { state: 'open', freeSlots: dto.freeSlots }
        : { state: 'full' },
    offers: Object.fromEntries(
      dto.services.map((s) => [
        s.serviceCode,
        {
          // The SLA is not shown: every case is due one working day after acceptance
          price: s.price,
          types: s.types ?? [],
          approvedAt: businessDate(s.approvedAt),
          rank: s.rank,
        },
      ])
    ),
    topics: dto.fields,
    bio: dto.bio ?? '',
    highlights: splitLines(dto.highlights),
  }
}

/** Services in the order they first appear; the public API has no catalog endpoint. */
export function marketplaceFromDtos(
  dtos: MarketplaceExpertDto[]
): MarketplaceData {
  const services = new Map<string, MarketplaceService>()
  for (const s of dtos.flatMap((d) => d.services))
    if (!services.has(s.serviceCode))
      services.set(s.serviceCode, { id: s.serviceCode, name: s.serviceName })
  return { services: [...services.values()], experts: dtos.map(expertFromDto) }
}

/** Public profile contract shared with the expert's own bio preview. */
export function bioFromDto(dto: MarketplaceExpertDto): ExpertBio {
  const expert = expertFromDto(dto)
  return {
    expertId: expert.id,
    displayName: expert.name,
    avatarUrl: expert.avatar ?? null,
    headline: expert.headline,
    location: expert.location ?? '',
    yearsOfExperience: expert.years ?? 0,
    bio: expert.bio,
    expertise: expert.topics,
    highlights: expert.highlights,
    services: dto.services.map((s) => ({
      serviceId: s.serviceCode,
      serviceName: s.serviceName,
      // No delivery time on the profile either: every case is due one working day after acceptance
      price: String(s.price),
      approvedAt: businessDate(s.approvedAt),
      types: s.types ?? [],
    })),
    listing: {
      credential: null,
      rating: expert.rating,
      reviews: expert.reviews,
      completedCases: null,
      eligibleSince: null,
      availability: expert.availability,
    },
  }
}

/** The expert's price for one document type; null when they have not priced it or turned it off. */
export function priceForType(
  types: TypeOffer[] | undefined,
  documentType?: string | null
) {
  const own = documentType
    ? types?.find((t) => t.documentType === documentType)
    : undefined
  return own?.accepting ? own.fee : null
}

/** The open document types an expert can be booked for (one of its fields, priced), each with its price. */
export function typePrices(
  types: TypeOffer[] | undefined,
  topics: string[],
  catalog: TypeCatalog
) {
  return catalog.flatMap((c) => {
    const price =
      isBookable(c) && c.expertFields.some((f) => topics.includes(f))
        ? priceForType(types, c.code)
        : null
    return price == null ? [] : [{ code: c.code, name: c.name, price }]
  })
}

/** Lowest and highest price the client may pay; null when the expert takes no open type. Until the
 *  catalog is loaded every type the expert priced stands in for it. */
export function priceRange(
  types: TypeOffer[] | undefined,
  topics: string[],
  catalog?: TypeCatalog
) {
  const prices = catalog
    ? typePrices(types, topics, catalog).map((x) => x.price)
    : (types ?? []).flatMap((t) =>
        t.accepting && t.fee != null ? [t.fee] : []
      )
  return prices.length === 0
    ? null
    : { min: Math.min(...prices), max: Math.max(...prices) }
}

/** Experts approved for one service, with that service's offer. */
export const listingsFor = (experts: Expert[], service: string): Listing[] =>
  experts.flatMap((expert) => {
    const offer = expert.offers[service]
    return offer ? [{ expert, offer }] : []
  })

/** Requests can only be sent while the expert is taking work (availability at search time). */
export const canRequest = (e: Expert) => e.availability.state === 'open'

const offersOf = (e: Expert) =>
  Object.values(e.offers).filter((o): o is ServiceOffer => o != null)

/** The "from" price of an offer: the server's lowest price also counts types whose field the expert has
 *  since lost, so the catalog narrows it. Null when the expert takes no open type. */
const fromPrice = (e: Expert, offer: ServiceOffer, catalog?: TypeCatalog) =>
  catalog
    ? (priceRange(offer.types, e.topics, catalog)?.min ?? null)
    : offer.price

/** Lowest fee across the expert's approved services; null when none can be booked */
export function lowestFee(e: Expert, catalog?: TypeCatalog) {
  const fees = offersOf(e).flatMap((o) => fromPrice(e, o, catalog) ?? [])
  return fees.length ? Math.min(...fees) : null
}

/** True when at least one offer carries a Delivery SLA. */
export const hasDeliverySla = (experts: Expert[]) =>
  experts.some((e) => offersOf(e).some((o) => o.slaHours != null))

/** Per-service facts for the service picker: expert count, lowest fee, fastest SLA. */
/** Per service: bookable experts, lowest price and fastest delivery. With the document type catalog
 *  only the open types each expert takes count, as in the list; without it the server's lowest price stands. */
export function serviceFacts(data: MarketplaceData, catalog?: TypeCatalog) {
  return data.services.map((service) => {
    const offers = listingsFor(data.experts, service.id).flatMap(
      ({ expert, offer }) => {
        const price = fromPrice(expert, offer, catalog)
        return price == null ? [] : [{ ...offer, price }]
      }
    )
    const slas = offers.flatMap((o) => (o.slaHours == null ? [] : [o.slaHours]))
    return {
      ...service,
      count: offers.length,
      from: offers.length ? Math.min(...offers.map((o) => o.price)) : null,
      fastest: slas.length ? Math.min(...slas) : null,
    }
  })
}

/** Best-rated experts who can be booked (excluding excludeId when given) */
export const featuredExperts = (
  experts: Expert[],
  count: number,
  excludeId?: string,
  catalog?: TypeCatalog
) =>
  experts
    .filter(
      (e) =>
        canRequest(e) && e.id !== excludeId && lowestFee(e, catalog) != null
    )
    .sort((a, b) => b.rating - a.rating || b.reviews - a.reviews)
    .slice(0, count)
