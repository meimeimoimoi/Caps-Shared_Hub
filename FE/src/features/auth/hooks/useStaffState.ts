import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api-client'
import { useAuthStore } from '../store/authStore'

type State = 'ENROLL' | 'VERIFY' | 'VERIFIED' | 'RECOVER' | 'CONTACT_ADMIN'

export function useStaffState(enabled = true) {
  const id = useAuthStore((s) => s.user?.id)
  const session = useAuthStore((s) => s.sessionScope)
  return useQuery({
    queryKey: ['private', 'staff-state', id, session],
    enabled:
      enabled && !!id && import.meta.env.VITE_STAFF_VERIFICATION === 'true',
    retry: false,
    staleTime: 5000,
    queryFn: async ({ signal }) => {
      const result = await api.get<{ data: State }>(
        '/api/v1/auth/staff-verification/state',
        { signal }
      )
      return result.data
    },
  })
}
