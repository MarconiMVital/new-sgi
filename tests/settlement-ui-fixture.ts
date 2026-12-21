import { vi } from 'vitest'
import { allowanceId, option, initial } from './settlements-browser/fixture'
import { detail } from './allowances-browser/fixture'
export function box() {
  const fixture = {
    row: option(),
    writes: [] as object[],
    keys: [] as (string | null)[],
    reads: [] as string[],
    nextError: '',
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      const url = new URL(path, 'https://example.test')
      const row = fixture.row
      const item = { ...row, request_id: initial.context, departure_date: '2026-01-30' }
      const line = {
        ...item,
        final_cents: '10000',
        supplements: [],
        history:
          row.used_cents === null
            ? []
            : [
                {
                  id: allowanceId,
                  previous_id: null,
                  revision: row.revision,
                  sequence: 1,
                  recorded_at: '2026-02-02T12:00:00Z',
                  author_name: 'Bruno Santos',
                  used_cents: row.used_cents,
                  returned_cents: row.returned_cents,
                  authorized_cents: row.authorized_cents,
                  return_note: null,
                },
              ],
      }
      if (init.method === 'POST') {
        const body = JSON.parse(String(init.body))
        fixture.writes.push(body)
        fixture.keys.push(new Headers(init.headers).get('idempotency-key'))
        if (fixture.nextError) {
          const code = fixture.nextError
          fixture.nextError = ''
          return Response.json({ error: { code } }, { status: 409 })
        }
        if (
          path.endsWith('/settlements') &&
          body.used_cents === row.used_cents &&
          (body.returned_cents === row.returned_cents ||
            (row.returned_cents === null && body.returned_cents === '0')) &&
          !body.return_note
        )
          return Response.json({ data: row })
        row.revision++
        if (!path.endsWith('/supplements')) {
          row.used_cents = body.used_cents
          row.returned_cents = body.returned_cents ?? row.returned_cents
          return Response.json({ data: row })
        }
        row.authorized_cents = (BigInt(row.authorized_cents) + BigInt(body.amount_cents)).toString()
      } else fixture.reads.push(path)
      if (url.pathname === '/api/v1/selectors/allowances')
        return Response.json({ data: url.searchParams.get('q') === 'Outra' ? [] : [row] })
      if (url.pathname === '/api/v1/settlements')
        return Response.json({
          data: url.searchParams.get('q') === 'Outra' ? [] : [item],
          meta: { total: 1, next_cursor: url.searchParams.has('cursor') ? null : 'next' },
        })
      if (path.endsWith('/settlements')) return Response.json({ data: line })
      return Response.json({
        data: {
          ...detail(),
          revision: row.revision,
          finance_state: 'approved',
          final_cents: '10000',
          total_cents: row.authorized_cents,
          settlement_state: 'pending',
          decided_by_name: 'Bruno Santos',
          decided_at: '2026-02-02T12:00:00Z',
          supplements:
            row.authorized_cents === '10000'
              ? []
              : [
                  {
                    amount_cents: '1000',
                    authorized_at: '2026-02-02T12:00:00Z',
                    author_name: 'Bruno Santos',
                  },
                ],
        },
      })
    }),
  )
  return fixture
}
