import { usePendingTemplates } from '@/features/review-checklists/hooks/useReviewChecklists'
import { useState } from 'react'
import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { ShellNotification } from '../NotificationBell'
import {
  getApplications,
  getExcuseRequests,
} from '@/features/expert-vetting/api/adminApi'
import { getChatReports } from '@/features/chat-reports/api/chatReportsApi'
import { chatReportsKeys } from '@/features/chat-reports/api/queryKeys'
import { getReviewQueueCounts } from '@/features/expert-vetting/api/reviewQueueApi'
import { adminKeys } from '@/features/expert-vetting/api/queryKeys'
import { PENDING_STATUS } from '@/features/expert-vetting/constants'
import { waitedDays } from '@/features/expert-vetting/utils/applications'
import {
  isOverdue,
  useReviewSlaDays,
} from '@/features/expert-vetting/hooks/useReviewSlaDays'
import {
  getDisputeDeadlines,
  getEscrowStatuses,
  getExpertReports,
} from '@/features/disputes-escrow/api/disputesApi'
import { listClaims } from '@/features/review-case/api/reviewCaseApi'
import { reviewCaseKeys } from '@/features/review-case/hooks/useReviewCases'
import { disputesKeys } from '@/features/disputes-escrow/api/queryKeys'
import { disputeHoursLeft } from '@/features/disputes-escrow/utils/disputes'
import { usePricingOverview } from '@/features/service-pricing/hooks/usePricingOverview'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { isExpertDemo } from '@/lib/expert-data-source'
import { closureQueue } from '@/features/privacy/api/closure'
import { readIdentityQueue } from '@/features/privacy/api/policy'
import { isMissingEndpoint } from '@/lib/api-client'
import { getUsers } from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import { getBankAccountsForReview } from '@/features/disputes-escrow/api/bankReviewApi'

