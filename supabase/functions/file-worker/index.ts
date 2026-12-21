import { fileWorker } from './handler.ts'
Deno.serve(fileWorker(Deno.env))
