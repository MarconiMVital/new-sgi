// Montagem exclusiva do Playwright. Não existe rota da aplicação para esta página.
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { AttachmentPicker } from '@/components/files/dialog'
import '@fontsource-variable/dm-sans/index.css'
import '@/app/globals.css'
import '@/app/tokens.css'
import '@/app/auth.css'

function DocumentForm() {
  const [selected, setSelected] = useState('')
  return (
    <section className="mx-auto mt-10 max-w-lg space-y-3 rounded-lg border bg-card p-5">
      <h1 className="type-section">Documentos e histórico</h1>
      <AttachmentPicker
        purpose="vehicle_document"
        context="test-context"
        onReady={(document) => setSelected(document.name)}
      />
      {selected && <p role="status">{selected}</p>}
    </section>
  )
}
createRoot(document.getElementById('root')!).render(<DocumentForm />)
