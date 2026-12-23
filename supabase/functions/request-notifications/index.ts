import { requestNotifications } from './handler.ts'
import { protocolWorker } from './protocol.ts'

const notify = requestNotifications(Deno.env)
const render = protocolWorker(Deno.env)
Deno.serve((req) =>
  new URL(req.url).searchParams.get('job') === 'protocol' ? render(req) : notify(req)
)
