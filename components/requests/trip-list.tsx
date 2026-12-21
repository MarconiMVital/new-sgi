'use client'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Loading, useRead } from '@/components/platform/data'
import { useListFocus, useListNavigation } from '@/components/ui/list-navigation'
import { tripOption } from '@/lib/requests/transport'
import { dateLabel, reference } from './model'
import { requestsRoot } from './routes'

const options = tripOption.array()

export function TripList({ context }: { context: string }) {
  const nav = useListNavigation(context, requestsRoot + '/transport', ['cursor'])
  const params = new URLSearchParams(nav.params)
  params.set('limit', '25')
  const read = useRead(context, 'requests/transport-options?' + params, options, true)
  useListFocus(!!read.data, nav.position)
  if (!read.data) return <Loading error={read.error} retry={read.retry} />
  return (
    <div className="request-form">
      <section className="platform-card">
        <h2>Viagens aprovadas</h2>
        <p>
          {read.total ?? read.data.length}{' '}
          {(read.total ?? read.data.length) === 1 ? 'viagem' : 'viagens'}
        </p>
        {!read.data.length && <p>Nenhuma viagem disponível.</p>}
        {read.data.map((trip) => {
          const path = requestsRoot + '/' + trip.id
          return (
            <article
              className="trip-select-row"
              key={trip.id}
              id={'entry-' + trip.id}
              tabIndex={-1}
            >
              <h3>{reference(trip.id)}</h3>
              <p>
                {dateLabel(trip.departure_date)} · {trip.origin_label} → {trip.destination_label}
              </p>
              <div className="platform-actions">
                {trip.can_review && (
                  <>
                    <Button asChild variant="outline">
                      <Link
                        onClick={() => nav.remember(trip.id)}
                        href={path + '/transport' + nav.detailQuery}
                      >
                        Substituir veículo
                      </Link>
                    </Button>
                    <Button asChild variant="outline">
                      <Link
                        onClick={() => nav.remember(trip.id)}
                        href={path + '/return-date' + nav.detailQuery}
                      >
                        Revisar retorno
                      </Link>
                    </Button>
                  </>
                )}
                {trip.can_use && (
                  <Button asChild variant="outline">
                    <Link
                      onClick={() => nav.remember(trip.id)}
                      href={path + '/usage' + nav.detailQuery}
                    >
                      Uso por projeto
                    </Link>
                  </Button>
                )}
              </div>
            </article>
          )
        })}
        <div className="platform-actions">
          {nav.params.has('cursor') && (
            <Button variant="outline" onClick={() => nav.update(new URLSearchParams())}>
              Primeira página
            </Button>
          )}
          {read.next && (
            <Button
              variant="outline"
              onClick={() => nav.update(new URLSearchParams({ cursor: read.next! }))}
            >
              Próxima página
            </Button>
          )}
        </div>
      </section>
    </div>
  )
}
