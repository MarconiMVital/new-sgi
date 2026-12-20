import 'server-only'
import { randomUUID } from 'node:crypto'
import type { Database, Query } from './database'
import { AccessError, type Flow, type Purpose, type Role } from './contracts'
import {
  challenge,
  currentTarget,
  eligible,
  limit,
  lock,
  lookup,
  type Challenge,
  type Target,
} from './records'
import { digest, matches, newHandle, verifier } from './vault'
import { provider } from './provider'

interface PendingLogin {
  sid: string
  vault: string
}
const invalid = () => new AccessError('CHALLENGE_INVALID')
const isAdmin = (client: Purpose) => client === 'admin_login' || client === 'platform_login'
function sameContext(record: Challenge, platform: boolean) {
  return platform === (record.purpose === 'platform_login')
}
export async function admit(
  query: Query,
  target: Target,
  sid: string,
  vault: string,
  proof: string | null,
) {
  const token = newHandle()
  const [session] = await query.rows<{ role: Role | null }>(
    'select sgi.admit_session($1,$2,$3,$4,$5,$6,$7,$8) as role',
    [
      digest(token),
      sid,
      target.subject,
      target.org_id,
      target.generation,
      target.credential_version,
      vault,
      proof,
    ],
  )
  if (!session?.role) throw new AccessError('AUTH_REQUIRED')
  return { kind: 'session' as const, token, role: session.role }
}
export function makeChallenges(db: Database, connect = provider) {
  async function issue(
    query: Query,
    purpose: Purpose,
    initial: Target | undefined,
    rateKey: string,
    pending?: PendingLogin,
    old?: Challenge,
  ) {
    let target = initial
    let enqueue = true
    if (target) {
      await lock(query, target.subject, target.org_id)
      const fresh = await currentTarget(query, target.subject, target.org_id)
      target =
        fresh &&
        fresh.credential_version === target.credential_version &&
        fresh.generation === target.generation &&
        eligible(fresh, purpose)
          ? fresh
          : undefined
    }
    if (target) {
      const family = isAdmin(purpose)
        ? 'purpose=$2 and org_id is not distinct from $3::uuid'
        : "purpose in ('activate','recover')"
      const args = isAdmin(purpose) ? [target.subject, purpose, target.org_id] : [target.subject]
      const recent = await query.rows<{ id: string }>(
        `select id from sgi.auth_challenges where subject=$1 and ${family}
      and ((sent_at>clock_timestamp()-interval '60 seconds' and state<>'invalid')
        or exists(select from sgi.auth_deliveries d where d.challenge_id=sgi.auth_challenges.id and d.state='sending')
        or (state in ('sending','checking','saving') and expires_at>clock_timestamp())) limit 1`,
        args,
      )
      if (recent.length && pending) throw new AccessError('RATE_LIMITED', 60)
      if (recent.length) enqueue = false
      else
        await query.rows(
          `update sgi.auth_challenges set state='invalid',vault=null,grant_digest=null,verifier=null,handle_digest=null
       where subject=$1 and ${family} and state<>'used'`,
          args,
        )
    }
    // Mesmo contrato público e mesmos limites de reenvio para os pedidos inelegíveis.
    const token = newHandle(),
      id = randomUUID()
    await query.rows(
      `insert into sgi.auth_challenges(id,handle_digest,purpose,subject,account_id,org_id,generation,
     credential_version,state,expires_at,vault,provider_session_id,rate_key) values($1,$2,$3,$4,$5,$6,$7,$8,$9,
     clock_timestamp()+interval '10 min',$10,$11,$12)`,
      [
        id,
        digest(token),
        purpose,
        target?.subject ?? null,
        target?.account_id ?? null,
        target?.org_id ?? null,
        target?.generation ?? null,
        target?.credential_version ?? null,
        target && enqueue ? 'sending' : 'ready',
        target ? (pending?.vault ?? old?.vault ?? null) : null,
        target ? (pending?.sid ?? old?.provider_session_id ?? null) : null,
        rateKey,
      ],
    )
    if (target && enqueue)
      await query.rows('insert into sgi.auth_deliveries(challenge_id) values($1)', [id])
    return { kind: 'challenge' as const, challenge_id: token, resend_after: 60 }
  }
  async function start(flow: Flow, company: string, email: string, ip: string) {
    await limit(db, 'code-ip', ip, 30, 3600)
    const rateKey = verifier('code-context', [flow, company, email].join('/'))
    await limit(db, 'code-account', rateKey, 3, 3600)
    const target = await lookup(db, company, email)
    return db.transaction((query) =>
      issue(query, flow, eligible(target, flow) ? target : undefined, rateKey),
    )
  }
  async function signIn(company: string | null, email: string, password: string, ip: string) {
    await limit(db, 'login-ip', ip, 30, 900)
    await limit(db, 'login-account', (company ?? '@platform') + '/' + email, 5, 900)
    const target = await lookup(db, company, email)
    const client = connect(),
      identity = await client.signIn(email, password)
    if (
      !target ||
      target.subject !== identity.subject ||
      !target.enabled ||
      target.state !== 'active' ||
      target.suspended
    ) {
      await client.logout()
      throw new AccessError(
        target?.subject === identity.subject &&
          target.state === 'active' &&
          target.enabled &&
          target.suspended
          ? 'COMPANY_SUSPENDED'
          : 'INVALID_CREDENTIALS',
      )
    }
    try {
      if (target.role === 'member')
        return await db.transaction((query) =>
          admit(query, target, identity.sid, client.seal(), null),
        )
      const purpose = target.role === 'admin' ? 'admin_login' : 'platform_login'
      const rateKey = verifier('code-context', [purpose, company, email].join('/'))
      await limit(db, 'code-account', rateKey, 3, 3600)
      return await db.transaction((query) =>
        issue(query, purpose, target, rateKey, { sid: identity.sid, vault: client.seal() }),
      )
    } catch (e) {
      await client.logout()
      throw e
    }
  }
  async function resend(token: string, platform: boolean, ip: string) {
    await limit(db, 'resend-ip', ip, 30, 3600)
    // Os pedidos por contexto têm a mesma janela mesmo quando o endereço não é elegível.
    return db.transaction(async (query) => {
      const record = await challenge(query, token)
      if (
        !record ||
        !sameContext(record, platform) ||
        ['checking', 'saving', 'grant', 'used'].includes(record.state)
      )
        throw invalid()
      if (record.cooldown) throw new AccessError('RATE_LIMITED', 60)
      await limit(query, 'code-account', record.rate_key, 3, 3600)
      const target =
        record.subject && record.eligible
          ? await currentTarget(query, record.subject, record.org_id)
          : undefined
      if (isAdmin(record.purpose) && (!record.live || !record.vault || !target)) throw invalid()
      // Substituir o handle mesmo nos desafios simulados. Uma confirmação concorrente perde o acesso.
      await query.rows(
        "update sgi.auth_challenges set state='invalid',vault=null,grant_digest=null,verifier=null,handle_digest=$2 where id=$1",
        [record.id, digest(newHandle())],
      )
      return issue(query, record.purpose, target, record.rate_key, undefined, record)
    })
  }
  async function verify(token: string, code: string, platform: boolean) {
    const record = await db.transaction(async (query) => {
      const row = await challenge(query, token)
      if (
        !row ||
        !sameContext(row, platform) ||
        row.state !== 'ready' ||
        !row.live ||
        row.attempts >= 5
      )
        return null
      const admin = isAdmin(row.purpose)
      const valid =
        row.eligible &&
        row.native_current &&
        (!admin || (!!row.job && !!row.verifier && matches(row.verifier, verifier(row.job, code))))
      await query.rows(
        `update sgi.auth_challenges set attempts=attempts+1,
       state=case when $2 then 'checking' when attempts>=4 then 'invalid' else 'ready' end where id=$1`,
        [row.id, valid],
      )
      return valid ? row : null
    })
    if (!record?.subject) throw invalid()
    const target = await currentTarget(db, record.subject, record.org_id)
    if (!target) throw invalid()
    const client = connect(record.vault)
    try {
      if (isAdmin(record.purpose)) {
        const identity = await client.identity()
        if (identity.sid !== record.provider_session_id || identity.subject !== target.subject)
          throw invalid()
        return await db.transaction((query) =>
          admit(query, target, identity.sid, client.seal(), record.id),
        )
      }
      if (!record.native_kind) throw invalid()
      const identity = await client.verify(record.native_kind, target.email, code)
      if (identity.subject !== record.subject) throw invalid()
      const result = await db.transaction(async (query) => {
        await lock(query, target.subject, target.org_id)
        const row = await challenge(query, token)
        if (!row?.eligible || row.native_current || !row.live || row.state !== 'checking')
          throw invalid()
        const current = await currentTarget(query, target.subject, target.org_id)
        if (record.purpose === 'activate' && current?.has_password) {
          const [resultRow] = await query.rows<{ ok: boolean }>(
            'select sgi.activate_account($1) as ok',
            [record.id],
          )
          if (!resultRow?.ok) throw invalid()
          return { kind: 'linked' as const }
        }
        const grant = newHandle()
        await query.rows(
          `update sgi.auth_challenges set state='grant',grant_digest=$2,
        grant_until=clock_timestamp()+interval '5 min',vault=$3,provider_session_id=$4 where id=$1`,
          [record.id, digest(grant), client.seal(), identity.sid],
        )
        return { kind: 'password' as const, grant }
      })
      if (result.kind === 'linked') await client.logout()
      return result
    } catch (e) {
      const rejected = e instanceof AccessError && e.code === 'CHALLENGE_INVALID'
      await db.rows(
        "update sgi.auth_challenges set state=case when $2 and attempts<5 then 'ready' else 'invalid' end where id=$1 and state='checking'",
        [record.id, rejected],
      )
      throw e
    }
  }
  async function save(grant: string, attempt: string, password: string) {
    const record = await db.transaction(async (query) => {
      const row = await challenge(query, grant, true)
      if (
        !row?.subject ||
        row.handle_digest !== digest(attempt) ||
        !row.grant_live ||
        !row.vault ||
        !['activate', 'recover'].includes(row.purpose)
      )
        throw invalid()
      if (row.state === 'saving' && row.password_changed) return row
      if (row.state !== 'grant' || !row.eligible) throw invalid()
      const target = await currentTarget(query, row.subject, row.org_id)
      if (!eligible(target, row.purpose) || (row.purpose === 'activate' && target?.has_password))
        throw invalid()
      await query.rows(
        "update sgi.auth_challenges set state='saving',save_started_at=clock_timestamp() where id=$1",
        [row.id],
      )
      return row
    })
    const client = connect(record.vault)
    if (!record.password_changed) {
      try {
        const identity = await client.identity()
        if (identity.subject !== record.subject || identity.sid !== record.provider_session_id)
          throw invalid()
        await client.password(password)
      } catch (e) {
        if (e instanceof AccessError && e.code === 'INVALID_INPUT') {
          await db.rows(
            "update sgi.auth_challenges set state='grant' where id=$1 and state='saving' and not password_changed",
            [record.id],
          )
        }
        throw e
      }
    }
    const ok = await db.transaction(async (query) => {
      if (record.purpose === 'activate')
        return (
          await query.rows<{ ok: boolean }>('select sgi.activate_account($1) as ok', [record.id])
        )[0]?.ok
      return (
        (
          await query.rows(
            "update sgi.auth_challenges set state='used',vault=null,grant_digest=null where id=$1 and state='saving' and password_changed returning id",
            [record.id],
          )
        ).length === 1
      )
    })
    if (!ok) throw invalid()
    await client.logout()
    return { kind: 'done' as const }
  }
  async function cancel(token: string, platform: boolean) {
    await db.transaction(async (query) => {
      const row = await challenge(query, token)
      if (!row || !sameContext(row, platform) || ['saving', 'used'].includes(row.state))
        throw invalid()
      await query.rows(
        "update sgi.auth_challenges set state='invalid',handle_digest=null,vault=null,grant_digest=null,verifier=null where id=$1",
        [row.id],
      )
    })
    return { kind: 'done' as const }
  }
  return { start, signIn, resend, verify, save, cancel }
}
