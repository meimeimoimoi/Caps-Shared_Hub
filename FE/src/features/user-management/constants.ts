/* Account roles and statuses use translation keys from admin.json. */
export const USER_ROLES = [
  'CLIENT',
  'EXPERT',
  'REVIEWER',
  'KNOWLEDGE_ADMIN',
  'SYSTEM_ADMIN',
] as const

export const USER_STATUS = {
  ACTIVE: { label: 'users.status.ACTIVE', tone: 'success' },
  PENDING_VERIFICATION: { label: 'users.status.PENDING_VERIFICATION', tone: 'warning' },
  LOCKED: { label: 'users.status.LOCKED', tone: 'danger' },
} as const

export const ALL = 'ALL'

export const USER_ROLE_BADGE_CLASS: Record<(typeof USER_ROLES)[number], string> = {
  CLIENT: 'bg-sunken text-fg border-border',
  EXPERT: 'bg-info-soft text-info border-info/25',
  REVIEWER: 'bg-warning-soft text-warning border-warning/25',
  KNOWLEDGE_ADMIN: 'bg-success-soft text-success border-success/25',
  SYSTEM_ADMIN: 'bg-accent-soft text-accent-text border-accent/25',
}
