import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, test } from 'vitest'

const read = (path: string) => readFileSync(path, 'utf8')

test('isola as empresas, revalida a sessão e grava auditoria e outbox atomicamente', async () => {
  const db = new PGlite()
  try {
    // No banco embarcado, simular somente a interface que o Supabase fornece.
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create table auth.sessions (id uuid primary key, user_id uuid references auth.users);
      create function auth.jwt() returns jsonb language sql stable as
        $$ select current_setting('request.jwt.claims', true)::jsonb $$;
      create function auth.uid() returns uuid language sql stable as
        $$ select (auth.jwt()->>'sub')::uuid $$;
    `)
    const migrations = readdirSync('supabase/migrations').filter((file) =>
      file.endsWith('_sgi_foundation.sql'),
    )
    expect(migrations).toHaveLength(1)
    await db.exec(read('supabase/migrations/' + migrations[0]))
    await db.exec(read('supabase/tests/isolation.sql'))
    const check = await db.query("select to_regclass('sgi.probe_records') is null as clean")
    expect(check.rows).toEqual([{ clean: true }])
  } finally {
    await db.close()
  }
}, 30000)
