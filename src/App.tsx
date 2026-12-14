import { RouterProvider } from 'react-router'
import { router } from '@/app/router'
import { AppProviders } from '@/app/providers'
import { PwaUpdatePrompt } from '@/app/pwa-update-prompt'

export default function App() {
  return (
    <AppProviders>
      <PwaUpdatePrompt />
      <RouterProvider router={router} />
    </AppProviders>
  )
}
