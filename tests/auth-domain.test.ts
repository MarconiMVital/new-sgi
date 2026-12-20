import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite, type Transaction } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { makeChallenges } from '@/lib/auth/challenges'
import { makeSessions } from '@/lib/auth/sessions'
import { AccessError, type NativeKind } from '@/lib/auth/contracts'
import type { Database, Parameter, Query } from '@/lib/auth/database'
import { eligible, limit, type Target } from '@/lib/auth/records'
import { digest } from '@/lib/auth/vault'

const pg = new PGlite()
function query(connection: PGlite | Transaction): Query {
  return {
    rows: async <T extends object>(text: string, args: Parameter[] = []) =>
      (await connection.query<T>(text, args)).rows,
  }
}
const db: Database = { ...query(pg), transaction: (fn) => pg.transaction((tx) => fn(query(tx))) }
const email = 'conta@sgi.example',
  subject = randomUUID(),
  org = randomUUID(),
  unit = randomUUID(),
  employee = randomUUID(),
  account = randomUUID()
const sid = randomUUID()
const who = { sid, subject }
const testProvider = {
  identity: vi.fn(async () => who),
  seal: () => 'cofre',
  signIn: vi.fn(async () => who),
  verify: vi.fn(async (type: NativeKind, address: string, otp: string) => {
    if (!type || address !== email || otp !== '012345') throw new AccessError('CHALLENGE_INVALID')
    await db.rows('delete from auth.one_time_tokens where user_id=$1', [subject])
    return who
  }),
  password: vi.fn(async (password: string) => {
    await db.rows('update auth.users set encrypted_password=$1 where id=$2', [password, subject])
  }),
  logout: vi.fn(async () => {}),
}
const challenges = makeChallenges(db, () => testProvider),
  sessions = makeSessions(db, () => testProvider)
