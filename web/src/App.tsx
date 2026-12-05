import { Toaster } from '@/components/ui/sonner'
import { LoginPage } from '@/pages/LoginPage'

export default function App() {
  return (
    <>
      <LoginPage />
      <Toaster richColors />
    </>
  )
}
