import 'server-only'
import type { Query } from './database'
import type { NativeKind, Purpose, Role } from './contracts'
import { AccessError } from './contracts'
import { digest, verifier } from './vault'

export interface Target {
  subject: string
  account_id: string | null
  org_id: string | null
  generation: string | null
  credential_version: string
  role: Role
  state: string
  enabled: boolean
  suspended: boolean
  has_password: boolean
  email: string
}
export interface Challenge {
  id: string
  handle_digest: string
  subject: string | null
  account_id: string | null
  org_id: string | null
  generation: string | null
  credential_version: string | null
  purpose: Purpose
  state: string
  attempts: number
  vault: string | null
  verifier: string | null
  provider_session_id: string | null
  password_changed: boolean
  eligible: boolean
  native_current: boolean
  rate_key: string
  native_kind: NativeKind | null
  live: boolean
  cooldown: boolean
  grant_live: boolean
  job: string | null
}
export async function lookup(q: Query, company: string | null, email: string) {
  return (
    await q.rows<Target>('select * from sgi.auth_target($1,$2,$3)', [
      company,
      email,
      company === null,
    ])
  )[0]
}
export async function currentTarget(q: Query, subject: string, org: string | null) {
  return (await q.rows<Target>('select * from sgi.identity_target($1,$2)', [subject, org]))[0]
}
export function eligible(t: Target | undefined, purpose: Purpose) {
  if (!t || !t.enabled || t.suspended) return false
  if (purpose === 'activate') return t.state === 'pending'
  if (t.state !== 'active') return false
  return purpose === 'recover' || t.role === (purpose === 'admin_login' ? 'admin' : 'platform')
}
export async function lock(q: Query, subject: string, org: string | null) {
  await q.rows('select sgi.lock_auth_context($1,$2)', [subject, org])
}
export async function challenge(q: Query, token: string, byGrant = false) {
  const column = byGrant ? 'grant_digest' : 'handle_digest'
  // Manter a ordem empresa → identidade → desafio em todas as transações.
  const key = digest(token)
  const [owner] = await q.rows<{ subject: string | null; org_id: string | null }>(
    `select subject,org_id from sgi.auth_challenges where ${column}=$1`,
    [key],
  )
  if (owner?.subject) await lock(q, owner.subject, owner.org_id)
  const rows = await q.rows<Challenge>(
    `select h.*,sgi.challenge_eligible(h) as eligible,
 coalesce(sgi.native_current(h),false) as native_current,
 h.expires_at>clock_timestamp() as live,h.sent_at>clock_timestamp()-interval '60 s' as cooldown,
 h.grant_until>clock_timestamp() as grant_live,d.id as job
 from sgi.auth_challenges h left join sgi.auth_deliveries d on d.challenge_id=h.id
 where h.${column}=$1 for update of h`,
    [key],
  )
  return rows[0]
}
export async function limit(
  q: Query,
  label: string,
  value: string,
  maximum: number,
  seconds: number,
) {
  const key = verifier(label, value)
  const [row] = await q.rows<{ count: number; wait: number }>(
    `insert into sgi.auth_limits as l(key,attempts) values($1,1)
 on conflict(key) do update set attempts=case when l.since<=now()-$2*interval '1 second' then 1 else least(l.attempts+1,$3+1) end,
 since=case when l.since<=now()-$2*interval '1 second' then now() else l.since end
 returning attempts as count, greatest(1,ceil(extract(epoch from since+$2*interval '1 second'-now())))::int as wait`,
    [key, seconds, maximum],
  )
  if (!row || row.count > maximum) throw new AccessError('RATE_LIMITED', row?.wait ?? seconds)
}
