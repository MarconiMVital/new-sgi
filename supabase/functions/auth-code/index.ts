import { authCodeWorker } from './handler.ts'

Deno.serve(authCodeWorker(Deno.env))
