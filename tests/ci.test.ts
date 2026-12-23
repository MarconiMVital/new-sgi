import { afterEach, describe, expect, test, vi } from 'vitest'
import { verifyDevelopAlias, verifyDevSupabase, verifyPreview, verifyPromotion } from '@/scripts/ci'

const sha = 'a'.repeat(40)
const repo = 'example/sgi'
const github = {
  GITHUB_SHA: 'b'.repeat(40),
  GITHUB_REPOSITORY: repo,
  GITHUB_TOKEN: 'test',
  PR_HEAD_BRANCH: 'develop',
  PR_HEAD_REPO: repo,
  PR_HEAD_SHA: sha,
}
const run = {
  id: 5,
  head_sha: sha,
  head_branch: 'develop',
  event: 'push',
  conclusion: 'success',
  head_repository: { full_name: repo },
}
const vercel = {
  GITHUB_REPOSITORY: repo,
  GITHUB_REPOSITORY_ID: '12',
  GITHUB_REF: 'refs/heads/develop',
  GITHUB_SHA: sha,
  VERCEL_ORG_ID: 'team_test',
  VERCEL_PROJECT_ID: 'prj_test',
  VERCEL_TOKEN: 'test',
  SGI_DEV_PROJECT_REF: 's'.repeat(20),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
}
const preview = {
  ownerId: 'team_test',
  projectId: 'prj_test',
  url: 'sgi-test.vercel.app',
  target: null,
  readyState: 'READY',
  gitSource: { ref: 'develop', type: 'github', sha, repoId: 12 },
}
const settings = {
  disable_signup: true,
  mailer_autoconfirm: false,
  external: { email: true, anonymous_users: false, phone: false },
}
const schemaDenied = () => Response.json({ code: 'PGRST106' }, { status: 406 })
const schemas = ['sgi', 'net', 'cron', 'pgmq', 'vault', 'auth', 'storage', 'graphql_public']
function api() {
  return vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Requisição inesperada'))
}

function mockDev(http: ReturnType<typeof api>) {
  http.mockResolvedValueOnce(Response.json(settings))
  for (let index = 0; index < schemas.length; index++) http.mockResolvedValueOnce(schemaDenied())
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Promoção de develop', () => {
  test('exige o teste integrado bem-sucedido no commit de origem', async () => {
    const http = api()
      .mockResolvedValueOnce(Response.json({ workflow_runs: [run] }))
      .mockResolvedValueOnce(
        Response.json({ jobs: [{ name: 'Preview SGI', conclusion: 'success' }] }),
      )
    await verifyPromotion(github)
    expect(http.mock.calls[0]![0]).toContain('head_sha=' + sha)
    expect(http.mock.calls[1]![0]).toContain('/runs/5/jobs')
  })
  test('bloqueia outras origens sem consultar a API', async () => {
    const http = api()
    for (const change of [{ PR_HEAD_BRANCH: 'feature/example' }, { PR_HEAD_REPO: 'other/sgi' }]) {
      await expect(verifyPromotion({ ...github, ...change })).rejects.toThrow('só recebe')
    }
    expect(http).not.toHaveBeenCalled()
  })
  test('recusa SHA, evento, repositório ou resultado divergente e execução inexistente', async () => {
    const http = api()
    for (const change of [
      { head_sha: github.GITHUB_SHA },
      { event: 'pull_request' },
      { head_repository: { full_name: 'other/sgi' } },
      { conclusion: 'failure' },
      null,
    ]) {
      http.mockResolvedValueOnce(
        Response.json({ workflow_runs: change ? [{ ...run, ...change }] : [] }),
      )
      await expect(verifyPromotion(github)).rejects.toThrow('ainda não validou')
    }
  })
  test('um job ignorado não comprova a validação em nuvem', async () => {
    api()
      .mockResolvedValueOnce(Response.json({ workflow_runs: [run] }))
      .mockResolvedValueOnce(
        Response.json({ jobs: [{ name: 'Preview SGI', conclusion: 'skipped' }] }),
      )
    await expect(verifyPromotion(github)).rejects.toThrow('não foi aprovado')
  })
})

