import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import './globals.css'
import './auth.css'

export const metadata: Metadata = {
  title: 'SGI',
  description: 'Gestão integrada de logística, frota e rateio por projeto.',
  robots: { index: false, follow: false },
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  )
}
