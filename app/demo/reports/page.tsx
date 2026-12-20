import { CalendarDays, FileDown, FileSpreadsheet, FlaskConical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ReportSummary } from '@/components/report-summary'
import { ReportEntries } from '@/components/report-entries'
import { getSupabaseConfig, showReportSample } from '@/lib/environment'
import report from '@/lib/fixtures/report.json'

export const dynamic = 'force-dynamic'

export default function Home() {
  const sample = showReportSample(process.env)
  if (!sample)
    return (
      <main className="grid min-h-svh place-items-center bg-deep text-white">
        <h1 className="type-display">SGI</h1>
      </main>
    )
  const projects = Array.from(new Set(report.entries.map((entry) => entry.project))).sort()
  return (
    <>
      <header className="bg-deep text-white">
        <div className="mx-auto flex min-h-16 max-w-[1136px] items-center justify-between px-4 md:px-8">
          <div className="flex items-center gap-2">
            <svg
              width="32"
              height="32"
              viewBox="4 4 32 32"
              aria-hidden="true"
              className="text-mint"
            >
              <path
                fill="currentColor"
                d="M7 21l7-4v13l-7 4zm10-8 7-4v16l-7 4zm10-3 6-4v13l-6 4z"
              />
            </svg>
            <span className="type-title">SGI</span>
          </div>
          <span className="flex items-center gap-2 type-control">
            <FlaskConical size={18} className="text-mint" aria-hidden="true" /> Dados sintéticos
          </span>
        </div>
      </header>
      <main
        data-revision={process.env.VERCEL_GIT_COMMIT_SHA}
        data-project-host={
          process.env.VERCEL_ENV === 'preview'
            ? new URL(getSupabaseConfig().url).hostname
            : undefined
        }
        className="mx-auto max-w-[1136px] space-y-5 px-4 pt-6 pb-10 md:space-y-6 md:px-8 md:pt-10"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="type-title">Rateio por projeto</h1>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-muted-foreground">
              <CalendarDays size={16} aria-hidden="true" /> Novembro de 2026
              <span className="border-l pl-2 type-code">{report.version}</span>
            </p>
          </div>
          <div className="grid w-full grid-cols-2 gap-2 md:w-auto">
            <Button asChild variant="outline">
              <a href={report.downloads.pdf} download="sgi-100.pdf">
                <FileDown aria-hidden="true" />
                Baixar PDF
              </a>
            </Button>
            <Button asChild>
              <a href={report.downloads.xlsx} download="sgi-100.xlsx">
                <FileSpreadsheet aria-hidden="true" />
                Baixar XLSX
              </a>
            </Button>
          </div>
        </div>
        <ReportSummary entries={report.entries} total={report.total} projects={projects.length} />
        <ReportEntries entries={report.entries} projects={projects} />
        <p className="type-caption text-muted-foreground">
          Amostra sem valor contábil. Os dois arquivos incluem todos os lançamentos do relatório.
        </p>
      </main>
    </>
  )
}
