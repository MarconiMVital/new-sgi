// Montagem exclusiva do Playwright. Não existe rota da aplicação para esta página.
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { Workspace } from '@/components/auth/workspace'
import { AttachmentPicker } from '@/components/files/dialog'
import { ConfirmDialog } from '@/components/permissions/common'
import { ReferenceField } from '@/components/directory/fields'
import { unitOption, type UnitOption } from '@/lib/directory/contracts'
import { formatCents, formatInstant, formatKilometers } from '@/lib/format'
import '@fontsource-variable/dm-sans/index.css'
import '@/app/globals.css'
import '@/app/tokens.css'
import '@/app/auth.css'
import '@/app/platform.css'
import '@/components/directory/workspace.css'

const unitRows = unitOption.array()

function DialogWithSearch() {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<UnitOption | null>(null)
  const [backgroundClicks, setBackgroundClicks] = useState(0)
  return (
    <>
      <h1>Seleção em diálogo</h1>
      <button id="background" onClick={() => setBackgroundClicks((n) => n + 1)}>
        Ações de fundo · {backgroundClicks}
      </button>
      <button onClick={() => setOpen(true)}>Abrir confirmação</button>
      {open && (
        <ConfirmDialog
          title="Confirmar unidade"
          label="Confirmar"
          busy={false}
          onConfirm={() => setOpen(false)}
          onCancel={() => setOpen(false)}
          issue={
            <ReferenceField
              context="test-context"
              path="units"
              name="unit"
              label="Unidade"
              schema={unitRows}
              selected={selected}
              onSelect={setSelected}
            />
          }
        >
          Confira a unidade antes de confirmar.
        </ConfirmDialog>
      )}
    </>
  )
}

function DocumentForm({ context = 'test-context' }: { context?: string }) {
  const [selected, setSelected] = useState('')
  return (
    <section className="mx-auto mt-10 max-w-lg space-y-3 rounded-lg border bg-card p-5">
      <h1 className="type-section">Documentos e histórico</h1>
      <AttachmentPicker
        purpose="vehicle_document"
        context={context}
        onReady={(document) => setSelected(document.name)}
      />
      {selected && <p role="status">{selected}</p>}
    </section>
  )
}
const examples = [
  formatCents(123456),
  formatKilometers(0),
  formatKilometers(null),
  formatInstant('2026-12-21T02:59:00Z'),
  formatInstant('2026-12-21T03:00:00Z'),
]
const root = createRoot(document.getElementById('root')!)
if (location.search === '?formatos')
  root.render(
    <ul>
      {examples.map((value) => (
        <li key={value}>{value}</li>
      ))}
    </ul>,
  )
else if (location.search === '?workspace') {
  const context = 'a3951a45-f74b-4671-b4dd-112441721231'
  root.render(
    <Workspace
      initial={{
        context,
        org_id: context,
        unit_id: null,
        role: 'member',
        company_name: 'Empresa de teste',
        employee_name: null,
      }}
      renderContent={() => <DocumentForm context={context} />}
    />,
  )
} else root.render(location.search === '?controle' ? <DialogWithSearch /> : <DocumentForm />)
