import { platformWorker } from './handler.ts'
Deno.serve(platformWorker(Deno.env))
