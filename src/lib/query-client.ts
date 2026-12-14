import { QueryClient } from '@tanstack/react-query'
import { errorCode } from './errors'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => {
        const code = errorCode(error)
        // Never retry authorisation / validation failures.
        if (['permission_denied', 'not_a_member', 'not_authenticated', 'backend_not_configured'].includes(code)) return false
        return count < 2
      },
    },
    mutations: { retry: false },
  },
})
