import type { ReactNode } from 'react'
import { money } from '@/components/requests/model'
import { formatInstant } from '@/lib/format'
import type { SettlementOption, SettlementDetail } from '@/lib/settlements/contracts'

export function Value({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
export function balance(record: SettlementOption) {
  return record.used_cents === null
    ? null
    : (
        BigInt(record.authorized_cents) -
        BigInt(record.used_cents) -
        BigInt(record.returned_cents ?? '0')
      ).toString()
}
export function Totals({ record }: { record: SettlementOption }) {
  const remaining = balance(record)
  return (
    <dl className="allowance-values allowance-static">
      <Value label="Autorizado">{money(record.authorized_cents)}</Value>
      <Value label="Utilizado">
        {record.used_cents === null ? 'Não informado' : money(record.used_cents)}
      </Value>
      <Value label="Devolvido">
        {record.returned_cents === null ? 'Sem registro' : money(record.returned_cents)}
      </Value>
      <Value label="Saldo a devolver">
        {remaining === null ? 'Aguardando prestação' : money(remaining)}
      </Value>
    </dl>
  )
}
export function SettlementHistory({ record }: { record: SettlementDetail }) {
  return (
    <div className="platform-form">
      <section className="platform-card">
        <h2>Prestação {record.used_cents === null ? 'pendente' : 'registrada'}</h2>
        <Totals record={record} />
      </section>
      <section className="platform-card">
        <h2>Autorização da verba</h2>
        <p>Decisão original · {money(record.final_cents)}</p>
        {record.supplements.map((s, i) => (
          <p key={i}>
            Complemento de {money(s.amount_cents)} · {s.author_name} ·{' '}
            {formatInstant(s.authorized_at)}
          </p>
        ))}
      </section>
      <section className="platform-card">
        <h2>Histórico da prestação</h2>
        {record.history.length ? (
          <ol className="settlement-history">
            {record.history.map((r) => (
              <li key={r.id}>
                <h3>Revisão {r.sequence}</h3>
                <p>
                  {r.author_name} · {formatInstant(r.recorded_at)}
                </p>
                <dl className="allowance-values allowance-static">
                  <Value label="Autorizado na revisão">{money(r.authorized_cents)}</Value>
                  <Value label="Uso informado">{money(r.used_cents)}</Value>
                  <Value label="Total devolvido">
                    {r.returned_cents === null ? 'Sem registro' : money(r.returned_cents)}
                  </Value>
                  {r.return_note && <Value label="Observação">{r.return_note}</Value>}
                </dl>
              </li>
            ))}
          </ol>
        ) : (
          <p>Aguardando registro do uso efetivo.</p>
        )}
      </section>
    </div>
  )
}
