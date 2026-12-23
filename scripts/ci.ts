import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { z } from 'zod'
import { accountPreviewHost, pinAccountPreview } from './account-preview.ts'

const sha = z.string().regex(/^[a-f0-9]{40}$/)
const name = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const repo = z.string().regex(/^[\w.-]+\/[\w.-]+$/)
const environment = z.object({
  GITHUB_REPOSITORY: repo,
  GITHUB_SHA: sha,
})
type Source = Readonly<Record<string, string | undefined>>
class CheckError extends Error {}

async function checkPhase<T>(phase: string, read: () => Promise<T>) {
  try {
    return await read()
  } catch (error) {
    const detail =
      error instanceof CheckError ? error.message : 'Serviço indisponível ou resposta inválida.'
    throw new CheckError(phase + ' · ' + detail)
  }
}

async function readJSON(url: string, headers: Record<string, string>) {
  const response = await fetch(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new CheckError(`HTTP ${response.status}`)
  return response.json() as Promise<unknown>
}

const promotion = environment.extend({
  GITHUB_TOKEN: z.string().min(1),
  PR_HEAD_SHA: sha,
  PR_HEAD_REPO: repo,
  PR_HEAD_BRANCH: z.literal('develop'),
})
const runSchema = z.object({
  workflow_runs: z
    .array(
      z.object({
        id: z.int().positive(),
        conclusion: z.literal('success'),
        event: z.literal('push'),
        head_branch: z.literal('develop'),
        head_sha: sha,
        head_repository: z.object({ full_name: repo }),
      }),
    )
    .length(1),
})

export async function verifyPromotion(env: Source) {
  const config = promotion.safeParse(env)
  if (!config.success || config.data.GITHUB_REPOSITORY !== config.data.PR_HEAD_REPO)
    throw new Error('A main só recebe a develop deste repositório.')
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, PR_HEAD_SHA } = config.data
  const api = `https://api.github.com/repos/${GITHUB_REPOSITORY}/actions`
  const headers = { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' }
  const runs = runSchema.safeParse(
    await readJSON(
      `${api}/workflows/ci.yml/runs?branch=develop&event=push&head_sha=${PR_HEAD_SHA}&per_page=1`,
      headers,
    ),
  )
  const run = runs.data?.workflow_runs[0]
  if (!run || run.head_sha !== PR_HEAD_SHA || run.head_repository.full_name !== GITHUB_REPOSITORY)
    throw new Error('A develop ainda não validou este SHA em nuvem.')
  const jobs = z
    .object({ jobs: z.array(z.object({ name: z.string(), conclusion: z.string().nullable() })) })
    .safeParse(await readJSON(`${api}/runs/${run.id}/jobs?filter=latest`, headers))
  if (!jobs.data?.jobs.some((job) => job.name === 'Preview SGI' && job.conclusion === 'success'))
    throw new Error('O teste da Preview não foi aprovado.')
}

const devAccess = z.object({
  SGI_DEV_PROJECT_REF: z.string().regex(/^[a-z0-9]{20}$/),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().regex(/^sb_publishable_[\w-]+$/),
})
const authSettings = z.object({
  disable_signup: z.literal(true),
  mailer_autoconfirm: z.literal(false),
  external: z.object({
    anonymous_users: z.literal(false),
    email: z.literal(true),
    phone: z.literal(false),
  }),
})
const blockedSchemas = ['sgi', 'net', 'cron', 'pgmq', 'vault', 'auth', 'storage', 'graphql_public']
const profileDenied = z.object({ code: z.literal('PGRST106') })

export async function verifyDevSupabase(env: Source, linkedRef?: string) {
  const access = devAccess.safeParse(env)
  if (!access.success) throw new Error('Confira a referência e a chave publicável do sgi-dev.')
  const url = `https://${access.data.SGI_DEV_PROJECT_REF}.supabase.co`
  if (
    (linkedRef !== undefined && linkedRef !== access.data.SGI_DEV_PROJECT_REF) ||
    (env.SGI_ENV !== undefined && env.SGI_ENV !== 'development') ||
    (env.NEXT_PUBLIC_SUPABASE_URL !== undefined && env.NEXT_PUBLIC_SUPABASE_URL !== url)
  )
    throw new Error('A configuração não corresponde ao sgi-dev.')
  const apikey = access.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const settings = await readJSON(`${url}/auth/v1/settings`, { apikey })
  if (!authSettings.safeParse(settings).success)
    throw new CheckError(
      'Confira o cadastro público, os provedores e a confirmação de e-mail do sgi-dev.',
    )

  // Exigir a negação do schema. Uma tabela ausente ou uma chave inválida não provam o isolamento.
  for (const schema of blockedSchemas) {
    const response = await fetch(`${url}/rest/v1/__sgi_schema_check?limit=0`, {
      headers: { apikey, 'Accept-Profile': schema, 'Cache-Control': 'no-cache' },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (response.status !== 406 || !profileDenied.safeParse(await response.json()).success)
      throw new CheckError(`Não foi possível confirmar que a Data API bloqueia o schema ${schema}.`)
  }
}

const preview = environment.extend({
  ...devAccess.shape,
  GITHUB_REF: z.literal('refs/heads/develop'),
  GITHUB_REPOSITORY_ID: z.string().regex(/^\d+$/),
  VERCEL_ORG_ID: name,
  VERCEL_PROJECT_ID: name,
  VERCEL_TOKEN: z.string().regex(/^\S+$/),
})
const deployment = z.object({
  url: z.string().regex(/^[a-z0-9-]+\.vercel\.app$/),
  ownerId: name,
  projectId: name,
  readyState: z.literal('READY'),
  target: z.union([z.literal('preview'), z.null()]),
  customEnvironmentId: z.nullish(z.null()),
  gitSource: z.object({
    type: z.literal('github'),
    ref: z.literal('develop'),
    sha,
    repoId: z.union([z.string(), z.int()]),
  }),
})

export async function verifyPreview(env: Source) {
  const parsed = preview.safeParse(env)
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => {
      const field = String(issue.path[0])
      return field + (env[field]?.trim() ? ' inválido' : ' ausente')
    })
    throw new CheckError('Entrada do ambiente protegido sgi-dev · ' + fields.join(', '))
  }
  const { GITHUB_SHA, GITHUB_REPOSITORY_ID, VERCEL_ORG_ID, VERCEL_PROJECT_ID, VERCEL_TOKEN } =
    parsed.data
  await checkPhase('Verificação do Supabase', () => verifyDevSupabase(parsed.data))

  // Resolver a URL imutável diretamente na equipe configurada. Não aceitar URLs de um PR.
  const query = new URLSearchParams({
    teamId: VERCEL_ORG_ID,
    projectId: VERCEL_PROJECT_ID,
    branch: 'develop',
    sha: GITHUB_SHA,
    state: 'READY',
  })
  const vercelJSON = (url: string) =>
    checkPhase('Acesso à Vercel', () => readJSON(url, { Authorization: `Bearer ${VERCEL_TOKEN}` }))
  for (let i = 0; i < 24; i++) {
    const data = await vercelJSON(`https://api.vercel.com/v7/deployments?${query}`)
    const list = z.object({ deployments: z.array(z.unknown()) }).safeParse(data)
    if (!list.success)
      throw new CheckError('Busca do deployment READY · Resposta inesperada da Vercel.')
    for (const item of list.data.deployments) {
      let release = deployment.safeParse(item).data
      if (!release) {
        const candidate = z.object({ uid: z.string().regex(/^dpl_[A-Za-z0-9]+$/) }).safeParse(item)
        if (!candidate.success) continue
        const id = candidate.data.uid
        const params = new URLSearchParams({ teamId: VERCEL_ORG_ID, withGitRepoInfo: 'true' })
        const detail = await vercelJSON(`https://api.vercel.com/v13/deployments/${id}?${params}`)
        release = deployment.extend({ id: z.literal(id) }).safeParse(detail).data
      }
      if (
        release &&
        release.ownerId === VERCEL_ORG_ID &&
        release.projectId === VERCEL_PROJECT_ID &&
        String(release.gitSource.repoId) === GITHUB_REPOSITORY_ID &&
        release.gitSource.sha === GITHUB_SHA
      )
        return `https://${release.url}`
    }
    if (i < 23) await delay(10000)
  }
  throw new CheckError('Busca do deployment READY · Preview da develop indisponível ou divergente.')
}

export async function verifyDevelopAlias(env: Source, immutable: string) {
  const config = preview.parse(env)
  const read = (path: string) => {
    const params = new URLSearchParams({ teamId: config.VERCEL_ORG_ID })
    if (path.startsWith('/v13/')) params.set('withGitRepoInfo', 'true')
    return readJSON('https://api.vercel.com' + path + '?' + params, {
      Authorization: 'Bearer ' + config.VERCEL_TOKEN,
    })
  }
  const current = deployment
    .extend({ id: z.string().regex(/^dpl_[A-Za-z0-9]+$/) })
    .parse(await read('/v13/deployments/' + new URL(immutable).hostname))
  if (
    immutable !== 'https://' + current.url ||
    current.ownerId !== config.VERCEL_ORG_ID ||
    current.projectId !== config.VERCEL_PROJECT_ID ||
    current.gitSource.sha !== config.GITHUB_SHA ||
    String(current.gitSource.repoId) !== config.GITHUB_REPOSITORY_ID
  )
    throw new CheckError('O deployment imutável diverge do commit integrado.')
  await pinAccountPreview(
    { SGI_PREVIEW_SHA: config.GITHUB_SHA, SGI_PREVIEW_DEPLOYMENT_ID: current.id },
    read,
  )
  return 'https://' + accountPreviewHost
}

if (import.meta.main) {
  if (process.argv[2] === 'supabase') {
    // Ignorar credenciais globais e o ambiente local do Next.js.
    const file = '.env.sgi-dev.local'
    const link = 'supabase/.temp/project-ref'
    if (!existsSync(file)) throw new Error('Configure .env.sgi-dev.local conforme o README.')
    const env = parseEnv(readFileSync(file, 'utf8'))
    const linkedRef = existsSync(link) ? readFileSync(link, 'utf8').trim() : undefined
    await verifyDevSupabase(env, linkedRef)
    console.log('sgi-dev · Auth conferido e oito schemas bloqueados pela Data API.')
  } else if (process.argv[2] === 'promotion') await verifyPromotion(process.env)
  else if (process.argv[2] === 'preview' && process.env.GITHUB_OUTPUT) {
    const url = await verifyPreview(process.env)
    const alias = await verifyDevelopAlias(process.env, url)
    appendFileSync(process.env.GITHUB_OUTPUT, `url=${url}\nalias=${alias}\n`)
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        `Preview SGI · ${process.env.GITHUB_SHA} · ${url}\n`,
      )
  } else throw new Error('Tarefa de CI inválida.')
}
