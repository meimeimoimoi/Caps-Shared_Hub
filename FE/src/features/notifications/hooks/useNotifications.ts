import { useStaffPasskeyEnabled } from '@/features/auth/hooks/useStaffState'
import { nextDeadline, useDeadlineRefresh } from '@/hooks/useDeadlineRefresh'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/features/auth'
import { readNotices, readPolicyNotices } from '@/features/privacy/api/policy'
import type { ShellNotification } from '@/components/ui/layout/notification-bell'
import {
  getMyNotifications,
  markAllNotificationsRead,
  markNotificationsRead,
} from '../api/notificationApi'
import type { AppNotification } from '../types'
import { useCaseUnread } from '@/features/review-case/hooks/useCaseChat'
import { caseCode } from '@/features/review-case/mapper'

const notificationsKey = (scope: string) =>
  ['private', scope, 'notifications'] as const

const outcomes = {
  ELIGIBLE: 'notifications.eligibility.ELIGIBLE',
  NEED_MORE_INFORMATION: 'notifications.eligibility.NEED_MORE_INFORMATION',
  NOT_ELIGIBLE: 'notifications.eligibility.NOT_ELIGIBLE',
} as const

const competencyOutcomes = {
  PENDING_FINAL_APPROVAL: 'notifications.competency.PENDING_FINAL_APPROVAL',
  NEED_MORE_INFORMATION: 'notifications.competency.NEED_MORE_INFORMATION',
  FAIL: 'notifications.competency.FAIL',
} as const

const fieldOutcomes = {
  APPROVED: 'notifications.fieldChange.APPROVED',
  NEED_MORE_INFORMATION: 'notifications.fieldChange.NEED_MORE_INFORMATION',
  REJECTED: 'notifications.fieldChange.REJECTED',
  // An admin took the field back
  REVOKED: 'notifications.fieldChange.REVOKED',
} as const

// Kept in the common namespace: the bell is on every page, the registration wording is not
const fieldNames = {
  CORPORATE_INCOME_TAX: 'notifications.fieldNames.CORPORATE_INCOME_TAX',
  TAX_FINALIZATION: 'notifications.fieldNames.TAX_FINALIZATION',
  CORPORATE_ACCOUNTING: 'notifications.fieldNames.CORPORATE_ACCOUNTING',
  FINANCIAL_REPORTING: 'notifications.fieldNames.FINANCIAL_REPORTING',
  AUDIT: 'notifications.fieldNames.AUDIT',
  TAX_ADVISORY: 'notifications.fieldNames.TAX_ADVISORY',
} as const

const accessChanges = {
  APPROVED: 'notifications.serviceAccess.APPROVED',
  RETURNED_FOR_REVIEW: 'notifications.serviceAccess.RETURNED_FOR_REVIEW',
  // Told 5 days before violation points hide or suspend the service
  HIDE_NOTICE: 'notifications.serviceAccess.HIDE_NOTICE',
  SUSPEND_NOTICE: 'notifications.serviceAccess.SUSPEND_NOTICE',
  SUSPENDED: 'notifications.serviceAccess.SUSPENDED',
  REINSTATED: 'notifications.serviceAccess.REINSTATED',
} as const

