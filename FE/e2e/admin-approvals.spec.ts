import { test, expect } from '@playwright/test'

test('final approval queue handles empty, populated and responsive states', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const user = {
    id: 'billing-admin',
    name: 'System Admin',
    email: 'admin@example.test',
    status: 'ACTIVE',
    emailVerified: true,
    roles: ['SYSTEM_ADMIN'],
    permissions: [
      'UserManage',
      'DisputeResolve',
      'PayoutManage',
      'BillingManage',
      'ExpertApprove',
      'PricingManage',
    ],
  }
  await page.addInitScript(
    (account) =>
      localStorage.setItem(
        'caps-auth',
        JSON.stringify({
          state: { user: account, isAuthenticated: true },
          version: 1,
        })
      ),
    user
  )
  await page.route(/\/api\/v1\//, (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } })
  )
  const backend = { ...user, userId: user.id, displayName: user.name }
  await page.route('**/api/v1/auth/refresh-token', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: { accessToken: 'test-token', expiresIn: 3600, user: backend },
      },
    })
  )
  await page.route('**/api/v1/users/me', (route) =>
    route.fulfill({ json: { success: true, data: backend } })
  )
  await page.route('**/api/v1/admin/users?*', (route) =>
    route.fulfill({
      json: {
        data: {
          total: 2,
          items: [
            {
              id: 'client',
              fullName: 'Nguyễn Minh Anh',
              email: 'client@example.test',
              roles: ['USER'],
              status: 'ACTIVE',
              createdAt: '2026-12-01',
              lastSignInAt: null,
            },
            {
              id: 'expert',
              fullName: 'Trần Quốc Bảo',
              email: 'expert@example.test',
              roles: ['EXPERT'],
              status: 'ACTIVE',
              createdAt: '2026-12-01',
              lastSignInAt: null,
            },
          ],
        },
      },
    })
  )
  await page.route('**/api/v1/admin/experts/managed', (route) =>
    route.fulfill({
      json: {
        success: true,
        data: [
          {
            id: 'expert-service',
            expertUserId: 'expert',
            history: [],
            fields: [],
            acceptingRequests: true,
            serviceName: 'Xác minh bởi chuyên gia',
            fee: 1000000,
            displayName: 'Trần Quốc Bảo',
            email: 'expert@example.test',
            status: 'ACTIVE',
            accountStatus: 'ACTIVE',
            violationPoints: 0,
          },
        ],
      },
    })
  )
  let populated = false
  await page.route('**/api/v1/admin/experts/approvals/queue/counts', route => route.fulfill({json:{data:{applications:{},qualifications:{PENDING_FINAL_APPROVAL:1}}}}))
  await page.route('**/api/v1/admin/experts/approvals/queue?*', route => {
    const q = new URL(route.request().url()).searchParams.get('q')
    const items = populated && !q ? [{id:'approval-test',gate:'GATE_2',applicantUserId:'expert',displayName:'Trần Quốc Bảo',yearsExperience:10,fields:[],serviceCode:'review',serviceName:'Xác minh bởi chuyên gia',status:'PENDING_FINAL_APPROVAL',submittedAt:new Date().toISOString(),isReapplication:false,finalApprovalDueAt:new Date(Date.now()+86400000).toISOString(),finalApprovalOverdue:false}] : []
    return route.fulfill({json:{data:{items,page:1,pageSize:10,total:items.length}}})
  })
  await page.setViewportSize({width:1440,height:1000})
  await page.goto('/admin/experts/approvals')
  await expect(page.getByRole('table')).toHaveCount(0)
  await expect(page.getByRole('link',{name:'Xem hồ sơ đang ở các bước trước'})).toBeVisible()
  await page.screenshot({path:'test-results/approvals-empty.png',fullPage:true})
  populated = true
  await page.getByRole('button',{name:'Làm mới',exact:true}).click()
  await expect(page.getByRole('table')).toContainText('Trần Quốc Bảo')
  await expect(page.getByRole('combobox',{name:/Chờ phê duyệt cuối/})).not.toContainText('(1)')
  await page.screenshot({path:'test-results/approvals-desktop.png',fullPage:true})
  await page.setViewportSize({width:390,height:844})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
  await page.screenshot({path:'test-results/approvals-mobile.png',fullPage:true})
  const search = page.getByRole('searchbox',{name:'Tìm theo tên hoặc email người đăng ký'})
  await search.fill('Không tồn tại')
  await expect(page.getByRole('table')).toHaveCount(0)
  await page.getByRole('button',{name:'Đặt lại bộ lọc'}).click()
  await expect(page.getByRole('table')).toBeVisible()
})
