import { z } from 'zod'

const exactAddresses = z.array(z.email().refine((email) => !email.includes('*'))).nonempty()

function parseRecipients(value: string | undefined) {
  const addresses = (value ?? '').split(',').map((email) => email.trim().toLowerCase())
    .filter(Boolean)
  const parsed = exactAddresses.safeParse(addresses)
  return parsed.success ? new Set(parsed.data) : new Set<string>()
}

/** O chamador já conferiu o ambiente e a referência do projeto Dev. */
export function recipientPolicy(env: { get(name: string): string | undefined }, local: boolean) {
  const base = parseRecipients(env.get('SGI_ALLOWED_RECIPIENTS'))
  if (local || base.size === 0) return { base, permitted: base }
  const extra = parseRecipients(env.get('SGI_EXTRA_ALLOWED_RECIPIENTS'))
  return { base, permitted: new Set([...base, ...extra]) }
}