describe('Supabase de desenvolvimento', () => {
  test('recusa chave privada, referência inválida, URL divergente e outros ambientes antes da rede', async () => {
    const http = api()
    for (const change of [
      { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_example' },
      { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '' },
      { SGI_DEV_PROJECT_REF: 'outro.exemplo' },
      { NEXT_PUBLIC_SUPABASE_URL: 'https://outro.supabase.co' },
      { SGI_ENV: 'production' },
      { SGI_ENV: 'local' },
    ])
      await expect(verifyDevSupabase({ ...vercel, ...change })).rejects.toThrow('sgi-dev')
    await expect(verifyDevSupabase(vercel, 'x'.repeat(20))).rejects.toThrow('sgi-dev')
    expect(http).not.toHaveBeenCalled()
  })
  test('confere cada schema e usa somente a chave publicável do projeto vinculado', async () => {
    const http = api()
    mockDev(http)
    const ref = vercel.SGI_DEV_PROJECT_REF
    const url = 'https://' + ref + '.supabase.co'
    await verifyDevSupabase(
      { ...vercel, SGI_ENV: 'development', NEXT_PUBLIC_SUPABASE_URL: url },
      ref,
    )
    expect(http).toHaveBeenCalledTimes(schemas.length + 1)
    for (const [i, schema] of schemas.entries()) {
      const [target, options] = http.mock.calls[i + 1]!
      expect(target).toBe(url + '/rest/v1/__sgi_schema_check?limit=0')
      expect(options?.redirect).toBe('error')
      expect(options?.headers).toEqual({
        apikey: vercel.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        'Accept-Profile': schema,
        'Cache-Control': 'no-cache',
      })
    }
  })
  test('exige login por e-mail, confirmação e bloqueios de cadastro, telefone e acesso anônimo', async () => {
    const http = api()
    for (const change of [
      { disable_signup: false },
      { mailer_autoconfirm: true },
      { external: { ...settings.external, email: false } },
      { external: { ...settings.external, phone: true } },
      { external: { ...settings.external, anonymous_users: true } },
      { external: {} },
    ]) {
      http.mockResolvedValueOnce(Response.json({ ...settings, ...change }))
      await expect(verifyDevSupabase(vercel)).rejects.toThrow('cadastro público')
    }
  })
  test('distingue negação do schema de chave inválida, tabela ausente e schema publicado', async () => {
    const http = api()
    for (const response of [
      Response.json({ code: 'PGRST106' }, { status: 401 }),
      Response.json({ code: 'PGRST205' }, { status: 404 }),
      Response.json({ code: 'PGRST116' }, { status: 406 }),
      Response.json([]),
    ]) {
      http.mockResolvedValueOnce(Response.json(settings)).mockResolvedValueOnce(response)
      await expect(verifyDevSupabase(vercel)).rejects.toThrow('schema sgi')
    }
  })
})

describe('Preview de desenvolvimento', () => {
  test('identifica apenas os campos de entrada e as fases de serviço', async () => {
    const http = api()
    const secret = 'private-value that must stay hidden'
    await expect(
      verifyPreview({ ...vercel, VERCEL_TOKEN: '', VERCEL_ORG_ID: secret }),
    ).rejects.toThrow(
      'Entrada do ambiente protegido sgi-dev · VERCEL_ORG_ID inválido, VERCEL_TOKEN ausente',
    )
    expect(http).not.toHaveBeenCalled()
    http.mockRejectedValueOnce(new Error(secret))
    await expect(verifyPreview(vercel)).rejects.toThrow(
      'Verificação do Supabase · Serviço indisponível ou resposta inválida.',
    )
    mockDev(http)
    http.mockResolvedValueOnce(new Response(secret, { status: 403 }))
    await expect(verifyPreview(vercel)).rejects.toThrow('Acesso à Vercel · HTTP 403')
  })
  test('lê o deployment imutável pelo ID quando a listagem omite a procedência', async () => {
    const http = api()
    mockDev(http)
    const candidate = { uid: 'dpl_example' }
    http
      .mockResolvedValueOnce(Response.json({ deployments: [candidate, { uid: 'dpl_right' }] }))
      .mockResolvedValueOnce(Response.json({ ...preview, id: 'dpl_wrong' }))
      .mockResolvedValueOnce(Response.json({ ...preview, id: 'dpl_right' }))
    await expect(verifyPreview(vercel)).resolves.toBe('https://sgi-test.vercel.app')
    expect(http.mock.calls.at(-1)?.[0]).toBe(
      'https://api.vercel.com/v13/deployments/dpl_right?teamId=team_test&withGitRepoInfo=true',
    )
  })
  test('aceita apenas a URL exata do projeto, organização, repo e commit integrados', async () => {
    const deployments = [
      { ...preview, target: 'production' },
      { ...preview, customEnvironmentId: 'other' },
      { ...preview, url: 'compromised.vercel.app.example.org' },
      { ...preview, ownerId: 'team_other' },
      { ...preview, projectId: 'prj_other' },
      { ...preview, gitSource: { ...preview.gitSource, repoId: 15 } },
      { ...preview, gitSource: { ...preview.gitSource, sha: 'b'.repeat(40) } },
      preview,
    ]
    const http = api()
    mockDev(http)
    http.mockResolvedValueOnce(Response.json({ deployments }))
    await expect(verifyPreview(vercel)).resolves.toBe('https://sgi-test.vercel.app')
    expect(http.mock.calls[0]![0]).toBe(
      'https://' + vercel.SGI_DEV_PROJECT_REF + '.supabase.co/auth/v1/settings',
    )
    const [url, options] = http.mock.calls[schemas.length + 1]!
    expect(url).toContain('https://api.vercel.com/v7/deployments?')
    expect(url).toContain('sha=' + sha)
    expect(options?.redirect).toBe('error')
  })
  test('recusa ambiente inválido, cadastro público, falhas HTTP e respostas desconhecidas', async () => {
    const http = api()
    await expect(verifyPreview({ ...vercel, GITHUB_REF: 'refs/heads/main' })).rejects.toThrow(
      'ambiente protegido',
    )
    http.mockResolvedValueOnce(Response.json({ disable_signup: false }))
    await expect(verifyPreview(vercel)).rejects.toThrow('cadastro público')
    http.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(verifyPreview(vercel)).rejects.toThrow('HTTP 401')
    mockDev(http)
    http.mockResolvedValueOnce(Response.json({}))
    await expect(verifyPreview(vercel)).rejects.toThrow('Resposta inesperada')
  })
})

test('recusa o alias da develop quando a URL imutável já exibe o novo commit', async () => {
  const http = api()
  const project = {
    id: preview.projectId,
    name: 'new-sgi',
    accountId: preview.ownerId,
    link: { type: 'github', org: 'MarconiMVital', repo: 'new-sgi', repoId: 12 },
  }
  const immutable = {
    ...preview,
    id: 'dpl_new',
    team: { id: preview.ownerId, slug: 'osiris-7bfb' },
    name: 'new-sgi',
  }
  for (const stale of [true, false]) {
    http
      .mockResolvedValueOnce(Response.json(immutable))
      .mockResolvedValueOnce(Response.json(project))
      .mockResolvedValueOnce(
        Response.json(
          stale
            ? {
                ...immutable,
                id: 'dpl_old',
                gitSource: { ...preview.gitSource, sha: 'b'.repeat(40) },
              }
            : immutable,
        ),
      )
    const alias = verifyDevelopAlias(vercel, 'https://' + immutable.url)
    if (stale) await expect(alias).rejects.toThrow('diverge')
    else await expect(alias).resolves.toBe('https://new-sgi-git-develop-osiris-7bfb.vercel.app')
  }
})
