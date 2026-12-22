// Smoke do Dev pessoal. A suíte local de A/B usa scripts/directory-check.ts --catalogs.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium, expect } from '@playwright/test'
import { z } from 'zod'
import { accountPreviewHeaders, accountPreviewHost, pinAccountPreview } from './account-preview.ts'
import { authorizePreviewPage } from '../tests/e2e/preview-access.ts'

const ref = 'voiwimgnyneiakdcksot'
const loopback = 'http://127.0.0.1:3196'
const fixtureRoot = 'artifacts/auth/f06-admin'
const data = z.object({ data: z.object({ id: z.uuid(), revision: z.int().positive() }) })
export function catalogSmokeOrigin(
  mode: string,
  env: Readonly<Record<string, string | undefined>>,
) {
  if (mode === '--preview') return 'https://' + accountPreviewHost
  if (
    mode !== '--dev' ||
    env.SGI_ENV !== 'development' ||
    env.SGI_APP_ORIGIN !== loopback ||
    env.SGI_DEV_PROJECT_REF !== ref ||
    env.NEXT_PUBLIC_SUPABASE_URL !== 'https://' + ref + '.supabase.co'
  )
    throw new Error('Confira a origem local e o projeto pessoal sgi-dev.')
  const conn = new URL(env.SGI_AUTH_DATABASE_URL ?? '')
  if (
    !(
      conn.username === 'sgi_auth_login.' + ref && conn.hostname.endsWith('.pooler.supabase.com')
    ) &&
    !(conn.username === 'sgi_auth_login' && conn.hostname === 'db.' + ref + '.supabase.co')
  )
    throw new Error('O papel do servidor deve pertencer ao sgi-dev.')
  return loopback
}

function privateFile(path: string) {
  const info = statSync(path)
  if (!info.isFile() || (info.mode & 0o077) !== 0)
    throw new Error('Permissões incorretas na fixture privada.')
  return readFileSync(path, 'utf8').trim()
}

