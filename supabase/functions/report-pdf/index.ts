import { reportProbe } from '../_shared/handler.ts'
import { renderPdf } from './render.ts'

Deno.serve(reportProbe('pdf', renderPdf))