// One bell line per review case step; IN_REVIEW reads differently for the client and the expert
const caseSteps = {
  accepted: 'notifications.reviewCase.status.accepted',
  answered: 'notifications.reviewCase.status.answered',
  EXPERT_DECLINED: 'notifications.reviewCase.status.EXPERT_DECLINED',
  expertWithdrew: 'notifications.reviewCase.status.expertWithdrew',
  expertReturned: 'notifications.reviewCase.status.expertReturned',
  EXPERT_TIMEOUT: 'notifications.reviewCase.status.EXPERT_TIMEOUT',
  AWAITING_ACCEPTANCE: 'notifications.reviewCase.status.AWAITING_ACCEPTANCE',
  AWAITING_FIX: 'notifications.reviewCase.status.AWAITING_FIX',
  fixNotDelivered: 'notifications.reviewCase.status.fixNotDelivered',
  COMPLETED: 'notifications.reviewCase.status.COMPLETED',
  AUTO_CONFIRMED: 'notifications.reviewCase.status.AUTO_CONFIRMED',
  DELIVERY_OVERDUE: 'notifications.reviewCase.status.DELIVERY_OVERDUE',
  DISPUTED: 'notifications.reviewCase.status.DISPUTED',
  RESOLVED: 'notifications.reviewCase.status.RESOLVED',
  TERMINATED: 'notifications.reviewCase.status.TERMINATED',
  WITHDRAWN: 'notifications.reviewCase.status.WITHDRAWN',
  withdrawnClient: 'notifications.reviewCase.status.withdrawnClient',
  expertLocked: 'notifications.reviewCase.status.expertLocked',
  fieldRevoked: 'notifications.reviewCase.status.fieldRevoked',
  fieldRevokedStopped: 'notifications.reviewCase.status.fieldRevokedStopped',
  unpaidCancelled: 'notifications.reviewCase.status.unpaidCancelled',
  CLAIM_REJECTED: 'notifications.reviewCase.status.CLAIM_REJECTED',
  CLAIM_ACCEPTED: 'notifications.reviewCase.status.CLAIM_ACCEPTED',
  claimAgainstExpert: 'notifications.reviewCase.status.claimAgainstExpert',
  CLAIM_REPLIED: 'notifications.reviewCase.status.CLAIM_REPLIED',
  CLAIM_NEGOTIATING: 'notifications.reviewCase.status.CLAIM_NEGOTIATING',
  CLAIM_CLOSED: 'notifications.reviewCase.status.CLAIM_CLOSED',
} as const

const warningSteps = new Set([
  'AWAITING_FIX',
  'fixNotDelivered',
  'CLAIM_REJECTED',
  'claimAgainstExpert',
  'EXPERT_DECLINED',
  'expertWithdrew',
  'expertReturned',
  'expertLocked',
  'fieldRevoked',
  'EXPERT_TIMEOUT',
  'DELIVERY_OVERDUE',
  'DISPUTED',
  'TERMINATED',
])

/**
 * The signed-in account's notifications for the header bell, rendered as shell items. New ones arrive
 * through NotificationStream (SignalR), including read state changes from other tabs.
 */
