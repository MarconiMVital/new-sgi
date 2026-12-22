import 'server-only'
import { randomUUID } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import type { Database } from './database'
import { AccessError, scope, type Scope } from './contracts'
import { digest } from './vault'
import { provider } from './provider'
import { sessionPermissions } from '@/lib/permissions/contracts'
import { z } from 'zod'

interface Entry {
  vault: string
  subject: string
  provider_session_id: string
}
function required(): never {
  throw new AccessError('AUTH_REQUIRED')
}
export function makeSessions(db: Database, connect = provider) {
  async function readByDigest(
    hash: string,
    platform: boolean,
    activity: boolean,
    expected?: string,
    onVerifiedToken?: (token: string) => void,
  ) {
    const lease = randomUUID()
    const eligible = `s.handle_digest=$1 and (s.role='platform')=$2 and ($3::uuid is null or s.id=$3)
       and s.revoked_at is null and s.vault is not null
       and exists(select from sgi.session_scope(s.provider_session_id,s.subject))`
    const context = [hash, platform, expected ?? null]
    let record: Entry | undefined
    for (let attempt = 0; attempt < 24; attempt++) {
      const [r] = await db.rows<Entry>(
        `update sgi.sessions s set refresh_lease=$4,refresh_until=now()+interval '25 seconds'
       where ${eligible}
       and (refresh_lease is null or refresh_until<=now()) returning vault,subject,provider_session_id`,
        [...context, lease],
      )
      if (r) {
        record = r
        break
      }
      const [session] = await db.rows<{ busy: boolean }>(
        `select refresh_lease is not null and refresh_until>now() as busy
         from sgi.sessions s where ${eligible}`,
        context,
      )
      if (!session) required()
      // Outra leitura pode ter liberado o cofre entre o UPDATE e o SELECT.
      if (session.busy) await pause(100)
    }
    if (!record) throw new AccessError('UNAVAILABLE')
    try {
      const client = connect(record.vault),
        who = await client.identity(onVerifiedToken)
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
  function read(token: string, platform: boolean, activity = false, expected?: string) {
    return readByDigest(digest(token), platform, activity, expected)
  }
  // Somente o transporte privado precisa do JWT conferido. A sessão pública retorna apenas a projeção.
  async function fileSession(hash: string, expected?: string) {
    let accessToken: string | undefined
    const session = await readByDigest(hash, false, false, expected, (value) => {
      accessToken = value
    })
    if (!accessToken) required()
    return { ...session, accessToken }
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
  async function rights(sid: string, subject: string) {
    const [row] = await db.rows<{ view: unknown; permissions: unknown; revision: unknown }>(
      `select to_jsonb(sc) || jsonb_build_object('unit_name',sgi.session_unit_name($1,$2)) as view,
         sgi.session_permissions($1,$2) as permissions,
         sgi.session_permissions_revision($1,$2) as revision from sgi.session_scope($1,$2) sc
       where sc.role in ('admin','member')`,
      [sid, subject],
    )
    if (!row) throw new AccessError('AUTH_REQUIRED')
    const view = scope.safeParse(row.view)
    const checked = sessionPermissions.safeParse(row.permissions)
    const stamp = z.string().min(1).max(128).safeParse(row.revision)
    if (
      !view.success ||
      !checked.success ||
      !stamp.success ||
      !view.data.org_id ||
      checked.data.admin !== (view.data.role === 'admin')
    )
      throw new AccessError('UNAVAILABLE')
    return { ...view.data, permissions: checked.data, permissions_revision: stamp.data }
  }
  async function rightsRevision(sid: string, subject: string) {
    try {
      const [row] = await db.rows<{ revision: unknown }>(
        'select sgi.session_permissions_revision($1,$2) as revision',
        [sid, subject],
      )
      return z.string().min(1).max(128).parse(row?.revision)
    } catch (error) {
      if (error instanceof Error && error.message === 'ACTION_FORBIDDEN') return null
      throw error
    }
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
  async function suspended(token: string, context: string) {
    const rows = await db.rows(
      "select id from sgi.sessions where handle_digest=$1 and id=$2 and org_id is not null and revoked_at is not null and revocation_reason='suspended'",
      [digest(token), context],
    )
    return rows.length === 1
  }
  return {
    read,
    fileSession,
    logout,
    active,
    rights,
    rightsRevision,
    suspended,
    changeStatus,
    provision,
  }
}
