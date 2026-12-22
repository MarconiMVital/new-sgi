import { describe, expect, it, vi } from 'vitest'
import {
  accountPreviewHeaders,
  accountPreviewHost,
  pinAccountPreview,
} from '../scripts/account-preview'
const sha = '1'.repeat(40)
const env = { SGI_PREVIEW_SHA: sha, SGI_PREVIEW_DEPLOYMENT_ID: 'dpl_fixture' }
const team = { id: 'team_test', slug: 'osiris-7bfb' }
const prj = {
  id: 'prj_test',
  accountId: team.id,
  name: 'new-sgi',
  link: { type: 'github', org: 'MarconiMVital', repo: 'new-sgi', repoId: 5 },
}
const release = {
  id: env.SGI_PREVIEW_DEPLOYMENT_ID,
  ownerId: team.id,
  team,
  projectId: prj.id,
  name: prj.name,
  alias: [],
  readyState: 'READY',
  target: null,
  gitSource: { type: 'github', ref: 'develop', repoId: '5', sha },
}
describe('vínculo da evidência hospedada A56', () => {
  it('exige o SHA integrado e o ID esperado antes de consultar a Vercel', async () => {
    const read = vi.fn()
    await expect(pinAccountPreview({}, read)).rejects.toThrow('SGI_PREVIEW_SHA')
    expect(read).not.toHaveBeenCalled()
  })
  it('registra o mesmo deploy e detecta um novo deployment ainda que o SHA se repita', async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(prj)
      .mockResolvedValueOnce(release)
      .mockResolvedValueOnce({ ...release, id: 'dpl_outro' })
    const pin = await pinAccountPreview(env, read)
    expect(pin.receipt).toEqual({ sha, deployment_id: release.id })
    await expect(pin.verify()).rejects.toThrow('diverge')
    expect(read.mock.calls.slice(1)).toEqual([
      ['/v13/deployments/' + accountPreviewHost],
      ['/v13/deployments/' + accountPreviewHost],
    ])
  })
  it.each([
    { ...release, ownerId: 'team_other' },
    { ...release, projectId: 'prj_other' },
    { ...release, target: 'production' },
    { ...release, customEnvironmentId: 'custom' },
    { ...release, readyState: 'BUILDING' },
    { ...release, team: { ...team, slug: 'other' } },
    { ...release, team: { ...team, id: 'team_other' } },
    { ...release, gitSource: { ...release.gitSource, repoId: 7 } },
    { ...release, gitSource: { ...release.gitSource, sha: '2'.repeat(40) } },
    { ...release, gitSource: { ...release.gitSource, ref: 'main' } },
  ])('recusa metadados divergentes', async (metadata) => {
    await expect(
      pinAccountPreview(env, vi.fn().mockResolvedValueOnce(prj).mockResolvedValueOnce(metadata)),
    ).rejects.toThrow()
  })
  it('recusa projeto ligado a outro repositório', async () => {
    await expect(
      pinAccountPreview(
        env,
        vi.fn().mockResolvedValue({ ...prj, link: { ...prj.link, org: 'other' } }),
      ),
    ).rejects.toThrow('repositório')
  })
})

describe('acesso da API A56 na Preview protegida', () => {
  const settings = {
    VERCEL_OIDC_TOKEN: 'oidc-do-teste',
    VERCEL_AUTOMATION_BYPASS_SECRET: 'segredo-do-teste',
  }
  const url = new URL('https://' + accountPreviewHost + '/api/v1/me')
  it('usa apenas o OIDC temporário quando está disponível', () => {
    expect(accountPreviewHeaders(url, settings)).toEqual({
      'x-vercel-trusted-oidc-idp-token': 'oidc-do-teste',
    })
    expect(accountPreviewHeaders(url, { ...settings, VERCEL_OIDC_TOKEN: undefined })).toEqual({
      'x-vercel-protection-bypass': 'segredo-do-teste',
    })
    expect(accountPreviewHeaders(url, {})).toEqual({})
  })
  it.each([
    'https://other.vercel.app/api/v1/me',
    'http://' + accountPreviewHost + '/api/v1/me',
    'https://' + accountPreviewHost + '/login',
  ])('recusa destino não autorizado', (target) => {
    expect(() => accountPreviewHeaders(new URL(target), settings)).toThrow('Origem')
  })
})
