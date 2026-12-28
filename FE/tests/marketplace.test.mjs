import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bioFromDto,
  businessDate,
  canRequest,
  featuredExperts,
  hasDeliverySla,
  initialsOf,
  lowestFee,
  listingsFor,
  marketplaceFromDtos,
  priceForType,
  priceRange,
  serviceFacts,
} from '../src/features/marketplace/model.ts'

const dto = (overrides = {}) => ({
  expertId: '019a0000-0000-7000-8000-000000000001',
  displayName: 'Nguyễn Văn An',
  title: 'Kế toán trưởng',
  company: 'Công ty ABC',
  location: 'Hà Nội',
  yearsExperience: 8,
  fields: ['Thuế TNDN'],
  bio: 'Bio',
  highlights: '- First\n\nSecond  ',
  ratingAvg: 0,
  ratingCount: 0,
  services: [
    {
      serviceCode: 'HUMAN_VERIFICATION',
      serviceName: 'Xác minh bởi chuyên gia',
      price: 1500000,
      pricingVersion: 'v2',
      slaHours: 72,
      approvedAt: '2026-10-17T03:00:00Z',
    },
  ],
  freeSlots: 3,
  ...overrides,
})

test('maps API experts to the shared marketplace model', () => {
  const data = marketplaceFromDtos([dto()])
  assert.deepEqual(data.services, [
    { id: 'HUMAN_VERIFICATION', name: 'Xác minh bởi chuyên gia' },
  ])
  const [expert] = data.experts
  assert.equal(expert.headline, 'Kế toán trưởng · Công ty ABC')
  assert.equal(expert.initials, 'NA')
  assert.deepEqual(expert.highlights, ['First', 'Second'])
  assert.deepEqual(expert.availability, { state: 'open', freeSlots: 3 })
  // Not shown: every case is due one working day after acceptance
  assert.equal(expert.offers.HUMAN_VERIFICATION.slaHours, undefined)
  assert.equal(expert.offers.HUMAN_VERIFICATION.approvedAt, '2026-10-17')
  assert.equal(hasDeliverySla(data.experts), false)
})

test('a full expert stays listed but cannot be requested', () => {
  const [expert] = marketplaceFromDtos([dto({ freeSlots: 0 })]).experts
  assert.deepEqual(expert.availability, { state: 'full' })
  assert.equal(canRequest(expert), false)
})

test('service facts report the lowest fee and no SLA', () => {
  const data = marketplaceFromDtos([
    dto(),
    dto({
      expertId: 'b',
      services: [{ ...dto().services[0], price: 900000, slaHours: 48 }],
    }),
  ])
  assert.deepEqual(serviceFacts(data), [
    {
      id: 'HUMAN_VERIFICATION',
      name: 'Xác minh bởi chuyên gia',
      count: 2,
      from: 900000,
      fastest: null,
    },
  ])
  assert.equal(listingsFor(data.experts, 'OTHER').length, 0)
})

test('falls back to the id when the expert has no display name', () => {
  const data = marketplaceFromDtos([dto({ displayName: null, title: null })])
  assert.equal(data.experts[0].name, dto().expertId)
  assert.equal(data.experts[0].headline, 'Công ty ABC')
})

test('public profile keeps the price as text and has no SLA', () => {
  const bio = bioFromDto(dto())
  assert.equal(bio.services[0].price, '1500000')
  assert.equal(bio.services[0].slaHours, undefined)
  assert.equal(bio.listing.catalog, undefined)
  assert.equal(bio.yearsOfExperience, 8)
})

test('approval dates use the Vietnam business date', () => {
  assert.equal(businessDate('2026-10-17T18:30:00Z'), '2026-10-18')
  assert.equal(businessDate('2026-10-18T02:38:27.853545+00:00'), '2026-10-18')
  assert.equal(businessDate(null), null)
})

test('featured experts are best rated and exclude the current one', () => {
  const { experts } = marketplaceFromDtos([
    dto({ expertId: 'a', ratingAvg: 4.2, ratingCount: 3 }),
    dto({ expertId: 'b', ratingAvg: 4.9, ratingCount: 1 }),
  ])
  assert.deepEqual(
    featuredExperts(experts, 3, 'a').map((e) => e.id),
    ['b']
  )
  assert.equal(initialsOf('LS. Vũ Trọng Nghĩa'), 'VN')
})

test('the "from" price leaves out a type whose field the expert has lost', () => {
  const services = [
    {
      ...dto().services[0],
      price: 1000000,
      types: [
        { documentType: 'CIT', fee: 2000000, accepting: true },
        { documentType: 'AUDIT', fee: 1000000, accepting: true },
      ],
    },
  ]
  const catalog = [
    { code: 'CIT', name: 'CIT', expertFields: ['CORPORATE_INCOME_TAX'] },
    { code: 'AUDIT', name: 'Audit', expertFields: ['AUDIT'] },
  ]
  const data = marketplaceFromDtos([
    dto({ expertId: 'a', fields: ['CORPORATE_INCOME_TAX'], services }),
    dto({ expertId: 'b', fields: ['TAX_ADVISORY'], services }),
  ])
  assert.equal(lowestFee(data.experts[0], catalog), 2000000)
  assert.equal(serviceFacts(data, catalog)[0].from, 2000000)
  assert.deepEqual(
    featuredExperts(data.experts, 3, undefined, catalog).map((e) => e.id),
    ['a']
  )
})

test('a document type is booked only at the price the expert set for it', () => {
  const types = [
    { documentType: 'TT80_03TNDN', fee: 3000000, accepting: true },
    { documentType: 'CONG_VAN', fee: 900000, accepting: false },
  ]
  assert.equal(priceForType(types, 'TT80_03TNDN'), 3000000)
  assert.equal(priceForType(types, 'CONG_VAN'), null)
  assert.equal(priceForType(types, 'OTHER'), null)
  assert.equal(priceForType(undefined, null), null)
})

test('the price range covers only the open types the expert takes', () => {
  const types = [
    { documentType: 'A', fee: 3000000, accepting: true },
    { documentType: 'B', fee: 900000, accepting: true },
    { documentType: 'C', fee: 600000, accepting: false },
    { documentType: 'E', fee: 500000, accepting: true },
  ]
  const catalog = [
    { code: 'A', name: 'A', expertFields: ['CIT'] },
    { code: 'B', name: 'B', expertFields: ['AUDIT'] },
    { code: 'C', name: 'C', expertFields: ['CIT'] },
    { code: 'D', name: 'D', expertFields: ['CIT'] },
    { code: 'E', name: 'E', expertFields: ['CIT'], openTaxYears: [] },
  ]
  // B needs a field the expert lacks, C is turned off, D is not priced, E is paused
  assert.deepEqual(priceRange(types, ['CIT'], catalog), { min: 3000000, max: 3000000 })
  assert.equal(priceRange(types, ['VAT'], catalog), null)
  // Until the catalog is loaded every priced type stands in
  assert.deepEqual(priceRange(types, [], undefined), { min: 500000, max: 3000000 })
})
