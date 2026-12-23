'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useRead, Loading, usePlatformCommand } from '@/components/platform/data'
import { CommandFeedback } from '@/components/directory/fields'
import { Button } from '@/components/ui/button'
import { z } from 'zod'
import { fleetNotification, workspaceNotification } from '@/lib/fleet/notifications'
import { formatInstant } from '@/lib/format'
import { fleetRoot } from './routes'

const states = {
  waiting_for_lead: 'Aguardando titular',
  pending: 'Pendente',
  sending: 'Em processamento',
  accepted: 'Aceito pela Brevo',
  failed: 'Falha no envio',
  uncertain: 'Em conciliação',
  ineligible: 'Destinatário inelegível',
}

const decisionTitles = {
  approve: 'Verba aprovada',
  adjust: 'Verba ajustada',
  reject: 'Verba reprovada',
}

const legacyNotification = fleetNotification.transform((n) => ({ ...n, source: 'fleet' as const }))
const noticeList = z.array(workspaceNotification)
const legacyList = z.array(legacyNotification)

export function FleetNotifications({
  context,
  read,
  combined = false,
}: {
  context: string
  read: boolean
  combined?: boolean
}) {
  const [cursor, setCursor] = useState('')
  const params = new URLSearchParams()
  if (combined) params.set('view', 'workspace-v3')
  if (cursor) params.set('cursor', cursor)
  const feed = useRead<z.infer<typeof workspaceNotification>[]>(
    context,
    'notifications' + (params.size ? '?' + params.toString() : ''),
    combined ? noticeList : legacyList,
    true,
  )
  const command = usePlatformCommand<z.infer<typeof workspaceNotification>>(
    context,
    combined ? workspaceNotification : legacyNotification,
    true,
  )
  const refresh = feed.retry
  useEffect(() => {
    const revalidate = () => {
      if (!document.hidden) refresh()
    }
    const timer = window.setInterval(revalidate, 30000)
    window.addEventListener('focus', revalidate)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', revalidate)
    }
  }, [refresh])
  if (!feed.data || feed.error) return <Loading error={feed.error} retry={refresh} />
  return (
    <div className="platform-form">
      {!feed.data.length && (
        <section className="platform-card">
          <p>Nenhuma notificação.</p>
        </section>
      )}
      {feed.data.map((n) => (
        <section key={n.id} className="fleet-notice">
          <div className="platform-card">
            <h2>
              {n.source === 'material'
                ? 'Protocolo de materiais'
                : n.source === 'allowance'
                  ? decisionTitles[n.decision]
                  : n.source === 'fleet'
                    ? 'Alteração na filial'
                    : 'Solicitação devolvida'}
            </h2>
            <p>
              {formatInstant(n.occurred_at)} · {n.read_at ? 'Lida' : 'Não lida'}
            </p>
            {n.source === 'material' && (
              <dl className="platform-fields">
                <div>
                  <dt>Protocolo</dt>
                  <dd>{n.protocol_id}</dd>
                </div>
                <div>
                  <dt>Autor</dt>
                  <dd>{n.creator_name}</dd>
                </div>
              </dl>
            )}
            {n.source === 'allowance' && (
              <dl className="platform-fields">
                <div>
                  <dt>Beneficiário</dt>
                  <dd>{n.beneficiary}</dd>
                </div>
                <div>
                  <dt>Situação da viagem</dt>
                  <dd>Aprovada</dd>
                </div>
                {n.reason && (
                  <div>
                    <dt>Motivo informado</dt>
                    <dd>{n.reason}</dd>
                  </div>
                )}
              </dl>
            )}
            <div className="platform-actions">
              {n.source === 'allowance' && (
                <Button asChild>
                  <Link href={'/workspace/requests/' + n.request_id}>Ver solicitação</Link>
                </Button>
              )}
              {n.source === 'fleet' && read && (
                <Button asChild>
                  <Link href={fleetRoot + '/' + n.vehicle_id}>Ver veículo</Link>
                </Button>
              )}
              {n.source === 'request' && n.can_correct && (
                <Button asChild>
                  <Link href={'/workspace/requests/' + n.request_id + '/correct'}>
                    Corrigir solicitação
                  </Link>
                </Button>
              )}
              {!n.read_at && (
                <Button
                  variant="outline"
                  busy={command.busy}
                  onClick={async () => {
                    if (
                      await command.send(
                        'notifications/' + n.id + '/read' + (combined ? '?view=workspace-v3' : ''),
                        {},
                        'PUT',
                      )
                    )
                      refresh()
                  }}
                >
                  Marcar como lida
                </Button>
              )}
            </div>
          </div>
          <div className="platform-card">
            <h2>Canais de aviso</h2>
            <dl className="platform-fields">
              <div>
                <dt>Aplicativo</dt>
                <dd>Entregue no aplicativo</dd>
              </div>
              <div>
                <dt>E-mail</dt>
                <dd>{states[n.email_state]}</dd>
              </div>
            </dl>
          </div>
        </section>
      ))}
      {(cursor || feed.next) && (
        <div className="platform-actions">
          {cursor && (
            <Button variant="outline" onClick={() => setCursor('')}>
              Avisos mais recentes
            </Button>
          )}
          {feed.next && (
            <Button variant="outline" onClick={() => setCursor(feed.next!)}>
              Avisos anteriores
            </Button>
          )}
        </div>
      )}
      <CommandFeedback issue={command.issue} onReopen={refresh} />
    </div>
  )
}
