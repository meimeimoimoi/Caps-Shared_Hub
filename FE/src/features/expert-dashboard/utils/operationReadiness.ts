import type { ExpertContext } from '@/features/expert-context'

export type SetupStepState = 'done' | 'waiting' | 'action'
export type SetupStep = {
  id: 'application' | 'qualification' | 'pricing' | 'availability'
  state: SetupStepState
  to: string
  capability: string
}

/** Server reason codes override inferred completion; bookingAllowed remains authoritative. */
export function operationReadiness(context: ExpertContext) {
  const service = context.services[0]
  const reasons = service?.reasons ?? []
  const has = (...codes: string[]) =>
    codes.some((code) => reasons.includes(code))
  const ready = service?.bookingAllowed === true
  const steps: SetupStep[] = [
    {
      id: 'application',
      to: '/expert/application',
      capability: 'application.view',
      state:
        context.applicationStatus === 'ELIGIBLE'
          ? 'done'
          : [
                'DRAFT',
                'NEED_MORE_INFORMATION',
                'NOT_ELIGIBLE',
                'REJECTED',
              ].includes(context.applicationStatus ?? '')
            ? 'action'
            : has('ELIGIBILITY_PENDING') ||
                ['SUBMITTED', 'AI_SCREENING', 'CAPABILITY_REVIEW'].includes(
                  context.applicationStatus ?? ''
                )
              ? 'waiting'
              : 'action',
    },
    {
      id: 'qualification',
      to: '/expert/qualifications',
      capability: 'application.view',
      state:
        service?.qualificationStatus === 'APPROVED_FOR_SERVICE'
          ? 'done'
          : has('COMPETENCY_REVIEW_IN_PROGRESS', 'FINAL_APPROVAL_PENDING') ||
              ['COMPETENCY_REVIEW', 'PENDING_FINAL_APPROVAL'].includes(
                service?.qualificationStatus ?? ''
              )
            ? 'waiting'
            : 'action',
    },
    {
      id: 'pricing',
      to: service
        ? `/expert/services/${encodeURIComponent(service.serviceId)}/pricing`
        : '/expert/services',
      capability: 'services.manage',
      state: has('PRICING_IN_REVIEW')
        ? 'waiting'
        : service?.pricing && !has('PRICING_PENDING')
          ? 'done'
          : 'action',
    },
    {
      id: 'availability',
      to: '/expert/availability',
      capability: 'services.manage',
      state:
        ready ||
        (service?.availability &&
          !has('CAPACITY_NOT_SET', 'REQUESTS_TURNED_OFF'))
          ? 'done'
          : 'action',
    },
  ]
  const next = steps.find(
    (step) =>
      step.state === 'action' &&
      context.portalAccess.capabilities.includes(step.capability)
  )
  return { ready, steps, next, reasons }
}
