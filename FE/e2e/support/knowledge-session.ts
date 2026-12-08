import type { Page } from '@playwright/test'

/** Isolated test session. Every unmatched API call stays mocked rather than reaching the real gateway. */
export async function knowledgeSession(page: Page) {
  const user = {
    id: 'dashboard-test-user',
    name: 'Knowledge Admin',
    email: 'dashboard@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['KNOWLEDGE_ADMIN'],
    permissions: ['KnowledgeManage'],
  }
  const backendUser = {
    ...user,
    userId: user.id,
    displayName: user.name,
    phone: null,
  }
  await page.addInitScript((account) => {
    localStorage.setItem(
      'caps-auth',
      JSON.stringify({
        state: { user: account, isAuthenticated: true },
        version: 1,
      })
    )
  }, user)
  await page.route(/\/api\/v1\//, (route) =>
    route.fulfill({
      status: 404,
      json: { success: false, message: 'Not provided by this test' },
    })
  )
  await page.route('**/api/v1/auth/refresh-token', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          accessToken: 'knowledge-ui-test-token',
          expiresIn: 3600,
          user: backendUser,
        },
      },
    })
  )
  await page.route('**/api/v1/users/me', (route) =>
    route.fulfill({ json: { success: true, data: backendUser } })
  )
}
