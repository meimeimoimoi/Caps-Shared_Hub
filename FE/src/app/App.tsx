import { AppProvider } from './providers/AppProvider'
import { AppRoutes } from './routes'
import { StaffVerificationDialog } from '@/features/auth/components/StaffVerificationDialog'

export function App() {
  return (
    <AppProvider>
      <AppRoutes />
      <StaffVerificationDialog />
    </AppProvider>
  )
}

export default App
