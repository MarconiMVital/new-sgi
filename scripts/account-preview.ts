import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { z } from 'zod'

const execute = promisify(execFile)
export const accountPreviewHost = 'new-sgi-git-develop-osiris-7bfb.vercel.app'
const team = 'osiris-7bfb'
const sha = z.string().regex(/^[a-f0-9]{40}$/)
const id = z.string().regex(/^dpl_[A-Za-z0-9]+$/)
const githubId = z.union([z.int().positive(), z.string().regex(/^\d+$/)]).transform(String)
const project = z.object({
  id: z.string().startsWith('prj_'),
  accountId: z.string().startsWith('team_'),
  name: z.literal('new-sgi'),
  link: z.object({
    type: z.literal('github'),
    org: z.string(),
    repo: z.string(),
    repoId: githubId,
  }),
})
const deployment = z.object({
  id,
  ownerId: z.string(),
  projectId: z.string(),
  name: z.literal('new-sgi'),
  team: z.object({ id: z.string(), slug: z.literal(team) }),
  readyState: z.literal('READY'),
  target: z.union([z.null(), z.literal('preview')]),
  customEnvironmentId: z.nullish(z.null()),
  gitSource: z.object({
    type: z.literal('github'),
    ref: z.literal('develop'),
    repoId: githubId,
    sha,
  }),
})

async function get(path: string) {
  const args = ['api', path, '--scope', team, '--raw']
  if (path.startsWith('/v13/')) args.push('-q', 'withGitRepoInfo=true')
  const { stdout } = await execute('vercel', args, { timeout: 20000, maxBuffer: 2 * 1024 * 1024 })
  return JSON.parse(stdout) as unknown
}

export async function pinAccountPreview(
  env: Readonly<Record<string, string | undefined>>,
  read: (path: string) => Promise<unknown> = get,
) {
  const expected = z.object({ SGI_PREVIEW_SHA: sha, SGI_PREVIEW_DEPLOYMENT_ID: id }).safeParse(env)
  if (!expected.success)
    throw new Error(
      'Configure SGI_PREVIEW_SHA e SGI_PREVIEW_DEPLOYMENT_ID com os valores do merge e do deployment.',
    )
  const scope = project.parse(await read('/v9/projects/new-sgi'))
  if (
    scope.link.org.toLowerCase() !== 'marconimvital' ||
    scope.link.repo.toLowerCase() !== 'new-sgi'
  )
    throw new Error('O projeto não corresponde ao repositório pessoal do SGI.')
  const receipt = {
    sha: expected.data.SGI_PREVIEW_SHA,
    deployment_id: expected.data.SGI_PREVIEW_DEPLOYMENT_ID,
  }
  async function verify() {
    // Resolver sempre o hostname da branch. O campo opcional alias do deployment
    // pode estar vazio mesmo quando a Vercel acaba de resolvê-lo por esse hostname.
    const current = deployment.parse(await read('/v13/deployments/' + accountPreviewHost))
    if (
      current.id !== receipt.deployment_id ||
      current.gitSource.sha !== receipt.sha ||
      current.ownerId !== scope.accountId ||
      current.team.id !== scope.accountId ||
      current.projectId !== scope.id ||
      current.gitSource.repoId !== scope.link.repoId
    )
      throw new Error('A Preview da develop mudou ou diverge do deployment esperado.')
  }
  await verify()
  return { receipt, verify }
}

/** Cabeçalho exclusivo para chamadas diretas à API do alias já verificado. */
export function accountPreviewHeaders(
  url: URL,
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  if (
    url.origin !== 'https://' + accountPreviewHost ||
    !url.pathname.startsWith('/api/v1/') ||
    url.username ||
    url.password
  )
    throw new Error('Origem da API de contas indisponível para o ensaio.')
  if (env.VERCEL_OIDC_TOKEN) return { 'x-vercel-trusted-oidc-idp-token': env.VERCEL_OIDC_TOKEN }
  if (env.VERCEL_AUTOMATION_BYPASS_SECRET)
    return { 'x-vercel-protection-bypass': env.VERCEL_AUTOMATION_BYPASS_SECRET }
  return {}
}
