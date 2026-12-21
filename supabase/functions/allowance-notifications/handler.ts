import { z } from 'zod'
import type { FileEnvironment } from '../_shared/files.ts'
import { mailConfig, noticeClaim, noticeHandler, submit } from '../_shared/business-notice.ts'

const events = z.enum(['decision', 'summary'])
const projectTemplate = z.strictObject({
  event_kind: events,
  template_id: z.int().positive(),
  template_version: z.string(),
})
const claim = z.discriminatedUnion('event_kind', [
  noticeClaim.extend({
    event_kind: z.literal('decision'),
    decision: z.enum(['approve', 'adjust', 'reject']),
    beneficiary: z.string().min(1),
    reason: z.string().nullable(),
    month: z.null(),
    quantity: z.null(),
  }).refine((d) => d.decision !== 'reject' || Boolean(d.reason?.trim())),
  noticeClaim.extend({
    event_kind: z.literal('summary'),
    decision: z.null(),
    beneficiary: z.null(),
    reason: z.null(),
    month: z.iso.date(),
    quantity: z.int().positive(),
  }),
])
const titles = { approve: 'Verba aprovada', adjust: 'Verba ajustada', reject: 'Verba reprovada' }
function letter(item: z.infer<typeof claim>) {
  if (item.event_kind === 'summary') {
    const [year, month] = item.month.split('-')
    return {
      title: 'Resumo de decisões de verba pendentes',
      text: 'Competência ' + month + '/' + year + '. Verbas aguardando decisão: ' + item.quantity +
        '. Acesse a fila financeira no SGI.',
    }
  }
  const title = titles[item.decision]
  const reason = item.decision === 'reject' ? ' Motivo: ' + item.reason : ''
  return {
    title,
    text: title + ' para ' + item.beneficiary + '.' + reason +
      ' A viagem continua aprovada. Consulte a decisão no SGI.',
  }
}
const prefixes = { decision: 'SGI_ALLOWANCE_DECISION', summary: 'SGI_ALLOWANCE_SUMMARY' }
const models = { decision: 'aviso.verba', summary: 'aviso.resumo' }
export function allowanceNotifications(env: FileEnvironment, send: typeof fetch = fetch) {
  return noticeHandler(env, send, async (local, rpc) => {
    const useProject = !local &&
      Object.values(prefixes).some((p) =>
        env.get(p + '_TEMPLATE_ID') === undefined && env.get(p + '_TEMPLATE_VERSION') === undefined
      )
    const templates = useProject
      ? z.array(projectTemplate).max(2).parse(
        await (await rpc('sgi_allowance_notice_templates', {})).json(),
      )
      : []
    const configs = new Map(events.options.map((kind) => [
      kind,
      mailConfig(
        env,
        local,
        prefixes[kind],
        models[kind],
        templates.find((t) => t.event_kind === kind),
      ),
    ]))
    const versions = Object.fromEntries([...configs].map(([kind, c]) => [kind, c?.version ?? null]))
    const response = await rpc('sgi_claim_allowance_notice', { mail_versions: versions })
    const [item] = z.array(claim).max(1).parse(await response.json())
    if (!item) return
    const config = configs.get(item.event_kind)
    if (!config) throw new Error('Modelo indisponível')
    const message = letter(item)
    const result = await submit(send, config, local, item, message.title, message.text)
    await rpc('sgi_finish_allowance_notice', { attempt: item.attempt_id, ...result })
  })
}
