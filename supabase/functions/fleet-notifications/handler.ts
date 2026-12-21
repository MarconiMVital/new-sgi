import { z } from 'zod'
import type { FileEnvironment } from '../_shared/files.ts'
import { mailConfig, noticeClaim, noticeHandler, submit } from '../_shared/business-notice.ts'

export function fleetNotifications(env: FileEnvironment, send: typeof fetch = fetch) {
  return noticeHandler(env, send, async (local, rpc) => {
    const config = mailConfig(env, local, 'SGI_FLEET', 'aviso.frota')
    const rows = await rpc('sgi_claim_fleet_notice', { mail_version: config?.version ?? null })
    const [item] = z.array(noticeClaim).max(1).parse(await rows.json())
    if (item && config) {
      const result = await submit(
        send,
        config,
        local,
        item,
        'Alteração na filial',
        'Uma filial atualizou o registro veicular. Consulte o aviso ao entrar no SGI.',
      )
      await rpc('sgi_finish_fleet_notice', { attempt: item.attempt_id, ...result })
    }
  })
}
