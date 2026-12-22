import { requestNotifications } from './handler.ts'

Deno.serve(requestNotifications(Deno.env))
