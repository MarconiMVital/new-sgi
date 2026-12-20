import 'server-only'
import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import type { Database } from './database'
import { AccessError, scope, type Scope } from './contracts'
import { digest } from './vault'
import { provider } from './provider'

interface Entry {
  vault: string
  subject: string
  provider_session_id: string
}
function required(): never {
  throw new AccessError('AUTH_REQUIRED')
}
export function makeSessions(db: Database, connect = provider) {
  async function read(token: string, platform: boolean, activity = false, expected?: string) {
    const hash = digest(token),
      lease = randomUUID()
    let record: Entry | undefined
    for (let attempt = 0; attempt < 24; attempt++) {
      const [r] = await db.rows<Entry>(
        `update sgi.sessions s set refresh_lease=$2,refresh_until=now()+interval '25 seconds'
       where handle_digest=$1 and (role='platform')=$3 and ($4::uuid is null or s.id=$4) and revoked_at is null and vault is not null
       and exists(select from sgi.session_scope(s.provider_session_id,s.subject))
       and (refresh_lease is null or refresh_until<=now()) returning vault,subject,provider_session_id`,
        [hash, lease, platform, expected ?? null],
      )
      if (r) {
        record = r
        break
      }
      const busy = await db.rows(
        "select id from sgi.sessions where handle_digest=$1 and refresh_until>now() and revoked_at is null and (role='platform')=$2 and ($3::uuid is null or id=$3)",
        [hash, platform, expected ?? null],
      )
      if (!busy.length) required()
      await pause(100)
    }
    if (!record) throw new AccessError('UNAVAILABLE')
    try {
      const client = connect(record.vault),
        who = await client.identity()
      if (who.subject !== record.subject || who.sid !== record.provider_session_id) required()
      const [raw] = await db.rows<Scope>(
        `with updated as (
       update sgi.sessions s set vault=$3,refresh_lease=null,refresh_until=null,
        activity_at=case when $4 then now() else activity_at end
       where handle_digest=$1 and refresh_lease=$2 and ($5::uuid is null or s.id=$5)
       and exists(select from sgi.session_scope(s.provider_session_id,s.subject)) returning subject,provider_session_id)
       select a.* from updated u cross join lateral sgi.session_scope(u.provider_session_id,u.subject) a`,
        [hash, lease, client.seal(), activity, expected ?? null],
      )
      if (!raw) required()
      return { view: scope.parse(raw), sid: who.sid, subject: who.subject }
    } finally {
      await db.rows(
        'update sgi.sessions set refresh_lease=null,refresh_until=null where handle_digest=$1 and refresh_lease=$2',
        [hash, lease],
      )
    }
  }
  async function logout(token: string, platform: boolean, expected: string) {
    const [row] = await db.transaction(async (q) => {
      const key = digest(token)
      const found = await q.rows<{ vault: string | null }>(
        "select vault from sgi.sessions where handle_digest=$1 and id=$2 and (role='platform')=$3 for update",
        [key, expected, platform],
      )
      if (!found.length) required()
      await q.rows(
        'update sgi.sessions set revoked_at=coalesce(revoked_at,now()),vault=null,refresh_lease=null where handle_digest=$1',
        [key],
      )
      return found
    })
    if (row?.vault)
      await connect(row.vault)
        .logout()
        .catch(() => {})
  }
  async function active(sid: string, subject: string) {
    return (
      (await db.rows('select context from sgi.session_scope($1,$2)', [sid, subject])).length === 1
    )
  }
  async function changeStatus(sid: string, subject: string, target: string, suspend: boolean) {
    const [r] = await db.rows<{ ok: boolean }>('select sgi.set_company_status($1,$2,$3,$4) as ok', [
      sid,
      subject,
      target,
      suspend,
    ])
    if (!r?.ok) throw new AccessError('ACTION_FORBIDDEN')
  }
  async function provision(sid: string, subject: string, employee: string, email: string) {
    const [r] = await db.rows<{ ok: boolean }>('select sgi.request_account($1,$2,$3,$4) as ok', [
      sid,
      subject,
      employee,
      email,
    ])
    if (!r?.ok) throw new AccessError('ACTION_FORBIDDEN')
  }
  return { read, logout, active, changeStatus, provision }
}
