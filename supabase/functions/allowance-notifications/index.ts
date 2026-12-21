import { allowanceNotifications } from './handler.ts'

Deno.serve(allowanceNotifications(Deno.env))