export function useNotifications({
  bankAccountsPath,
  staffAccountPath = '/account',
  expertCases = false,
  staffRecoveryOnly = false,
  includeSensitiveAuditAlerts = false,
}: {
  /** Where the user manages their bank accounts: a client's wallet instead of the expert income page */
  bankAccountsPath?: string
  staffAccountPath?: string
  expertCases?: boolean
  staffRecoveryOnly?: boolean
  includeSensitiveAuditAlerts?: boolean
} = {}) {
  const passkey = useStaffPasskeyEnabled()
  const { t } = useTranslation('common')
  const { t: admin } = useTranslation('admin')
  const client = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const token = useAuthStore((s) => s.token)
  const session = useAuthStore((s) => s.sessionScope)
  const scope = String(userId ?? 'anon') + ':' + session
  const enabled =
    import.meta.env.DEV &&
    import.meta.env.VITE_D03_ERASURE === 'true' &&
    Boolean(token && userId) &&
    !staffRecoveryOnly
  const options = {
    enabled,
    retry: false,
    gcTime: 0,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  }
  const policy = useQuery({
    ...options,
    queryKey: ['policy-notices', scope],
    queryFn: ({ signal }) => readPolicyNotices(signal),
  })
  const reminders = useQuery({
    ...options,
    queryKey: ['retention-notices', scope],
    queryFn: ({ signal }) => readNotices(signal),
  })
  useDeadlineRefresh(nextDeadline(enabled ? policy.data?.map(n => n.effectiveAt) ?? [] : []), policy.refetch)
  useDeadlineRefresh(nextDeadline(enabled ? reminders.data?.map(n => n.deadline) ?? [] : []), reminders.refetch)
  const local: ShellNotification[] = []
  const casePath = expertCases ? '/expert/cases/' : bankAccountsPath === '/wallet' ? '/cases/' : null
  const unread = useCaseUnread(Boolean(casePath && userId && token))
  if (casePath && userId && token) {
    for (const { reviewCaseId, unreadCount } of unread.data ?? []) {
      if (unreadCount <= 0) continue
      local.push({
        id: ['case-unread', scope, reviewCaseId, unreadCount].join(':'),
        text: t('notifications.caseUnread', { code: caseCode(reviewCaseId), count: unreadCount }),
        to: casePath + encodeURIComponent(reviewCaseId),
      })
    }
  }
  if (enabled) {
    const date = (value: string) =>
      new Date(value).toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        dateStyle: 'short',
        timeStyle: 'short',
      })
    for (const notice of policy.data ?? []) {
      if (Date.parse(notice.effectiveAt) <= Date.now()) continue
      const show = (value: number) =>
        notice.unit === 'bật'
          ? value
            ? 'Bật'
            : 'Tắt'
          : value + ' ' + notice.unit
      local.push({
        id: ['policy', scope, notice.version].join(':'),
        text: [
          notice.label,
          show(notice.previous) + ' → ' + show(notice.value),
          'Từ ' + date(notice.effectiveAt),
          notice.retroactive ? 'Áp dụng cả dữ liệu cũ' : 'Chỉ dữ liệu mới',
        ].join(' · '),
        to: '/privacy',
        tone: 'warning',
      })
    }
    for (const item of reminders.data ?? []) {
      if (!item.deadline || Date.parse(item.deadline) <= Date.now()) continue
      const id = encodeURIComponent(item.id)
      const targets: Record<string, [string, string]> = {
        'draft-warning': ['Sắp hết hạn bản nháp', '/drafts/' + id + '/history'],
        'draft-final-warning': [
          'Nhắc lần cuối trước khi xóa bản nháp',
          '/drafts/' + id + '/history',
        ],
        'chat-warning': ['Sắp hết hạn hội thoại', '/ai-assistant'],
        'working-warning': ['Sắp hết hạn hồ sơ làm việc', '/cases/' + id],
        'archive-warning': ['Sắp hết hạn tải hồ sơ', '/cases/' + id],
      }
      const target = targets[item.kind]
      if (!target) continue
      local.push({
        id: [scope, item.kind, item.id, item.deadline].join(':'),
        text: target[0] + ' · ' + date(item.deadline),
        to: target[1],
        tone: 'warning',
      })
    }
  }
  const key = notificationsKey(userId ?? 'anonymous')
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getMyNotifications(signal),
    enabled: Boolean(token && userId),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: false,
  })
  const refresh = () => client.invalidateQueries({ queryKey: key })
  const markRead = useMutation({
    mutationFn: markNotificationsRead,
    onSettled: refresh,
  })
  const markAllRead = useMutation({
    mutationFn: markAllNotificationsRead,
    onSettled: refresh,
  })

  // Gate 2 result for one service; the link opens that qualification
  const competencyItem = (n: AppNotification): ShellNotification | null => {
    const outcome = n.data.outcome as keyof typeof competencyOutcomes
    if (!(outcome in competencyOutcomes)) return null
    return {
      id: n.id,
      text: t(competencyOutcomes[outcome], {
        service:
          typeof n.data.serviceName === 'string' ? n.data.serviceName : '',
      }),
      to:
        typeof n.data.link === 'string'
          ? n.data.link
          : '/expert/qualifications',
      tone: outcome === 'PENDING_FINAL_APPROVAL' ? undefined : 'warning',
      read: n.readAt != null,
    }
  }

  // Decision on a request to add or replace a field of the public profile
  const fieldItem = (n: AppNotification): ShellNotification | null => {
    const outcome = n.data.outcome as keyof typeof fieldOutcomes
    const field = n.data.field as keyof typeof fieldNames
    if (!(outcome in fieldOutcomes) || !(field in fieldNames)) return null
    return {
      id: n.id,
      text: t(fieldOutcomes[outcome], { field: t(fieldNames[field]) }),
      to: '/expert/bio',
      tone: outcome === 'APPROVED' ? undefined : 'warning',
      read: n.readAt != null,
    }
  }

  // Final approval, return for review, suspension or reinstatement of one service
  const payoutChanges = {
    RECORDED: 'notifications.payout.RECORDED',
    SUCCEEDED: 'notifications.payout.SUCCEEDED',
    FAILED: 'notifications.payout.FAILED',
    ACCOUNT_NEEDED: 'notifications.payout.ACCOUNT_NEEDED',
    ACCOUNT_MISSING: 'notifications.payout.ACCOUNT_MISSING',
    HELD: 'notifications.payout.HELD',
    RELEASED: 'notifications.payout.RELEASED',
  } as const

  const accessItem = (n: AppNotification): ShellNotification | null => {
    const change = n.data.change as keyof typeof accessChanges
    if (!(change in accessChanges)) return null
    return {
      id: n.id,
      text: t(accessChanges[change], {
        service:
          typeof n.data.serviceName === 'string' ? n.data.serviceName : '',
        note: typeof n.data.note === 'string' ? n.data.note : '',
      }),
      to:
        typeof n.data.link === 'string'
          ? n.data.link
          : '/expert/qualifications',
      tone:
        change === 'APPROVED' || change === 'REINSTATED'
          ? undefined
          : 'warning',
      read: n.readAt != null,
    }
  }

  // A review case moved on: the text comes from the new status
  const caseStepItem = (n: AppNotification): ShellNotification | null => {
    const step =
      // An unpaid booking the expert can no longer take: no money moved, so not the refund copy of its note
      n.data.toStatus === 'CANCELLED_UNPAID'
        ? 'unpaidCancelled'
        : n.data.toStatus === 'IN_REVIEW'
          ? n.data.fromStatus === 'AWAITING_USER_INFORMATION'
            ? 'answered'
            : 'accepted'
          : n.data.toStatus === 'DISPUTED' &&
              n.data.fromStatus === 'AWAITING_FIX'
            ? 'fixNotDelivered'
            : n.data.toStatus === 'CLAIM_ACCEPTED' &&
                typeof n.data.link === 'string' &&
                n.data.link.startsWith('/expert/')
              ? 'claimAgainstExpert'
              : n.data.toStatus === 'EXPERT_FIELD_REVOKED'
                ? 'fieldRevoked'
                : n.data.note === 'EXPERT_FIELD_REVOKED'
                  ? 'fieldRevokedStopped'
                  : n.data.note === 'EXPERT_LOCKED'
                    ? 'expertLocked'
                    : n.data.note === 'EXPERT_WITHDREW'
                      ? 'expertWithdrew'
                      : n.data.note === 'EXPERT_RETURNED'
                        ? 'expertReturned'
                        : // The client gets their own copy of a withdrawal (their link is /cases/…, the expert's /expert/cases/…)
                          n.data.toStatus === 'WITHDRAWN' &&
                            typeof n.data.link === 'string' &&
                            n.data.link.startsWith('/cases/')
                          ? 'withdrawnClient'
                          : (n.data.toStatus as keyof typeof caseSteps)
    if (!(step in caseSteps)) return null
    return {
      id: n.id,
      text: t(caseSteps[step]),
      to: typeof n.data.link === 'string' ? n.data.link : '/cases',
      tone: warningSteps.has(step) ? 'warning' : undefined,
      read: n.readAt != null,
    }
  }

  const toShell = (n: AppNotification): ShellNotification | null => {
    switch (n.type) {
      case 'SENSITIVE_DOWNLOAD_ALERT': {
        const { accountName, occurredAt, recordCount } = n.data
        if (
          typeof occurredAt === 'string' &&
          Number.isFinite(Date.parse(occurredAt)) &&
          typeof recordCount === 'number'
        ) {
          return {
            id: n.id,
            text: t('notifications.sensitiveDownloadAlertSummary', {
              account:
                typeof accountName === 'string' && accountName.trim()
                  ? accountName
                  : t('notifications.sensitiveDownloadAlertUnknownAccount'),
              count: recordCount,
              at: new Intl.DateTimeFormat(undefined, {
                dateStyle: 'short',
                timeStyle: 'short',
              }).format(new Date(occurredAt)),
            }),
            tone: 'warning',
            read: n.readAt != null,
          }
        }
        if (!includeSensitiveAuditAlerts) return null
        return {
          id: n.id,
          text: t('notifications.sensitiveDownloadAlert'),
          to:
            typeof n.data.alertId === 'string'
              ? `/admin/sensitive-audit?alert=${encodeURIComponent(n.data.alertId)}`
              : '/admin/sensitive-audit',
          tone: 'warning',
          read: n.readAt != null,
        }
      }
      case 'STAFF_PASSKEY_RECOVERY_REQUESTED':
      case 'STAFF_PASSKEY_RECOVERY_REJECTED':
      case 'STAFF_PASSKEY_RECOVERY_APPROVED':
        if (!passkey) return null
        return {
          id: n.id,
          text: t(
            n.type === 'STAFF_PASSKEY_RECOVERY_REQUESTED'
              ? 'notifications.staffRecovery.requested'
              : n.type === 'STAFF_PASSKEY_RECOVERY_REJECTED'
                ? 'notifications.staffRecovery.rejected'
                : 'notifications.staffRecovery.approved'
          ),
          to:
            n.type === 'STAFF_PASSKEY_RECOVERY_REQUESTED'
              ? staffAccountPath + '#staff-recovery'
              : staffAccountPath,
          tone: 'warning',
          read: n.readAt != null,
        }
      default:
        if (staffRecoveryOnly) return null
    }
    if (
      n.type === 'TEMPLATE_DECIDED' &&
      typeof n.data.templateId === 'string'
    ) {
      const rejected = n.data.status === 'REJECTED'
      return {
        id: n.id,
        text: `${n.data.code} · ${admin(rejected ? 'templateApproval.rejected' : 'templateApproval.approved')}`,
        to: `/knowledge/templates/${n.data.templateId}`,
        tone: rejected ? 'warning' : undefined,
        read: n.readAt != null,
      }
    }
    // The admin took the one extension: the decision is now due later
    if (n.type === 'REVIEW_CASE_DISPUTE_EXTENDED')
      return {
        id: n.id,
        text: t('notifications.reviewCase.disputeExtended', {
          at:
            typeof n.data.decideBy === 'string'
              ? new Date(n.data.decideBy).toLocaleString('vi-VN', {
                  hour: '2-digit',
                  minute: '2-digit',
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                })
              : '',
        }),
        to: typeof n.data.link === 'string' ? n.data.link : '/cases',
        read: n.readAt != null,
      }
    // The admin has not decided a dispute by its deadline; the fee stays held
    if (n.type === 'REVIEW_CASE_DISPUTE_OVERDUE')
      return {
        id: n.id,
        text: t('notifications.reviewCase.disputeOverdue'),
        to: typeof n.data.link === 'string' ? n.data.link : '/cases',
        tone: 'warning',
        read: n.readAt != null,
      }
    // A case counted against the expert; points by kind as in ViolationRules (unanswered request or fix, or late 1, withdrew or lost dispute 2, never delivered 3)
    if (n.type === 'EXPERT_VIOLATION_RECORDED') {
      const kind =
        n.data.kind === 'NO_RESPONSE' ||
        n.data.kind === 'FIX_IGNORED' ||
        n.data.kind === 'WITHDREW' ||
        n.data.kind === 'DISPUTE_UPHELD' ||
        n.data.kind === 'NO_DELIVERY'
          ? n.data.kind
          : 'LATE'
      return {
        id: n.id,
        text: t(`notifications.violation.${kind}`),
        to:
          typeof n.data.link === 'string'
            ? n.data.link
            : '/expert/availability',
        tone: 'warning',
        read: n.readAt != null,
      }
    }
    // The expert answered this reviewer's Gate 1 request for more information
    if (n.type === 'EXPERT_APPLICATION_SUPPLEMENTED')
      return {
        id: n.id,
        text: t('notifications.applicationSupplemented', {
          name: typeof n.data.expertName === 'string' ? n.data.expertName : '',
        }),
        to: typeof n.data.link === 'string' ? n.data.link : '/reviewer/gate-1',
        read: n.readAt != null,
      }
    // The client's answer, or the expert's delivery or fix, is due in a few hours
    if (n.type === 'REVIEW_CASE_WORK_DUE') {
      const forClient = n.data.status === 'AWAITING_USER_INFORMATION'
      return {
        id: n.id,
        text: t(
          forClient
            ? 'notifications.reviewCase.answerDue'
            : n.data.status === 'AWAITING_FIX'
              ? 'notifications.reviewCase.fixDue'
              : 'notifications.reviewCase.deliveryDue'
        ),
        to:
          typeof n.data.link === 'string'
            ? n.data.link
            : forClient
              ? '/cases'
              : '/expert/cases',
        tone: 'warning',
        read: n.readAt != null,
      }
    }
    // The expert's dispute statement window ends in a few hours
    if (n.type === 'REVIEW_CASE_STATEMENT_DUE')
      return {
        id: n.id,
        text: t('notifications.reviewCase.statementDue'),
        to: typeof n.data.link === 'string' ? n.data.link : '/expert/cases',
        tone: 'warning',
        read: n.readAt != null,
      }
    if (
      n.type === 'REVIEW_CASE_REQUESTED' ||
      n.type === 'REVIEW_CASE_RESPONSE_DUE'
    )
      return {
        id: n.id,
        text: t(
          n.type === 'REVIEW_CASE_REQUESTED'
            ? 'notifications.reviewCase.requested'
            : 'notifications.reviewCase.responseDue'
        ),
        to: typeof n.data.link === 'string' ? n.data.link : '/expert/cases',
        tone: n.type === 'REVIEW_CASE_RESPONSE_DUE' ? 'warning' : undefined,
        read: n.readAt != null,
      }
    if (n.type === 'REVIEW_CASE_STATUS_CHANGED') return caseStepItem(n)
    // The expert asked for more working days (client), or the client answered (expert)
    if (
      n.type === 'REVIEW_CASE_EXTENSION_REQUESTED' ||
      n.type === 'REVIEW_CASE_EXTENSION_DECIDED'
    ) {
      const days = typeof n.data.days === 'number' ? n.data.days : 0
      const requested = n.type === 'REVIEW_CASE_EXTENSION_REQUESTED'
      return {
        id: n.id,
        text: t(
          requested
            ? 'notifications.reviewCase.extensionRequested'
            : n.data.accepted === true
              ? 'notifications.reviewCase.extensionAccepted'
              : 'notifications.reviewCase.extensionDeclined',
          { days }
        ),
        to:
          typeof n.data.link === 'string'
            ? n.data.link
            : requested
              ? '/cases'
              : '/expert/cases',
        tone: requested || n.data.accepted !== true ? 'warning' : undefined,
        read: n.readAt != null,
      }
    }
    if (
      n.type === 'REVIEW_CASE_INFO_REQUESTED' ||
      n.type === 'REVIEW_CASE_ACCEPTANCE_DUE'
    )
      return {
        id: n.id,
        text: t(
          n.type === 'REVIEW_CASE_INFO_REQUESTED'
            ? 'notifications.reviewCase.infoRequested'
            : 'notifications.reviewCase.acceptanceDue'
        ),
        to: typeof n.data.link === 'string' ? n.data.link : '/cases',
        tone: 'warning',
        read: n.readAt != null,
      }
    if (n.type === 'EXPERT_COMPETENCY_DECIDED') return competencyItem(n)
    if (n.type === 'EXPERT_SERVICE_ACCESS_CHANGED') return accessItem(n)
    if (n.type === 'EXPERT_FIELD_CHANGE_DECIDED') return fieldItem(n)
    if (n.type === 'CLIENT_REFUND_ACCOUNT_REJECTED')
      return {
        id: n.id,
        text: t('notifications.refund.ACCOUNT_REJECTED', {
          account: `${String(n.data.bankName ?? '')} •••• ${String(n.data.accountLast4 ?? '')}`,
          reason: typeof n.data.reason === 'string' ? n.data.reason : '',
        }),
        to: '/wallet',
        tone: 'warning',
        read: n.readAt != null,
      }
    if (n.type === 'EXPERT_BANK_ACCOUNT_REJECTED')
      return {
        id: n.id,
        text: t('notifications.bankAccountRejected', {
          account: `${String(n.data.bankName ?? '')} •••• ${String(n.data.accountLast4 ?? '')}`,
          reason: typeof n.data.reason === 'string' ? n.data.reason : '',
        }),
        to:
          bankAccountsPath ??
          (typeof n.data.link === 'string' ? n.data.link : '/expert/income'),
        tone: 'warning',
        read: n.readAt != null,
      }
    // A client's case fee coming back by transfer: recorded, reminded on days 7/14/30 without an account, sent,
    // or failed (give the account again)
    if (
      n.type === 'EXPERT_PAYOUT_NOTICE' &&
      n.data.payoutType === 'USER_REFUND'
    ) {
      const change =
        n.data.change === 'SUCCEEDED'
          ? 'SUCCEEDED'
          : n.data.change === 'FAILED' || n.data.change === 'ACCOUNT_NEEDED'
            ? 'FAILED'
            : n.data.change === 'ACCOUNT_MISSING'
              ? 'ACCOUNT_MISSING'
              : n.data.change === 'EXTRA_RECORDED'
                ? 'EXTRA_RECORDED'
                : 'RECORDED'
      return {
        id: n.id,
        text: t(`notifications.refund.${change}`, {
          amount: Number(n.data.amount).toLocaleString('vi-VN'),
        }),
        to: typeof n.data.link === 'string' ? n.data.link : '/wallet',
        tone:
          change === 'FAILED' || change === 'ACCOUNT_MISSING'
            ? 'warning'
            : undefined,
        read: n.readAt != null,
      }
    }
    if (n.type === 'EXPERT_PAYOUT_NOTICE') {
      const change = n.data.change as keyof typeof payoutChanges
      if (!(change in payoutChanges)) return null
      return {
        id: n.id,
        text: t(payoutChanges[change], {
          amount: Number(n.data.amount).toLocaleString('vi-VN'),
          date:
            typeof n.data.transferableFrom === 'string'
              ? new Date(n.data.transferableFrom).toLocaleDateString('vi-VN', {
                  timeZone: 'Asia/Ho_Chi_Minh',
                })
              : '',
        }),
        to: typeof n.data.link === 'string' ? n.data.link : '/expert/income',
        tone:
          change === 'RECORDED' || change === 'SUCCEEDED'
            ? undefined
            : 'warning',
        read: n.readAt != null,
      }
    }
    if (n.type === 'EXPERT_DOCUMENT_TYPE_ACTIVE_CHANGED')
      return {
        id: n.id,
        text: t(
          n.data.active === true
            ? 'notifications.documentTypeReopened'
            : 'notifications.documentTypePaused',
          {
            name:
              typeof n.data.documentTypeName === 'string'
                ? n.data.documentTypeName
                : '',
          }
        ),
        to: typeof n.data.link === 'string' ? n.data.link : '/expert/services',
        tone: n.data.active === true ? undefined : 'warning',
        read: n.readAt != null,
      }
    if (n.type === 'EXPERT_PRICE_OUT_OF_RANGE')
      return {
        id: n.id,
        text: t('notifications.priceOutOfRange', {
          service:
            typeof n.data.serviceName === 'string' ? n.data.serviceName : '',
          min: Number(n.data.minFee).toLocaleString('vi-VN'),
          max: Number(n.data.maxFee).toLocaleString('vi-VN'),
        }),
        to: typeof n.data.link === 'string' ? n.data.link : '/expert/services',
        tone: 'warning',
        read: n.readAt != null,
      }
    if (
      n.type === 'PLATFORM_FEE_CHANGE_ANNOUNCED' ||
      n.type === 'PLATFORM_FEE_CHANGE_CANCELLED'
    ) {
      const announced = n.type === 'PLATFORM_FEE_CHANGE_ANNOUNCED'
      return {
        id: n.id,
        text: t(
          announced
            ? 'notifications.platformFee.announced'
            : 'notifications.platformFee.cancelled',
          {
            service:
              typeof n.data.serviceName === 'string' ? n.data.serviceName : '',
            from: n.data.currentPercent,
            to: n.data.newPercent,
            // The effective day starts at 00:00 Vietnam time, stored in UTC
            date:
              typeof n.data.effectiveFrom === 'string'
                ? new Date(n.data.effectiveFrom).toLocaleDateString('vi-VN', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                  })
                : '',
          }
        ),
        to: typeof n.data.link === 'string' ? n.data.link : '/expert/services',
        tone: announced ? 'warning' : undefined,
        read: n.readAt != null,
      }
    }
    if (n.type !== 'EXPERT_ELIGIBILITY_DECIDED') return null
    const outcome = n.data.outcome as keyof typeof outcomes
    if (!(outcome in outcomes)) return null
    return {
      id: n.id,
      text: t(outcomes[outcome]),
      to: typeof n.data.link === 'string' ? n.data.link : '/expert/application',
      tone: outcome === 'ELIGIBLE' ? undefined : 'warning',
      read: n.readAt != null,
    }
  }

  return {
    notifications: [
      ...local,
      ...(query.data?.items ?? []).flatMap((n) => {
        const item = toShell(n)
        if (!item) return []
        // Case notices name their case, so several open cases can be told apart in the bell
        return typeof n.data.reviewCaseId === 'string'
          ? { ...item, text: `${caseCode(n.data.reviewCaseId)} · ${item.text}` }
          : item
      }),
    ],
    onMarkRead: (ids: string[]) => markRead.mutate(ids),
    onMarkAllRead: () => markAllRead.mutate(),
  }
}
