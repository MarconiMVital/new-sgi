import { fleetNotifications } from './handler.ts'

Deno.serve(fleetNotifications(Deno.env))
