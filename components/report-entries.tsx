'use client'

import { useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ListFilter } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatCents, type SampleEntry } from '@/lib/report'

interface EntriesProps {
  entries: SampleEntry[]
  projects: string[]
}

const pageSize = 8

export function ReportEntries({ entries, projects }: EntriesProps) {
  const [project, setProject] = useState('')
  const [page, setPage] = useState(0)
  const rows = project ? entries.filter((item) => item.project === project) : entries
  const start = page * pageSize
  const visible = rows.slice(start, start + pageSize)
  const range = `${start + 1}–${start + visible.length} de ${rows.length}`
  return (
    <section aria-labelledby="entries-heading" className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-6">
        <h2 id="entries-heading" className="type-section">
          Lançamentos
        </h2>
        <label className="relative flex w-full items-center text-primary md:w-auto">
          <span className="sr-only">Filtrar por projeto</span>
          <ListFilter
            aria-hidden="true"
            size={18}
            className="pointer-events-none absolute left-3"
          />
          <select
            className="min-h-touch w-full cursor-pointer appearance-none rounded-md border border-input bg-card pr-10 pl-10 type-control hover:bg-accent"
            value={project}
            onChange={(event) => {
              setPage(0)
              setProject(event.target.value)
            }}
          >
            <option value="">Todos os projetos</option>
            {projects.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className="pointer-events-none absolute right-3"
          />
        </label>
      </div>
      <table className="hidden w-full text-left md:table">
        <caption className="sr-only">Valores por lançamento em reais</caption>
        <thead className="bg-accent type-caption text-deep">
          <tr>
            {['Item', 'Data', 'Projeto', 'Origem', 'Valor (R$)'].map((column) => (
              <th
                key={column}
                scope="col"
                className="px-3 py-3 font-semibold first:pl-6 last:pr-6 last:text-right"
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {visible.map((entry) => (
            <tr key={entry.item} className="hover:bg-muted">
              <th scope="row" className="py-3 pr-3 pl-6 type-code text-muted-foreground">
                {String(entry.item).padStart(5, '0')}
              </th>
              <td className="px-3 py-3 tabular-nums">{entry.date}</td>
              <td className="px-3 py-3 type-code text-primary">{entry.project}</td>
              <td className="px-3 py-3">{entry.source}</td>
              <td className="py-3 pr-6 pl-3 text-right type-control tabular-nums">
                {formatCents(entry.cents)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y border-t md:hidden">
        {visible.map((entry) => (
          <li key={entry.item} className="flex items-center justify-between gap-2 px-4 py-3">
            <div>
              <p className="type-control">{entry.source}</p>
              <p className="mt-1 type-caption text-muted-foreground">
                <span className="type-code text-primary">{entry.project}</span> · {entry.date}
              </p>
            </div>
            <div className="text-right">
              <p className="type-control tabular-nums">{formatCents(entry.cents)}</p>
              <p className="mt-1 type-code text-muted-foreground">
                #{String(entry.item).padStart(5, '0')}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 md:pl-6">
        <p role="status" aria-atomic="true" className="type-control text-muted-foreground">
          {range}
          {project && ` · ${formatCents(rows.reduce((sum, entry) => sum + entry.cents, 0))}`}
        </p>
        <div className="flex gap-2">
          <Button
            aria-label="Página anterior"
            variant="ghost"
            size="icon"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button
            aria-label="Próxima página"
            variant="ghost"
            size="icon"
            disabled={start + pageSize >= rows.length}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      </div>
    </section>
  )
}
