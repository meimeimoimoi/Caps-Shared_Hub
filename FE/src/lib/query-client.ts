import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => count < 1 && (error as { status?: number } | null)?.status !== 429,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
    mutations: { retry: 0 },
  },
})

export function clearPrivateQueries() {
  void queryClient.cancelQueries()
  queryClient.clear()
}
