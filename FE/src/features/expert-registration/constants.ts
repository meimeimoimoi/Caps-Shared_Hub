import type { Stage, Profile } from './types'

export const steps = [
  'profileStep.heading',
  'documents.heading',
  'review.heading',
] as const

// One-line labels for the step rail; the full names (steps) stay for headings and screen readers
export const stepShortLabels = [
  'stepper.profile',
  'stepper.documents',
  'stepper.review',
] as const

/** Wizard steps by meaning, so no code compares against bare step numbers */
export const PROFILE_STEP = 0
export const DOCUMENTS_STEP = 1
export const REVIEW_STEP = 2

export const registrationJourneySteps = ['application', 'eligibility', 'evidence', 'review', 'setup'] as const
export type RegistrationPhase = (typeof registrationJourneySteps)[number]

/** Presentation only: final approval stays inside competency review for the applicant. */
export function registrationPhase(applicationStatus?: string | null, qualificationStatus?: string | null): RegistrationPhase {
  if (qualificationStatus === 'APPROVED_FOR_SERVICE' || qualificationStatus === 'SUSPENDED') return 'setup'
  if (['COMPETENCY_REVIEW', 'PENDING_FINAL_APPROVAL', 'FAIL'].includes(qualificationStatus ?? '')) return 'review'
  if (['PREPARING', 'NEED_MORE_INFORMATION'].includes(qualificationStatus ?? '') || applicationStatus === 'ELIGIBLE') return 'evidence'
  if (['SUBMITTED', 'NEED_MORE_INFORMATION', 'NOT_ELIGIBLE'].includes(applicationStatus ?? '')) return 'eligibility'
  return 'application'
}

/** Element id of the review step's warning listing failed criteria still without a change */
export const REAPPLY_NOTICE_ID = 'reapply-changes'

/** Gate 1 requirement codes as the server stores them (POL-EXP-01); code never writes the raw strings */
export const EligibilityCriterion = {
  legalEligibility: 'EV-01',
  professionalQualification: 'EV-02',
  continuingEducation: 'EV-03',
  professionalEthics: 'EV-04',
  confidentiality: 'EV-05',
  taxAccountingExperience: 'EV-06',
} as const

/** Applicant-readable names for the six eligibility requirements. */
export function eligibilityCriterionKey(code: string) {
  const keys = { 'EV-01': 'criteria.legal', 'EV-02': 'criteria.qualifications', 'EV-03': 'criteria.development', 'EV-04': 'criteria.ethics', 'EV-05': 'criteria.confidentiality', 'EV-06': 'criteria.experience' } as const
  return keys[code as keyof typeof keys]
}

/** Groups proven by the professional conduct statement at submission; a file is optional */
export const DECLARED_CRITERIA: readonly string[] = [
  EligibilityCriterion.professionalEthics,
  EligibilityCriterion.confidentiality,
]

export const criteria: readonly string[] = [
  'Legal eligibility',
  'Professional qualifications',
  'Continuing professional development',
  'Professional ethics',
  'Confidentiality',
] as const

export const labels = {
  screening: 'stages.screening',
  eligibility: 'stages.eligibility',
  additional: 'stages.additional',
  eligible: 'stages.eligible',
  competency: 'stages.competency',
  final: 'stages.final',
  approved: 'stages.approved',
  ineligible: 'stages.ineligible',
  failed: 'stages.failed',
  returned: 'stages.returned',
} as const satisfies Record<Stage, string>

const criterionKeys = {
  'Legal eligibility': 'criteria.legal',
  'Professional qualifications': 'criteria.qualifications',
  'Continuing professional development': 'criteria.development',
  'Professional ethics': 'criteria.ethics',
  Confidentiality: 'criteria.confidentiality',
} as const
export function criterionKey(value: string) {
  return Object.hasOwn(criterionKeys, value)
    ? criterionKeys[value as keyof typeof criterionKeys]
    : undefined
}
export const expertiseOptions = [
  'Corporate income tax',
  'Tax finalization',
  'Corporate accounting',
  'Financial reporting',
  'Audit',
  'Tax advisory',
] as const
/** Field every applicant declares: the MVP service covers corporate income tax only. */
export const requiredExpertise = 'Corporate income tax'
const expertiseKeys = {
  'Corporate income tax': 'expertise.cit',
  'Tax finalization': 'expertise.finalization',
  'Corporate accounting': 'expertise.accounting',
  'Financial reporting': 'expertise.reporting',
  Audit: 'expertise.audit',
  'Tax advisory': 'expertise.advisory',
} as const
export function expertiseKey(value: string) {
  return Object.hasOwn(expertiseKeys, value)
    ? expertiseKeys[value as keyof typeof expertiseKeys]
    : undefined
}

export const initial: Profile = {
  name: '',
  email: '',
  phone: '',
  birth: '',
  title: '',
  company: '',
  location: '',
  bio: '',
  years: '',
  highlights: '',
}

/** 34 tỉnh, thành phố sau sắp xếp đơn vị hành chính (hiệu lực 01/07/2025). */
export const provinces: readonly string[] = [
  'Hà Nội',
  'Huế',
  'Hải Phòng',
  'Đà Nẵng',
  'Hồ Chí Minh',
  'Cần Thơ',
  'An Giang',
  'Bắc Ninh',
  'Cà Mau',
  'Cao Bằng',
  'Đắk Lắk',
  'Điện Biên',
  'Đồng Nai',
  'Đồng Tháp',
  'Gia Lai',
  'Hà Tĩnh',
  'Hưng Yên',
  'Khánh Hòa',
  'Lai Châu',
  'Lâm Đồng',
  'Lạng Sơn',
  'Lào Cai',
  'Nghệ An',
  'Ninh Bình',
  'Phú Thọ',
  'Quảng Ngãi',
  'Quảng Ninh',
  'Quảng Trị',
  'Sơn La',
  'Tây Ninh',
  'Thái Nguyên',
  'Thanh Hóa',
  'Tuyên Quang',
  'Vĩnh Long',
].sort(new Intl.Collator('vi').compare)