beforeAll(async () => {
  vi.stubEnv('SGI_OTP_PEPPER', randomBytes(32).toString('hex'))
  await pg.exec(`
 create role anon; create role authenticated; create role service_role; create role auth_service_test;
 create schema auth; create schema pgmq; create schema cron;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,banned_until timestamptz,encrypted_password text);
 create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,created_at timestamptz,updated_at timestamptz);
 grant usage on schema auth to auth_service_test; grant select,update on auth.users to auth_service_test;
 create table auth.one_time_tokens(user_id uuid,token_type text,token_hash text,updated_at timestamptz);
 create function auth.jwt() returns jsonb language sql as $$ select '{}'::jsonb $$;
 create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
 create table pgmq.q_sgi_auth_codes(id bigint generated always as identity,message jsonb,vt timestamptz default now());
 create function pgmq.create(text) returns void language sql as $$ select $$;
 create function pgmq.send(text,jsonb) returns bigint language sql as $$ insert into pgmq.q_sgi_auth_codes(message) values($2) returning id $$;
 create function pgmq.read(text,int,int) returns table(msg_id bigint,message jsonb) language sql as $$ select id,message from pgmq.q_sgi_auth_codes $$;
 create function pgmq.archive(text,bigint) returns boolean language sql as $$ select true $$;
 create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;`)
  for (const name of readdirSync('supabase/migrations')
    .sort()
    .filter((x) => !x.endsWith('_sgi_jobs.sql')))
    await pg.exec(readFileSync('supabase/migrations/' + name, 'utf8'))
}, 30000)
beforeEach(async () => {
  vi.clearAllMocks()
  await pg.exec(
    'truncate sgi.companies,sgi.identities,sgi.auth_limits,sgi.auth_audit,sgi.auth_challenges,auth.sessions,auth.users,auth.one_time_tokens cascade',
  )
  await db.rows('insert into auth.users values($1,$2,now(),null,null)', [subject, email])
  await db.rows('insert into auth.sessions values($1,$2,null)', [sid, subject])
  await db.rows('insert into sgi.identities(subject) values($1)', [subject])
  await db.rows("insert into sgi.companies(id,company_code,name) values($1,'EMP','Empresa')", [org])
  await db.rows("insert into sgi.units(id,org_id,name) values($1,$2,'Matriz')", [unit, org])
  await db.rows("insert into sgi.employees(id,org_id,unit_id,name) values($1,$2,$3,'Pessoa')", [
    employee,
    org,
    unit,
  ])
  await db.rows('insert into sgi.accounts(id,org_id,employee_id,subject) values($1,$2,$3,$4)', [
    account,
    org,
    employee,
    subject,
  ])
})
afterAll(async () => {
  vi.unstubAllEnvs()
  await pg.close()
})
test('revalida o diretório com sessões, contas e vínculos de duas empresas', async () => {
  try {
    await pg.exec(readFileSync('supabase/tests/employee_directory.sql', 'utf8'))
  } catch (error) {
    await pg.exec('rollback')
    throw error
  }
})
async function active() {
  await pg.exec(
    "update sgi.accounts set state='active',verified_at=now(); update auth.users set encrypted_password='Anterior1'",
  )
}
async function deliver(handle: string) {
  const [h] = await db.rows<{ id: string; job: string; purpose: string }>(
    'select h.id,d.id as job,purpose from sgi.auth_challenges h join sgi.auth_deliveries d on d.challenge_id=h.id where handle_digest=$1',
    [digest(handle)],
  )
  expect(h).toBeDefined()
  const [r] = await db.rows<{ native_kind: string }>(
    'select * from public.sgi_claim_auth_delivery($1)',
    [h!.job],
  )
  if (r?.native_kind) {
    const kind = r.native_kind === 'signup' ? 'confirmation_token' : 'recovery_token'
    await db.rows('delete from auth.one_time_tokens where user_id=$1 and token_type=$2', [
      subject,
      kind,
    ])
    await db.rows('insert into auth.one_time_tokens values($1,$2,$3,clock_timestamp())', [
      subject,
      kind,
      createHash('sha224')
        .update(email + '012345')
        .digest('hex'),
    ])
  }
  await db.rows("select public.sgi_finish_auth_delivery($1,'accepted',null)", [h!.job])
}
const invalid = { code: 'CHALLENGE_INVALID' }
test('prova da nova identidade, grant de configuração e consumo único', async () => {
  const h = (await challenges.start('activate', 'EMP', email, 'ip')).challenge_id
  await expect(challenges.resend(h, false, 'ip')).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  await deliver(h)
  await expect(challenges.verify(h, '012345', true)).rejects.toMatchObject(invalid)
  const answers = await Promise.allSettled([
    challenges.verify(h, '012345', false),
    challenges.verify(h, '012345', false),
  ])
  const ok = answers.find((a) => a.status === 'fulfilled')?.value
  expect(answers.filter((a) => a.status === 'fulfilled')).toHaveLength(1)
  if (ok?.kind !== 'password') throw new Error('Grant ausente')
  await expect(challenges.save(ok.grant, 'outro', 'Nova1234')).rejects.toMatchObject(invalid)
  testProvider.password.mockRejectedValueOnce(new AccessError('INVALID_INPUT'))
  await expect(challenges.save(ok.grant, h, 'Nova1234')).rejects.toMatchObject({
    code: 'INVALID_INPUT',
  })
  await expect(challenges.save(ok.grant, h, 'Nova1234')).resolves.toEqual({ kind: 'done' })
  await expect(challenges.save(ok.grant, h, 'Nova1234')).rejects.toMatchObject(invalid)
  expect((await db.rows<{ state: string }>('select state from sgi.accounts'))[0]?.state).toBe(
    'active',
  )
})
test('confirma o segundo vínculo sem alterar a senha já existente', async () => {
  await pg.exec("update auth.users set encrypted_password='Existente1'")
  const h = (await challenges.start('activate', 'EMP', email, 'ip')).challenge_id
  await deliver(h)
  await expect(challenges.verify(h, '012345', false)).resolves.toEqual({ kind: 'linked' })
  expect(testProvider.password).not.toHaveBeenCalled()
})
test('recupera, encerra a sessão e revalida origem e contexto da atividade', async () => {
  await active()
  const s = await challenges.signIn('EMP', email, 'Anterior1', 'ip')
  if (s.kind !== 'session') throw new Error('Sessão ausente')
  const info = await sessions.read(s.token, false)
  expect(info.view.org_id).toBe(org)
  expect(await sessions.active(sid, subject)).toBe(true)
  await expect(sessions.read(s.token, false, true, randomUUID())).rejects.toMatchObject({
    code: 'AUTH_REQUIRED',
  })
  expect((await sessions.read(s.token, false, true, info.view.context)).view.context).toBe(
    info.view.context,
  )
  await expect(sessions.changeStatus(sid, subject, org, true)).rejects.toMatchObject({
    code: 'ACTION_FORBIDDEN',
  })
  await expect(sessions.provision(sid, subject, employee, email)).rejects.toMatchObject({
    code: 'ACTION_FORBIDDEN',
  })
  const h = (await challenges.start('recover', 'EMP', email, 'ip')).challenge_id
  await deliver(h)
  const grant = await challenges.verify(h, '012345', false)
  if (grant.kind !== 'password') throw new Error('Grant ausente')
  await challenges.save(grant.grant, h, 'Outra1234')
  await expect(sessions.read(s.token, false)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' })
  expect(await sessions.active(sid, subject)).toBe(false)
})
test('mantém a sessão quando outra leitura libera o cofre durante a revalidação', async () => {
  await active()
  const login = await challenges.signIn('EMP', email, 'Anterior1', 'ip')
  if (login.kind !== 'session') throw new Error('Sessão ausente')
  const { view } = await sessions.read(login.token, false)
  const lease = randomUUID()
  await db.rows(
    "update sgi.sessions set refresh_lease=$1,refresh_until=now()+interval '25 seconds' where id=$2",
    [lease, view.context],
  )
  await expect(sessions.read(login.token, true, false, view.context)).rejects.toMatchObject({
    code: 'AUTH_REQUIRED',
  })
  await expect(sessions.read(login.token, false, false, randomUUID())).rejects.toMatchObject({
    code: 'AUTH_REQUIRED',
  })

  // A leitura concorrente conclui logo após a primeira tentativa de adquirir o cofre.
  let released = false
  const concurrent = makeSessions(
    {
      ...db,
      async rows<T extends object>(sql: string, args?: Parameter[]) {
        const result = await db.rows<T>(sql, args)
        if (!released) {
          released = true
          expect(result).toHaveLength(0)
          await db.rows(
            'update sgi.sessions set refresh_lease=null,refresh_until=null where refresh_lease=$1',
            [lease],
          )
        }
        return result
      },
    },
    () => testProvider,
  )
  expect((await concurrent.read(login.token, false, false, view.context)).view).toEqual(view)
})
test('logout é local e repetível, inatividade e limite absoluto independem da renovação', async () => {
  await active()
  const s = await challenges.signIn('EMP', email, 'senha', 'ip')
  if (s.kind !== 'session') throw new Error('Sessão ausente')
  const view = (await sessions.read(s.token, false)).view
  await pg.exec("update sgi.sessions set activity_at=now()-interval '29 minutes'")
  const activityTime = () => db.rows('select activity_at from sgi.sessions')
  const beforeRead = await activityTime()
  expect((await sessions.read(s.token, false)).view).toEqual(view)
  expect(await activityTime()).toEqual(beforeRead)
  await pg.exec("update sgi.sessions set activity_at=now()-interval '30 minutes'")
  await expect(sessions.read(s.token, false, true, view.context)).rejects.toMatchObject({
    code: 'AUTH_REQUIRED',
  })
  await pg.exec("update sgi.sessions set activity_at=now(),issued_at=now()-interval '12 hours'")
  await expect(sessions.read(s.token, false, true, view.context)).rejects.toMatchObject({
    code: 'AUTH_REQUIRED',
  })
  await pg.exec('update sgi.sessions set issued_at=now()')
  testProvider.identity.mockResolvedValueOnce({ sid: randomUUID(), subject })
  await expect(sessions.read(s.token, false)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' })
  await expect(sessions.logout(s.token, true, view.context)).rejects.toMatchObject({
    code: 'AUTH_REQUIRED',
  })
  await sessions.logout(s.token, false, view.context)
  await sessions.logout(s.token, false, view.context)
  await expect(sessions.read(s.token, false)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' })
  expect(testProvider.logout).toHaveBeenCalledTimes(1)
})
test('respostas neutras, bloqueio após cinco tentativas, troca do handle e limite por contexto', async () => {
  const h = (await challenges.start('activate', 'SEM', email, 'ip')).challenge_id
  for (let i = 0; i < 6; i++)
    await expect(challenges.verify(h, '000000', false)).rejects.toMatchObject(invalid)
  await pg.exec("update sgi.auth_challenges set sent_at=now()-interval '60 seconds'")
  const next = await challenges.resend(h, false, 'ip')
  expect(next.challenge_id).not.toBe(h)
  await expect(challenges.resend(h, false, 'ip')).rejects.toMatchObject(invalid)
  await expect(challenges.cancel(next.challenge_id, true)).rejects.toMatchObject(invalid)
  await expect(challenges.cancel(next.challenge_id, false)).resolves.toEqual({ kind: 'done' })
  await challenges.start('activate', 'SEM', email, 'ip')
  await expect(challenges.start('activate', 'SEM', email, 'ip')).rejects.toMatchObject({
    code: 'RATE_LIMITED',
  })
  await expect(limit(db, 'ip', 'p', 0, 10)).rejects.toMatchObject({ code: 'RATE_LIMITED' })
})
test('reenvio efetivo invalida o handle anterior e um token nativo substituído perde valor', async () => {
  const h = (await challenges.start('activate', 'EMP', email, 'ip')).challenge_id
  await deliver(h)
  await pg.exec(
    "update auth.one_time_tokens set token_hash='outro';update sgi.auth_challenges set sent_at=now()-interval '60 seconds'",
  )
  await expect(challenges.verify(h, '012345', false)).rejects.toMatchObject(invalid)
  const newer = await challenges.resend(h, false, 'ip')
  await expect(challenges.verify(h, '012345', false)).rejects.toMatchObject(invalid)
  await challenges.cancel(newer.challenge_id, false)
  await expect(challenges.verify(newer.challenge_id, '012345', false)).rejects.toMatchObject(
    invalid,
  )
})
test('guarda o escopo administrativo até o OTP, revalida a função e conta tentativas', async () => {
  await active()
  await db.rows("insert into sgi.authority_assignments values($1,$2,'company_admin')", [
    org,
    account,
  ])
  const h = await challenges.signIn('EMP', email, 'senha', 'ip')
  if (h.kind !== 'challenge') throw new Error('OTP ausente')
  await expect(challenges.signIn('EMP', email, 'senha', 'ip')).rejects.toMatchObject({
    code: 'RATE_LIMITED',
  })
  await deliver(h.challenge_id)
  for (let i = 0; i < 4; i++)
    await expect(challenges.verify(h.challenge_id, '112345', false)).rejects.toMatchObject(invalid)
  const otpSid = randomUUID()
  testProvider.verify.mockImplementationOnce(async (kind) => {
    expect(kind).toBe('magiclink')
    await db.rows('delete from auth.one_time_tokens where user_id=$1', [subject])
    return { subject, sid: otpSid }
  })
  const login = await challenges.verify(h.challenge_id, '012345', false)
  expect(login.kind).toBe('session')
  expect(await db.rows('select provider_session_id from sgi.sessions')).toEqual([
    { provider_session_id: sid },
  ])
  expect(testProvider.logout).toHaveBeenCalled()
  await expect(challenges.verify(h.challenge_id, '012345', false)).rejects.toMatchObject(invalid)
  await sessions.provision(sid, subject, employee, email)
})
test('um novo código de recuperação substitui o desafio administrativo pendente dessa identidade', async () => {
  await active()
  await db.rows("insert into sgi.authority_assignments values($1,$2,'company_admin')", [
    org,
    account,
  ])
  const admin = await challenges.signIn('EMP', email, 'senha', 'ip')
  if (admin.kind !== 'challenge') throw new Error('Desafio administrativo ausente')
  await deliver(admin.challenge_id)
  await pg.exec("update sgi.auth_challenges set sent_at=now()-interval '61 seconds'")
  const recovery = await challenges.start('recover', 'EMP', email, 'ip')
  await deliver(recovery.challenge_id)
  await expect(challenges.verify(admin.challenge_id, '012345', false)).rejects.toMatchObject(
    invalid,
  )
  expect(await db.rows('select from sgi.sessions')).toHaveLength(0)
  await expect(challenges.verify(recovery.challenge_id, '012345', false)).resolves.toMatchObject({
    kind: 'password',
  })
})
test('plataforma, expiração, remoção de atribuição e credenciais genéricas', async () => {
  await active()
  await pg.exec("update sgi.companies set status='suspended'")
  await expect(challenges.signIn('EMP', email, 'senha', 'ip')).rejects.toMatchObject({
    code: 'COMPANY_SUSPENDED',
  })
  await expect(challenges.signIn('SEM', email, 'senha', 'ip')).rejects.toMatchObject({
    code: 'INVALID_CREDENTIALS',
  })
  await db.rows('insert into sgi.platform_principals values($1,true)', [subject])
  const h = await challenges.signIn(null, email, 'senha', 'ip')
  if (h.kind !== 'challenge') throw new Error('OTP ausente')
  await deliver(h.challenge_id)
  await expect(challenges.verify(h.challenge_id, '012345', false)).rejects.toMatchObject(invalid)
  await pg.exec(
    "update sgi.auth_challenges set expires_at=now(),sent_at=now()-interval '61 seconds'",
  )
  await expect(challenges.verify(h.challenge_id, '012345', true)).rejects.toMatchObject(invalid)
  await expect(challenges.resend(h.challenge_id, true, 'ip')).rejects.toMatchObject(invalid)
  await pg.exec(
    "update sgi.auth_challenges set expires_at=now()+interval '10 minutes';update sgi.platform_principals set enabled=false",
  )
  await expect(challenges.verify(h.challenge_id, '012345', true)).rejects.toMatchObject(invalid)
  await pg.exec('update sgi.platform_principals set enabled=true')
  await expect(challenges.verify(h.challenge_id, '012345', true)).rejects.toMatchObject(invalid)
  const fresh = await challenges.signIn(null, email, 'senha', 'ip')
  if (fresh.kind !== 'challenge') throw new Error('OTP ausente')
  await deliver(fresh.challenge_id)
  const s = await challenges.verify(fresh.challenge_id, '012345', true)
  expect(s.kind).toBe('session')
  await sessions.changeStatus(sid, subject, org, false)
})
test('falhas do provedor, cancelamento e elegibilidade são reavaliados', async () => {
  const h = (await challenges.start('activate', 'EMP', email, 'ip')).challenge_id
  await deliver(h)
  testProvider.verify.mockRejectedValueOnce(new AccessError('CHALLENGE_INVALID'))
  await expect(challenges.verify(h, '012345', false)).rejects.toMatchObject(invalid)
  testProvider.verify.mockRejectedValueOnce(new AccessError('UNAVAILABLE'))
  await expect(challenges.verify(h, '012345', false)).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  await expect(challenges.verify(h, '123456', false)).rejects.toMatchObject(invalid)
  const t = { enabled: true, suspended: false, state: 'active', role: 'admin' } as Target
  expect(eligible(t, 'admin_login')).toBe(true)
  expect(eligible(t, 'platform_login')).toBe(false)
  expect(eligible({ ...t, state: 'inactive' }, 'recover')).toBe(false)
  expect(eligible({ ...t, enabled: false }, 'recover')).toBe(false)
  expect(eligible({ ...t, suspended: true }, 'activate')).toBe(false)
})

test('um vínculo reabilitado exige login e um pedido repetido pode reenviar após o prazo', async () => {
  await active()
  const s = await challenges.signIn('EMP', email, 'senha', 'ip')
  if (s.kind !== 'session') throw new Error('Sessão ausente')
  await pg.exec(
    'update sgi.accounts set login_enabled=false;update sgi.accounts set login_enabled=true',
  )
  await expect(sessions.read(s.token, false)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' })
  const first = await challenges.start('recover', 'EMP', email, 'ip')
  await deliver(first.challenge_id)
  const second = await challenges.start('recover', 'EMP', email, 'ip')
  await expect(challenges.verify(second.challenge_id, '012345', false)).rejects.toMatchObject(
    invalid,
  )
  await pg.exec("update sgi.auth_challenges set sent_at=now()-interval '60 seconds'")
  const replacement = await challenges.resend(second.challenge_id, false, 'ip')
  expect(replacement.challenge_id).not.toBe(second.challenge_id)
  await expect(challenges.verify(first.challenge_id, '012345', false)).rejects.toMatchObject(
    invalid,
  )
})
test('a revogação entre o grant e a atualização no Auth impede o commit da senha', async () => {
  await active()
  const h = await challenges.start('recover', 'EMP', email, 'ip')
  await deliver(h.challenge_id)
  const grant = await challenges.verify(h.challenge_id, '012345', false)
  if (grant.kind !== 'password') throw new Error('Grant ausente')
  testProvider.password.mockImplementationOnce(async (password) => {
    await pg.exec('update sgi.accounts set login_enabled=false')
    await db.rows('update auth.users set encrypted_password=$1 where id=$2', [password, subject])
  })
  await expect(challenges.save(grant.grant, h.challenge_id, 'outra123')).rejects.toThrow()
  expect(
    (
      await db.rows<{ ok: boolean }>("select encrypted_password='Anterior1' as ok from auth.users")
    )[0]?.ok,
  ).toBe(true)
})

test('o serviço Auth exige grant para a credencial e preserva o e-mail compartilhado', async () => {
  await active()
  const writer = new PGlite({ loadDataDir: await pg.dumpDataDir() })
  try {
    await writer.exec(`
    begin;
    set local session authorization auth_service_test;
    do $$ declare reason text; begin
      begin
        update auth.users set encrypted_password='Mudanca123';
        raise exception 'Alteração sem grant';
      exception when insufficient_privilege then
        get stacked diagnostics reason=message_text;
        assert reason='Definição de senha exige um grant vigente';
      end;
      begin
        update auth.users set email='outro@sgi.example';
        raise exception 'Identidade substituída';
      exception when insufficient_privilege then
        get stacked diagnostics reason=message_text;
        assert reason='A troca de identidade exige um novo vínculo';
      end;
    end $$;
    rollback;`)
  } finally {
    await writer.close()
  }
})
test('cinco códigos incorretos inutilizam o OTP e o reenvio é permitido no limite de 60 segundos', async () => {
  await active()
  await db.rows("insert into sgi.authority_assignments values($1,$2,'company_admin')", [
    org,
    account,
  ])
  const h = await challenges.signIn('EMP', email, 'senha', 'ip')
  if (h.kind !== 'challenge') throw new Error('OTP ausente')
  await deliver(h.challenge_id)
  for (let i = 0; i < 5; i++)
    await expect(challenges.verify(h.challenge_id, '111111', false)).rejects.toMatchObject(invalid)
  await expect(challenges.verify(h.challenge_id, '012345', false)).rejects.toMatchObject(invalid)
  const recovery = await challenges.start('recover', 'EMP', email, 'ip')
  await deliver(recovery.challenge_id)
  await pg.exec(
    "update sgi.auth_challenges set sent_at=now()-interval '59 seconds' where purpose='recover'",
  )
  await expect(challenges.resend(recovery.challenge_id, false, 'ip')).rejects.toMatchObject({
    code: 'RATE_LIMITED',
  })
  await pg.exec(
    "update sgi.auth_challenges set sent_at=now()-interval '60 seconds' where purpose='recover'",
  )
  expect((await challenges.resend(recovery.challenge_id, false, 'ip')).challenge_id).not.toBe(
    recovery.challenge_id,
  )
})
