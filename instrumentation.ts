import type { Instrumentation } from 'next'

export const onRequestError: Instrumentation.onRequestError = async () => {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    try {
      const { db } = await import('@/lib/auth/database')
      await db.rows('select sgi.record_web_failure()')
    } catch {
      // Preservar o erro original se o banco também estiver indisponível.
      console.error('SGI_TECHNICAL_LOG_UNAVAILABLE')
    }
  }
}
