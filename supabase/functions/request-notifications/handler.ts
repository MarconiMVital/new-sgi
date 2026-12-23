import { z } from 'zod'
import type { FileEnvironment } from '../_shared/files.ts'
import { mailConfig, noticeClaim, noticeHandler, submit } from '../_shared/business-notice.ts'

const events = z.enum(['approved', 'returned', 'rejected', 'direct_created'])
const projectTemplate = z.strictObject({
  event_kind: events,
  template_id: z.int().positive(),
  template_version: z.string(),
})
const prefix = (kind: z.infer<typeof events>) => 'SGI_REQUEST_' + kind.toUpperCase()
const claim = noticeClaim.extend({ event_kind: events, creator_name: z.string().nullable() })
const messages = {
  direct_created: {
    model: 'aviso.material',
    title: 'Envio de materiais',
    text: 'O Gestor Geral criou um envio de materiais.',
  },
  approved: {
    model: 'aviso.aprovar',
    title: 'Logística aprovada',
    text: 'Sua solicitação foi aprovada pela matriz. Consulte os detalhes no SGI.',
  },
  returned: {
    model: 'aviso.corrigir',
    title: 'Solicitação devolvida',
    text:
      'A matriz devolveu sua solicitação. Entre no SGI para consultar o motivo e corrigir o pedido.',
  },
  rejected: {
    model: 'aviso.reprovar',
    title: 'Solicitação reprovada',
    text: 'A matriz reprovou sua solicitação. Consulte o motivo no SGI.',
  },
}

export function requestNotifications(env: FileEnvironment, send: typeof fetch = fetch) {
  return noticeHandler(env, send, async (local, rpc) => {
    const useProject = !local &&
      events.options.some((kind) =>
        env.get(prefix(kind) + '_TEMPLATE_ID') === undefined &&
        env.get(prefix(kind) + '_TEMPLATE_VERSION') === undefined
      )
    const templates = useProject
      ? z.array(projectTemplate).max(4).parse(
        await (await rpc('sgi_request_notice_templates_v2', {})).json(),
      )
      : []
    const configs = new Map(
      events.options.map(
        (kind) => [
          kind,
          mailConfig(
            env,
            local,
            prefix(kind),
            messages[kind].model,
            templates.find((row) => row.event_kind === kind),
          ),
        ],
      ),
    )
    const versions = Object.fromEntries(
      [...configs].map(([kind, config]) => [kind, config?.version ?? null]),
    )
    const rows = await rpc('sgi_claim_request_notice_v2', { mail_versions: versions })
    const [item] = z.array(claim).max(1).parse(await rows.json())
    if (!item) return
    const config = configs.get(item.event_kind)
    if (!config) throw new Error('Modelo indisponível')
    const message = messages[item.event_kind]
    const description = item.event_kind === 'direct_created'
      ? 'Envio de materiais criado pelo Gestor Geral ' +
        z.string().min(1).parse(item.creator_name) + '.'
      : message.text
    const result = await submit(send, config, local, item, message.title, description)
    await rpc('sgi_finish_request_notice', { attempt: item.attempt_id, ...result })
  })
}