async function smoke(mode: string, preflight: boolean) {
  const origin = catalogSmokeOrigin(mode, process.env)
  const preview = mode === '--preview'
  const pin = preview ? await pinAccountPreview(process.env) : undefined
  const browser = await chromium.launch({
    args: process.platform === 'darwin' ? ['--in-process-gpu'] : [],
  })
  const context = await browser.newContext({
    serviceWorkers: 'block',
    locale: 'pt-BR',
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(45000)
  const rendered = expect.configure({ timeout: 45000 })
  const result = {
    ambiente: preview ? 'Preview SGI / sgi-dev' : 'Next local / sgi-dev',
    ...pin?.receipt,
    ref,
    verificacoes: [] as string[],
  }
  let stage = 'preflight',
    current = '',
    lastStatus = 0
  async function api(path: string, expected: number, method = 'GET', body?: object, key?: string) {
    const target = new URL('/api/v1/' + path, origin)
    assert.equal(target.origin, origin)
    const response = await context.request.fetch(target.href, {
      method,
      data: body,
      maxRedirects: 0,
      timeout: 30000,
      headers: {
        Origin: origin,
        ...(preview ? accountPreviewHeaders(target, process.env) : {}),
        ...(current ? { 'x-sgi-context': current } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
    })
    try {
      lastStatus = response.status()
      assert.equal(lastStatus, expected)
      return (await response.json()) as unknown
    } finally {
      await response.dispose()
    }
  }
  try {
    if (preview) {
      await authorizePreviewPage(page, new URL(origin))
      await page.goto(origin + '/demo/reports')
      await expect(page.getByRole('main')).toHaveAttribute(
        'data-project-host',
        ref + '.supabase.co',
      )
      await expect(page.getByRole('main')).toHaveAttribute('data-revision', pin!.receipt.sha)
    }
    for (const path of [
      'clients',
      'projects',
      'units',
      'groups',
      'vehicle-catalogs/ownership',
      'selectors/municipalities',
    ])
      await api(path, 401)
    result.verificacoes.push(
      'Rotas de cadastros, diretório e permissões recusaram acesso sem sessão.',
    )
    if (preflight) {
      await pin?.verify()
      console.log('Preflight concluído. Seis negativas de rota. Sessão e mutações não exercitadas.')
      return
    }
    const address = z.email().parse(privateFile(fixtureRoot + '-recipient.txt'))
    const actor = z
      .object({
        company_code: z.literal('F06DEV01'),
        email: z.literal(address),
        password: z.string().min(12),
      })
      .parse(JSON.parse(privateFile(fixtureRoot + '-sgi-dev.json')))
    stage = 'login da fixture'
    await pin?.verify()
    const startedAt = Date.now()
    const challenge = z
      .object({ challenge_id: z.string().regex(/^[\w-]{43}$/) })
      .parse(await api('auth/login', 202, 'POST', actor))
    console.log('Aguardando código da fixture em .env.sgi-dev.catalogs-otp.json (0600).')
    const proofPath = '.env.sgi-dev.catalogs-otp.json'
    while (true) {
      if (Date.now() - startedAt > 560000) throw new Error('O código não chegou no prazo.')
      const info = statSync(proofPath, { throwIfNoEntry: false })
      if (info && info.mtimeMs >= startedAt) break
      await wait(500)
    }
    const proof = z
      .strictObject({ code: z.string().regex(/^\d{6}$/) })
      .parse(JSON.parse(privateFile(proofPath)))
    unlinkSync(proofPath)
    await pin?.verify()
    await api('auth/challenges/' + challenge.challenge_id + '/verify', 200, 'POST', proof)
    const session = z
      .object({ role: z.literal('admin'), context: z.uuid(), org_id: z.uuid() })
      .parse(await api('me', 200))
    current = session.context
    stage = 'regressão do diretório'
    for (const path of ['units?limit=1', 'groups?limit=1', 'selectors/municipalities?q=Santos'])
      await api(path, 200)
    result.verificacoes.push(
      'Sessão administrativa verificada e contratos de unidade, grupos e municípios disponíveis.',
    )
    stage = 'cliente e projetos'
    const suffix = randomUUID().slice(0, 8),
      name = 'Ensaio SPEC 08 ' + suffix
    const post = (resource: string, body: object, key = randomUUID()) =>
      api(resource, 201, 'POST', body, key).then((v) => data.parse(v).data)
    const firstKey = randomUUID(),
      first = await post('clients', { name: name + ' A' }, firstKey)
    const replay = await post('clients', { name: name + ' A' }, firstKey)
    assert.equal(first.id, replay.id)
    const second = await post('clients', { name: name + ' B' })
    const code = 'P-104-' + suffix,
      label = 'Projeto de ensaio ' + suffix
    const a = await post('projects', { code, label, is_internal: false, client_id: first.id })
    const b = await post('projects', { code, label, is_internal: false, client_id: second.id })
    const i = await post('projects', { code, label, is_internal: true })
    assert.equal(new Set([a.id, b.id, i.id]).size, 3)
    const duplicate = await api(
      'projects',
      409,
      'POST',
      { code: ' ' + code.toLowerCase() + ' ', label, is_internal: true },
      randomUUID(),
    )
    z.object({ error: z.object({ code: z.literal('PROJECT_CODE_TAKEN') }) }).parse(duplicate)
    const listed = z
      .object({ data: z.array(z.object({ id: z.uuid(), client_name: z.string().nullable() })) })
      .parse(await api('projects?code=' + encodeURIComponent(code), 200)).data
    assert.deepEqual(new Set(listed.map((p) => p.id)), new Set([a.id, b.id, i.id]))
    assert.deepEqual(
      new Set(listed.map((p) => p.client_name)),
      new Set([name + ' A', name + ' B', null]),
    )
    result.verificacoes.push(
      'Três projetos de mesmo código em dois clientes e Interno; conflito normalizado; replay de criação devolveu o mesmo ID.',
    )
    stage = 'catálogo nacional e veículo'
    for (const [uf, city] of [
      ['PI', '2201903'],
      ['RS', '4302303'],
    ]) {
      const cities = z
        .object({ data: z.array(z.object({ code: z.string(), uf: z.string(), name: z.string() })) })
        .parse(await api('selectors/municipalities?purpose=unit&q=Bom%20Jesus&uf=' + uf, 200))
      assert.ok(cities.data.some((c) => c.uf === uf && c.code === city && c.name === 'Bom Jesus'))
    }
    for (const [kind, defaultCode] of [
      ['vehicle_type', 'pickup'],
      ['ownership', 'rented'],
    ] as const) {
      const entries = z
        .object({ data: z.array(z.object({ id: z.uuid(), kind: z.string(), code: z.string() })) })
        .parse(await api('vehicle-catalogs/' + kind + '?limit=100', 200))
      assert.ok(entries.data.some((row) => row.kind === kind && row.code === defaultCode))
    }
    result.verificacoes.push('Homônimos PI/RS e categorias veiculares conferidos.')
    stage = 'telas autenticadas'
    const folder = 'artifacts/preview/spec08-' + (pin?.receipt.sha.slice(0, 12) ?? 'pre-merge')
    mkdirSync(folder, { recursive: true })
    for (const width of [1360, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      stage = 'carregamento do projeto em ' + width + ' px'
      await page.goto(origin + '/workspace/catalogs/projects/' + i.id, {
        waitUntil: 'domcontentloaded',
      })
      await rendered(page.getByRole('checkbox', { name: 'Projeto interno' })).toBeChecked()
      await rendered(page.getByLabel('Código', { exact: true })).toHaveValue(code)
      stage = 'captura do projeto em ' + width + ' px'
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      // Somente o formulário sintético; o cabeçalho inclui o nome da pessoa conectada.
      await page.locator('main form').screenshot({ path: folder + '/projeto-' + width + '.png' })
      result.verificacoes.push(
        'Projeto Interno autenticado em ' + width + ' px, sem transbordamento.',
      )
    }
    await pin?.verify()
    writeFileSync(
      folder + '/resultado.json',
      JSON.stringify({ ...result, verificado_em: new Date().toISOString() }, null, 2) + '\n',
    )
    console.log('Smoke de cadastros concluído. Recibo sanitizado em ' + folder + '.')
  } catch {
    throw new Error('Ensaio interrompido em ' + stage + ' (último HTTP ' + lastStatus + ').')
  } finally {
    try {
      if (current) {
        await pin?.verify()
        await api('auth/logout', 200, 'POST', {})
      }
    } finally {
      await browser.close()
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , mode, flag] = process.argv
  if (!['--preview', '--dev'].includes(mode ?? '') || (flag && flag !== '--preflight'))
    throw new Error('Use --dev ou --preview e opcionalmente --preflight.')
  await smoke(mode!, flag === '--preflight').catch((error: Error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
