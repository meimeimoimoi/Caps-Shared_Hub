import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api-client'
import { useAuthStore } from '../store/authStore'

type State = 'DISABLED' | 'UNCONFIGURED' | 'ENROLL' | 'VERIFY' | 'VERIFIED' | 'RECOVER' | 'CONTACT_ADMIN'

// Observe the session gate without issuing additional requests from individual controls.
export function useStaffPasskeyEnabled() {
  return useStaffState(false).data === 'VERIFIED'
}

export function useStaffState(enabled = true, monitor = false) {
  const id = useAuthStore((s) => s.user?.id)
  const session = useAuthStore((s) => s.sessionScope)
  return useQuery({
    queryKey: ['private', 'staff-state', id, session],
    enabled: enabled && !!id,
    retry: false,
    staleTime: 5000,
    refetchInterval: monitor ? 30000 : false,

    queryFn: async ({ signal }) => {
      const result = await api.get<{ data: State }>(
        '/api/v1/auth/staff-verification/state',
        { signal }
      )
      return result.data
    },
  })
}
