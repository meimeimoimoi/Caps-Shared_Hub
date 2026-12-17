/** Approved offer of one Expert–Service pair. */
/** The expert's choice for one document type; no entry means taken at the service price. */
export type TypeOffer = {
  documentType: string
  /** Null means the service price */
  fee: number | null
  accepting: boolean
}

export type ServiceOffer = {
  price: number
  /** Highest price over the types the expert takes, set by the list while no type is chosen. */
  maxPrice?: number
  types?: TypeOffer[]
  /** Delivery SLA in calendar hours from START; not sent now that every case is due one working day after acceptance. */
  slaHours?: number | null
  /** When Gate 2 + Final Approval made this service bookable. */
  approvedAt: string | null
  /** Place in this service's recommended order; API only. */
  rank?: number
}

export type Availability =
  | {
      state: 'open'
      /** Demo listing: typical response time. */
      responseHours?: number
      /** API listing: cases the expert can still accept now. */
      freeSlots?: number
    }
  /** Demo listing gives the reopening date; the API only knows the expert is full now. */
  | { state: 'full'; reopensAt?: string }
  | { state: 'paused' }

/** One expert as the Marketplace shows them, whatever the data source. */
export type Expert = {
  id: string
  name: string
  initials: string
  /** Avatar URL; the UI falls back to initials */
  avatar?: string
  headline: string
  credential: string | null
  location: string | null
  years: number | null
  rating: number
  reviews: number
  completedCases: number | null
  /** Gate 1 (expert-level eligibility) PASS date; unknown in API mode. */
  eligibleSince: string | null
  /** Approved within 90 days with fewer than 5 ratings; API only. */
  isNew?: boolean
  availability: Availability
  /** Approved offers keyed by service id (fixture id or catalog service code). */
  offers: Partial<Record<string, ServiceOffer>>
  topics: string[]
  bio: string
  highlights: string[]
}

export type MarketplaceService = { id: string; name: string }

export type MarketplaceData = {
  services: MarketplaceService[]
  experts: Expert[]
}

/** GET /api/v1/marketplace/experts item (expert service, BR-M01). */
export interface MarketplaceExpertDto {
  expertId: string
  /** Account avatar (gateway path, then a full URL after withAvatarUrl); 404 when the expert has none */
  avatarUrl?: string | null
  displayName: string | null
  title: string | null
  company: string | null
  location: string | null
  yearsExperience: number | null
  fields: string[]
  bio: string | null
  highlights: string | null
  ratingAvg: number
  ratingCount: number
  services: {
    serviceCode: string
    serviceName: string
    price: number
    /** Delivery SLA in calendar hours from START (service catalog, BR-M27). */
    slaHours: number
    approvedAt: string | null
    /** 1-based place in this service's recommended order. */
    rank: number
    types?: TypeOffer[] | null
  }[]
  /** Cases the expert can still accept now; 0 means full (listed, not bookable). */
  freeSlots: number
  /** Approved within 90 days with fewer than 5 ratings: shown with the "new" badge. */
  isNew: boolean
}
