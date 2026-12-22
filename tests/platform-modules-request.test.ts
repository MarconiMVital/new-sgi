import { randomUUID } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import { modulesResult } from '@/lib/platform/contracts'
import { PlatformError, request } from '@/components/platform/request'

afterEach(() => vi.unstubAllGlobals())

test('o cliente retransmite PUT com a mesma chave da intenção e valida a projeção', async () => {
  const id = randomUUID(),
    context = randomUUID(),
    key = randomUUID()
  const data = { id, revision: 4, capability_codes: ['finance'] }
  const options = {
    method: 'PUT',
    body: { revision: 3, capability_codes: ['finance'] },
    key,
  } as const
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('temporário'))
    .mockResolvedValueOnce(Response.json({ data }))
  vi.stubGlobal('fetch', fetcher)
  const send = () => request(context, 'companies/' + id + '/modules', modulesResult, options)
  await expect(send()).rejects.toThrow()
  await expect(send()).resolves.toEqual({ data })
  for (const [url, init] of fetcher.mock.calls) {
    expect(url).toBe('/api/v1/platform/companies/' + id + '/modules')
    expect(init.method).toBe('PUT')
    expect(init.cache).toBe('no-store')
    expect(init.headers.get('idempotency-key')).toBe(key)
    expect(init.headers.get('x-sgi-context')).toBe(context)
    expect(JSON.parse(init.body)).toEqual(options.body)
  }
})

test('o cliente aceita somente campos públicos válidos para o código de conflito', async () => {
  const fields = [{ path: 'finance', code: 'decision' }]
  for (const [code, incoming, expected] of [
    ['WORK_PENDING', fields, fields],
    ['DEPENDENCY_REQUIRED', fields, []],
    ['DEPENDENCY_UNAVAILABLE', [{ record_id: randomUUID() }], []],
  ] as const) {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { error: { code, fields: incoming, message: 'detalhe interno' } },
            { status: 409 },
          ),
        ),
    )
    const result = request(randomUUID(), 'companies/' + randomUUID() + '/modules', modulesResult)
    await expect(result).rejects.toBeInstanceOf(PlatformError)
    await expect(result).rejects.toMatchObject({ code, fields: expected })
    await expect(result).rejects.not.toThrow('detalhe interno')
  }
})
