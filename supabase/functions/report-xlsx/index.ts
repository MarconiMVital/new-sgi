import { reportProbe } from '../_shared/handler.ts'
import { renderWorkbook } from './render.ts'

Deno.serve(reportProbe('xlsx', renderWorkbook))
