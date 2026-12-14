import { formatCents, type SampleEntry } from '@/lib/report'

interface SummaryProps {
  entries: SampleEntry[]
  total: number
  projects: number
}

const colors = ['bg-primary', 'bg-mint', 'bg-secondary']

export function ReportSummary({ entries, total, projects }: SummaryProps) {
  const sources = new Map<string, number>()
  for (const { source, cents } of entries) sources.set(source, (sources.get(source) ?? 0) + cents)
  const totals = Array.from(sources)
  return (
    <section
      aria-label="Resumo do relatório"
      className="grid items-center gap-5 rounded-lg border bg-card p-5 md:grid-cols-[minmax(245px,2fr)_3fr] md:gap-8 md:p-6 lg:gap-12 lg:px-8"
    >
      <div>
        <h2 className="type-control text-muted-foreground">Total do relatório</h2>
        <p className="mt-1 type-data text-primary">{formatCents(total)}</p>
        <p className="mt-2 text-muted-foreground">
          {entries.length} lançamentos em {projects} projetos
        </p>
      </div>
      <div className="border-t pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-8 lg:pl-12">
        <div aria-hidden="true" className="mb-4 flex h-3 gap-1 overflow-hidden rounded-sm">
          {totals.map(([source, cents], index) => (
            <span key={source} className={colors[index]} style={{ flexGrow: cents }} />
          ))}
        </div>
        <dl className="space-y-2">
          {totals.map(([source, cents], index) => (
            <div key={source} className="flex items-start justify-between gap-2">
              <dt className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`size-3 shrink-0 rounded-sm ${colors[index]}`}
                />
                {source}
              </dt>
              <dd className="pt-px text-right type-control tabular-nums">{formatCents(cents)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
