/**
 * App paths shared by route guards, redirects and navigation. Keep in step with app/routes/index.tsx.
 */
export const PATHS = {
  home: '/',
  login: '/login',
  verifyEmail: '/verify-email',
  aiAssistant: '/ai-assistant',
  dashboard: '/dashboard',
  cases: '/cases',
  wallet: '/wallet',
  account: '/account',
  drafts: '/drafts',
  marketplace: '/marketplace',
  experts: '/experts',
  expert: '/expert',
  expertOverview: '/expert/overview',
  expertApplication: '/expert/application',
  admin: '/admin',
  knowledge: '/knowledge',
  reviewer: '/reviewer',
} as const
