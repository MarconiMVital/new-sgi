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
import { digest, matches, nativeCodeStamp, newHandle, verifier } from './vault'
import { provider } from './provider'

interface PendingLogin {
  sid: string
  vault: string
}
const invalid = () => new AccessError('CHALLENGE_INVALID')
const isAdmin = (client: Purpose) => client === 'admin_login' || client === 'platform_login'
type Context = boolean | 'change_login'
function sameContext(record: Challenge, platform: Context) {
  if (platform === 'change_login' || record.purpose === 'change_login')
    return platform === record.purpose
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
      // O Auth compartilha o OTP de e-mail entre os vínculos da identidade.
      const recent = await query.rows<{ id: string }>(
        `select h.id from sgi.auth_challenges h join sgi.auth_deliveries d on d.challenge_id=h.id
      where h.subject=$1 and d.state not in ('cancelled','failed')
        and ((h.sent_at>clock_timestamp()-interval '60 seconds' and h.state<>'invalid')
          or d.state='sending'
          or (h.state in ('sending','checking','saving') and h.expires_at>clock_timestamp())) limit 1`,
        [target.subject],
      )
      if (recent.length && isAdmin(purpose)) throw new AccessError('RATE_LIMITED', 60)
      if (recent.length) enqueue = false
      else
        await query.rows(
          `update sgi.auth_challenges set state='invalid',vault=null,grant_digest=null,verifier=null,handle_digest=null
       where subject=$1 and (state in ('sending','ready','uncertain') or
         (state='grant' and purpose=$2 and org_id is not distinct from $3::uuid))`,
          [target.subject, purpose, target.org_id],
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
  async function resend(token: string, platform: Context, ip: string) {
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
      if (record.purpose === 'change_login') {
        const [answer] = await query
          .rows<{ ok: boolean }>('select sgi.resend_change_challenge($1) as ok', [record.id])
          .catch((error: unknown) => {
            if (
              error instanceof Error &&
              error.message === 'RATE_LIMITED' &&
              'detail' in error &&
              typeof error.detail === 'string' &&
              /^[0-9]{1,4}$/.test(error.detail)
            )
              throw new AccessError('RATE_LIMITED', Number(error.detail))
            throw error
          })
        if (!answer?.ok) throw invalid()
        // O novo contexto é entregue somente no e-mail seguinte.
        return { kind: 'challenge' as const, challenge_id: token, resend_after: 60 }
      }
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
  async function verify(token: string, code: string, platform: Context) {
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
      let target: Target | { subject: string; email: string; has_password: boolean } | undefined
      if (row.subject && row.eligible && row.native_current) {
        if (row.purpose === 'change_login') {
          const [destination] = await query.rows<{ email: string; has_password: boolean }>(
            'select * from sgi.change_target($1)',
            [row.id],
          )
          if (destination) target = { ...destination, subject: row.subject }
        } else target = await currentTarget(query, row.subject, row.org_id)
      }
      const valid =
        !!target &&
        !!row.native_kind &&
        !!row.verifier &&
        matches(row.verifier, nativeCodeStamp(target.email, code))
      await query.rows(
        `update sgi.auth_challenges set attempts=attempts+1,
       state=case when $2 then 'checking' when attempts>=4 then 'invalid' else 'ready' end where id=$1`,
        [row.id, valid],
      )
      return valid ? { row, target } : null
    })
    if (!record?.target || !record.row.native_kind) throw invalid()
    const { row: initial, target } = record
    const otp = connect()
    let releaseOtp = false
    try {
      const passwordClient = isAdmin(initial.purpose) ? connect(initial.vault) : null
      const passwordIdentity = await passwordClient?.identity()
      if (
        passwordClient &&
        (!passwordIdentity ||
          passwordIdentity.sid !== initial.provider_session_id ||
          passwordIdentity.subject !== target.subject)
      )
        throw invalid()
      const identity = await otp.verify(record.row.native_kind, target.email, code)
      releaseOtp = true
      if (identity.subject !== target.subject) throw invalid()
      const result = await db.transaction(async (query) => {
        const row = await challenge(query, token)
        if (!row?.eligible || row.native_current || !row.live || row.state !== 'checking')
          throw invalid()
        if (passwordClient && passwordIdentity && 'role' in target)
          return admit(query, target, passwordIdentity.sid, passwordClient.seal(), row.id)
        if (row.purpose === 'change_login') {
          if (target.has_password) {
            const [done] = await query.rows<{ ok: boolean }>(
              'select sgi.complete_identity_change($1,$2) as ok',
              [row.id, identity.sid],
            )
            if (!done?.ok) throw invalid()
            return { kind: 'linked' as const }
          }
          const grant = newHandle()
          const [ready] = await query.rows<{ ok: boolean }>(
            'select sgi.begin_change_password($1,$2,$3,$4) as ok',
            [row.id, identity.sid, digest(grant), otp.seal()],
          )
          if (!ready?.ok) throw invalid()
          return { kind: 'password' as const, grant }
        }
        if (row.purpose === 'activate' && target.has_password) {
          const [resultRow] = await query.rows<{ ok: boolean }>(
            'select sgi.activate_account($1) as ok',
            [row.id],
          )
          if (!resultRow?.ok) throw invalid()
          return { kind: 'linked' as const }
        }
        const grant = newHandle()
        await query.rows(
          `update sgi.auth_challenges set state='grant',grant_digest=$2,
        grant_until=clock_timestamp()+interval '5 min',vault=$3,provider_session_id=$4 where id=$1`,
          [row.id, digest(grant), otp.seal(), identity.sid],
        )
        return { kind: 'password' as const, grant }
      })
      if (result.kind === 'password') releaseOtp = false
      return result
    } catch (e) {
      const rejected = e instanceof AccessError && e.code === 'CHALLENGE_INVALID'
      await db.rows(
        "update sgi.auth_challenges set state=case when $2 and attempts<5 then 'ready' else 'invalid' end where id=$1 and state='checking'",
        [initial.id, rejected],
      )
      throw e
    } finally {
      if (releaseOtp) await otp.logout()
    }
  }
  async function save(
    grant: string,
    attempt: string,
    password: string,
    context: false | 'change_login' = false,
  ) {
    const record = await db.transaction(async (query) => {
      const row = await challenge(query, grant, true)
      if (
        !row?.subject ||
        !sameContext(row, context) ||
        row.handle_digest !== digest(attempt) ||
        !row.grant_live ||
        !row.vault ||
        !['activate', 'recover', 'change_login'].includes(row.purpose)
      )
        throw invalid()
      if (row.state === 'saving' && row.password_changed) return row
      if (row.state !== 'grant' || !row.eligible) throw invalid()
      if (row.purpose === 'change_login') {
        const [destination] = await query.rows<{ has_password: boolean }>(
          'select has_password from sgi.change_target($1)',
          [row.id],
        )
        if (!destination || destination.has_password) throw invalid()
      } else {
        const target = await currentTarget(query, row.subject, row.org_id)
        if (!eligible(target, row.purpose) || (row.purpose === 'activate' && target?.has_password))
          throw invalid()
      }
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
      if (record.purpose === 'change_login') {
        const [done] = await query.rows<{ ok: boolean }>(
          'select sgi.complete_identity_change($1,$2) as ok',
          [record.id, record.provider_session_id],
        )
        return done?.ok
      }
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