/** Shared staff badges only request APIs the current account can access. */
export function useAdminNav(enabled = true) {
  const { t } = useTranslation('admin')
  const [now] = useState(() => Date.now())
  const user = useAuthStore((s) => s.user)
  const pendingTemplates =
    usePendingTemplates(
      enabled && hasAnyPermission(user, [Permission.TemplateApprove])
    ).data?.length ?? 0
  const canReview = enabled && hasAnyPermission(user, [Permission.ExpertReview])
  const canApprove =
    enabled && hasAnyPermission(user, [Permission.ExpertApprove])
  // Disputes come from the workflow service, which checks DisputeResolve; the demo keeps its fixtures
  const canSeeDisputes =
    enabled &&
    hasAnyPermission(user, [
      isExpertDemo ? Permission.UserManage : Permission.DisputeResolve,
    ])
  // Escrows come from billing (PayoutManage) outside the demo, so failed payouts and refunds are always counted
  const canSeeEscrows =
    enabled &&
    hasAnyPermission(user, [
      isExpertDemo ? Permission.UserManage : Permission.PayoutManage,
    ])
  // Waiting limit comes from the expert policy (System Admin setting), never a constant here
  const slaDays = useReviewSlaDays(canReview)
  const applications = useQuery({
    queryKey: adminKeys.applications(),
    queryFn: ({ signal }) => getApplications(signal),
    enabled: canReview,
  })
  // Final approvals past their due time (policy); same cache as the approval queue tabs
  const approvalCounts = useQuery({
    queryKey: adminKeys.queueCounts('approval'),
    queryFn: ({ signal }) => getReviewQueueCounts('approval', signal),
    enabled: canApprove,
  })
  const approvalOverdue = canApprove
    ? (approvalCounts.data?.finalApprovalOverdue ?? 0)
    : 0
  // The System Admin's own queue: everything waiting for final approval, not only what is overdue
  // The server omits statuses with no files, so a loaded response without the key means zero
  const approvalPending =
    canApprove && approvalCounts.data
      ? (approvalCounts.data.qualifications?.PENDING_FINAL_APPROVAL ?? 0)
      : undefined
  // Same cache as the excuse request page; a decision there refreshes the badge
  const excuseRequests = useQuery({
    queryKey: adminKeys.excuseRequests(),
    queryFn: ({ signal }) => getExcuseRequests(signal),
    enabled: canApprove,
  })
  const excuseRequestCount = canApprove ? (excuseRequests.data?.length ?? 0) : 0
  const disputes = useQuery({
    queryKey: [...disputesKeys.disputes(), 'sidebar'],
    queryFn: ({ signal }) => getDisputeDeadlines(signal),
    enabled: canSeeDisputes,
  })
  // Clients' reports about experts wait in the same area as disputes (DisputeResolve)
  const reports = useQuery({
    queryKey: disputesKeys.reports(false),
    queryFn: ({ signal }) => getExpertReports(false, signal),
    enabled: canSeeDisputes,
  })
  const chatReports = useQuery({
    queryKey: chatReportsKeys.list(false, ''),
    queryFn: ({ signal }) => getChatReports(false, '', signal),
    enabled: canSeeDisputes && !isExpertDemo,
  })
  const openChatReports = canSeeDisputes && !isExpertDemo ? chatReports.data?.length ?? 0 : 0
  const openReports = canSeeDisputes ? (reports.data?.length ?? 0) : 0
  // Compensation claims after acceptance; only those waiting for the admin's next step count
  const claims = useQuery({
    queryKey: reviewCaseKeys.claims(false),
    queryFn: ({ signal }) => listClaims(false, signal),
    enabled: canSeeDisputes && !isExpertDemo,
  })
  const openClaims = (canSeeDisputes ? (claims.data ?? []) : []).filter(
    ({ claim }) =>
      claim.status === 'SUBMITTED' ||
      (claim.status === 'NEGOTIATING' && Date.parse(claim.negotiateBy!) <= now)
  ).length
  const escrows = useQuery({
    queryKey: [...disputesKeys.escrows(), 'sidebar'],
    queryFn: ({ signal }) => getEscrowStatuses(signal),
    enabled: canSeeEscrows,
  })
  // Observe the review page cache without opening a verification prompt in the background.
  const bankAccounts = useQuery({
    queryKey: [
      'private',
      'admin',
      'disputes-escrow',
      'bank-review',
      'EXPERT',
      'UNVERIFIED',
      1,
      DEFAULT_PAGE_SIZE,
    ],
    queryFn: ({ signal }) =>
      getBankAccountsForReview('UNVERIFIED', 'EXPERT', 1, signal, DEFAULT_PAGE_SIZE),
    enabled: false,
    select: page => page.total,
  })
  // Same cache as the users page; only asks whether the endpoint exists yet
  const users = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
    enabled: enabled && hasAnyPermission(user, [Permission.UserManage]),
    retry: (count, error) => !isMissingEndpoint(error) && count < 2,
  })
  // Locked accounts whose owner explained and still wait for a decision
  const appeals = (users.data ?? []).filter(
    (u) => u.status === 'LOCKED' && u.appeal && !u.appealAnsweredAt
  ).length
  // Pricing overview joins the expert policy range, platform fees and expert rows; same cache as the pricing page
  const pricingOverview = usePricingOverview(
    enabled &&
      hasAnyPermission(user, [Permission.ExpertApprove]) &&
      hasAnyPermission(user, [Permission.PricingManage])
  )

  const pending = (canReview ? (applications.data ?? []) : []).filter(
    (a) => a.status === PENDING_STATUS
  )
  const overdue = pending.filter((a) =>
    isOverdue(waitedDays(a.submittedAt, now), slaDays)
  ).length
  const open = canSeeDisputes ? (disputes.data ?? []) : []
  const overdueDisputes = open.filter(
    (d) => disputeHoursLeft(d, now) === 0
  ).length
  // Overdue ones have their own line; this one counts down the rest, so it never says "0 hours left"
  const pendingHours = open
    .map((d) => disputeHoursLeft(d, now))
    .filter((h) => h > 0)
  const payoutFailed = (canSeeEscrows ? (escrows.data ?? []) : []).filter(
    (e) => e.status === 'PAYOUT_FAILED'
  ).length
  const refundFailed = (canSeeEscrows ? (escrows.data ?? []) : []).filter(
    (e) => e.status === 'REFUND_FAILED'
  ).length
  const outsideRange = (pricingOverview.data?.services ?? []).reduce(
    (s, service) => s + service.outsideRange,
    0
  )

  const session = useAuthStore((s) => s.sessionScope)
  const local = import.meta.env.DEV && canApprove && !!user?.id
  const identityEnabled =
    local && import.meta.env.VITE_FIX06_IDENTITY === 'true'
  const closureEnabled =
    local &&
    import.meta.env.VITE_FIX06_CLOSURE === 'true' &&
    hasAnyPermission(user, [Permission.UserManage])
  const identity = useQuery({
    queryKey: ['private', 'identity-review', user?.id, session],
    queryFn: ({ signal }) => readIdentityQueue(signal),
    enabled: identityEnabled,
    retry: false,
    gcTime: 0,
  })
  const closure = useQuery({
    queryKey: ['private', 'closure-inbox', user?.id, session],
    queryFn: ({ signal }) => closureQueue(signal),
    enabled: closureEnabled,
    retry: false,
    gcTime: 0,
  })
  const waiting =
    identityEnabled && !identity.isError
      ? (identity.data ?? []).filter(
          (item) =>
            item.stage === 'pending-warning' ||
            item.stage === 'review-required' ||
            (item.stage === 'response-required' && item.canRecord)
        )
      : []
  const progress =
    closureEnabled && !closure.isError ? closure.data?.progress : undefined
  const left = progress?.pending.length
    ? Date.parse(progress.completeBy) - Date.now()
    : Infinity
  const requests = '/admin/data-policy?view=requests'

  // Derive notifications from accessible queues, ordered by urgency.
  const notifications = [
    left <= 2 * 86400000 && {
      id: 'closure-due-' + progress?.completeBy,
      text:
        left <= 0
          ? 'Đã quá hạn xử lý yêu cầu đóng tài khoản'
          : 'Sắp đến hạn xử lý yêu cầu đóng tài khoản',
      to: requests,
      tone: 'warning' as const,
    },
    waiting.length > 0 && {
      id:
        'identity-due-' +
        waiting.length +
        '-' +
        waiting.filter((item) => item.stage === 'review-required').length,
      text: waiting.length + ' giấy tờ định danh cần rà soát',
      to: requests,
      tone: 'warning' as const,
    },
    pendingTemplates > 0 && {
      id: 'template-approvals',
      text: `${t('templateApproval.title')} · ${pendingTemplates}`,
      to: '/admin/review-checklists',
    },
    overdueDisputes > 0 && {
      id: 'disputes-overdue',
      text: t('notifications.disputesOverdue', { count: overdueDisputes }),
      to: '/admin/disputes',
      tone: 'warning' as const,
    },
    pendingHours.length > 0 && {
      id: 'disputes',
      text: t('dashboard.attention.dispute', {
        count: pendingHours.length,
        hours: Math.min(...pendingHours),
      }),
      to: '/admin/disputes',
      tone: 'warning' as const,
    },
    appeals > 0 && {
      id: 'appeals',
      text: t('notifications.appeals', { count: appeals }),
      to: '/admin/users/locked',
      tone: 'warning' as const,
    },
    openChatReports > 0 && {
      id: 'chat-reports',
      text: t('notifications.chatReports', { count: openChatReports }),
      to: '/admin/chat-reports',
      tone: 'warning' as const,
    },
    openReports > 0 && {
      id: 'expert-reports',
      text: t('notifications.expertReports', { count: openReports }),
      to: '/admin/expert-reports',
      tone: 'warning' as const,
    },
    openClaims > 0 && {
      id: 'claims',
      text: t('notifications.claims', { count: openClaims }),
      to: '/admin/claims',
      tone: 'warning' as const,
    },
    excuseRequestCount > 0 && {
      id: 'excuse-requests',
      text: t('notifications.excuseRequests', { count: excuseRequestCount }),
      to: '/admin/experts/excuse-requests',
      tone: 'warning' as const,
    },
    payoutFailed > 0 && {
      id: 'payout-failed',
      text: t('dashboard.attention.payoutFailed', { count: payoutFailed }),
      to: '/admin/escrow',
      tone: 'warning' as const,
    },
    refundFailed > 0 && {
      id: 'refund-failed',
      text: t('notifications.refundFailed', { count: refundFailed }),
      to: '/admin/escrow',
      tone: 'warning' as const,
    },
    approvalOverdue > 0 && {
      id: 'final-approval-overdue',
      text: t('dashboard.attention.finalApprovalOverdue', {
        count: approvalOverdue,
      }),
      to: '/admin/experts/approvals',
      tone: 'warning' as const,
    },
    approvalOverdue === 0 &&
      !!approvalPending && {
        id: 'final-approval-pending',
        text: t('dashboard.attention.finalApprovalPending', {
          count: approvalPending,
        }),
        to: '/admin/experts/approvals',
      },
    overdue > 0 && {
      id: 'sla-overdue',
      text: t('dashboard.attention.slaOverdue', {
        count: overdue,
        days: slaDays,
      }),
      to: '/admin/experts/assignments',
      tone: 'warning' as const,
    },
    pending.length > 0 && {
      id: 'pending',
      text: t('notifications.pending', { count: pending.length }),
      to: '/admin/experts/assignments',
    },
    outsideRange > 0 && {
      id: 'outside-range',
      text: t('dashboard.attention.outsideRange', { count: outsideRange }),
      to: '/admin/pricing',
    },
  ].filter((n): n is ShellNotification & { to: string } => !!n)

  return {
    pendingCount: pending.length,
    disputeCount: open.length,
    approvalOverdueCount: approvalOverdue,
    /** undefined while loading or without permission */
    approvalPendingCount: approvalPending,
    excuseRequestCount,
    /** Locked accounts whose owner explained and wait for a decision */
    appealCount: appeals,
    /** Clients' reports about experts that are not closed yet */
    reportCount: openReports,
    /** Compensation claims waiting for the admin's next step */
    claimCount: openClaims,
    /** Template versions waiting for the System Admin's approval */
    templateApprovalCount: pendingTemplates,
    // A failed badge query must not read as an empty queue
    queuesFailed:
      (canReview && applications.isError) ||
      (canApprove && approvalCounts.isError) ||
      (canApprove && excuseRequests.isError) ||
      (canSeeDisputes && disputes.isError) ||
      (canSeeDisputes && reports.isError) ||
      (canSeeDisputes && claims.isError) ||
      (canSeeEscrows && escrows.isError),
    payoutFailedCount: payoutFailed + refundFailed,
    bankAccountCount: canSeeEscrows ? bankAccounts.data : undefined,
    // Without access to escrows the failed payout and refund alerts are not counted; never read as all-clear
    payoutAlertsUnchecked: enabled && !canSeeEscrows,
    // An account without the permission sees the area as not open to it rather than an error
    disputesUnavailable: enabled && !canSeeDisputes,
    usersUnavailable: isMissingEndpoint(users.error),
    notifications,
  }
}
