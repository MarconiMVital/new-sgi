import { fileTransfer } from './handler.ts'
Deno.serve(fileTransfer(Deno.env))
