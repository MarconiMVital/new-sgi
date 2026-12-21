'use client'
import { useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { usePlatformCommand } from '@/components/platform/data'
import {
  createDepartment,
  department,
  mutationResult,
  type Department,
} from '@/lib/directory/contracts'
import { applyServerFields, CommandFeedback, showInvalid, TextField } from './fields'
import type { Saved } from './forms'
import { DirectoryList } from './list'
import { ConfirmDialog } from '@/components/permissions/common'
import { SuccessNotice } from '@/components/ui/feedback'

const departments = department.array()

export function DepartmentForm({
  context,
  onSaved,
}: {
  context: string
  onSaved: (saved: Saved) => void
}) {
  const command = usePlatformCommand(context, mutationResult, true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = createDepartment.safeParse({ name: new FormData(form).get('name') })
    if (!data.success) {
      const fields = { name: 'Informe o nome do setor, com até 200 caracteres.' }
      showInvalid(form, fields, setErrors)
      return
    }
    setErrors({})
    if (
      await command.send('departments', data.data, 'POST', (fields) =>
        applyServerFields(form, fields, setErrors),
      )
    )
      onSaved({ name: data.data.name })
  }
  return (
    <form className="platform-form" noValidate onSubmit={submit} aria-busy={command.busy}>
      <section className="platform-card">
        <h2>Dados do setor</h2>
        <TextField name="name" label="Nome" required error={errors.name} />
        <CommandFeedback issue={command.issue} />
        <div className="platform-actions">
          <Button type="submit" disabled={command.busy}>
            {command.busy ? 'Salvando…' : 'Salvar setor'}
          </Button>
          <Button asChild variant="outline">
            <Link href="/workspace/departments">Cancelar</Link>
          </Button>
        </div>
      </section>
    </form>
  )
}
function Deactivation({
  context,
  item,
  close,
  done,
  reopen,
}: {
  context: string
  item: Department
  close: () => void
  reopen: () => void
  done: () => void
}) {
  const command = usePlatformCommand(context, mutationResult, true)
  async function confirm() {
    if (
      await command.send('departments/' + item.id + '/deactivations', { revision: item.revision })
    )
      done()
  }
  return (
    <ConfirmDialog
      title="Desativar setor?"
      label={command.busy ? 'Desativando…' : 'Desativar setor'}
      busy={command.busy}
      blocked={command.issue?.code === 'STALE_REVISION'}
      issue={<CommandFeedback issue={command.issue} onReopen={reopen} />}
      onCancel={close}
      onConfirm={confirm}
    >
      <strong>{item.name}</strong> deixará de aparecer em novas atribuições. Os colaboradores e o
      histórico mantêm o vínculo existente.
    </ConfirmDialog>
  )
}
export function DepartmentList({ context }: { context: string }) {
  const [target, setTarget] = useState<Department>()
  const [revision, setRevision] = useState(0)
  const [saved, setSaved] = useState(false)
  const trigger = useRef<HTMLButtonElement | null>(null)
  function dismiss() {
    setTarget(undefined)
    trigger.current?.focus()
  }
  function done() {
    setTarget(undefined)
    setRevision((n) => n + 1)
    setSaved(true)
  }
  return (
    <>
      {saved && <SuccessNotice key={revision}>Setor desativado.</SuccessNotice>}
      <DirectoryList
        key={revision}
        area="departments"
        context={context}
        schema={departments}
        caption="Setores da empresa"
        columns={['Setor', 'Situação']}
        cells={(item) => [item.name, item.is_active ? 'Ativo' : 'Inativo']}
        createLabel="Novo setor"
        rowAction={(item) =>
          item.is_finance ? (
            <div className="directory-protected">
              <Button variant="outline" disabled aria-describedby={'protected-' + item.id}>
                Desativar
              </Button>
              <span id={'protected-' + item.id}>O Financeiro é um setor protegido da empresa.</span>
            </div>
          ) : item.is_active ? (
            <Button
              variant="outline"
              onClick={(event) => {
                trigger.current = event.currentTarget
                setSaved(false)
                setTarget(item)
              }}
            >
              Desativar
            </Button>
          ) : (
            <span>Desativado</span>
          )
        }
      />
      {target && (
        <Deactivation
          context={context}
          item={target}
          close={dismiss}
          done={done}
          reopen={() => {
            dismiss()
            setRevision((n) => n + 1)
          }}
        />
      )}
    </>
  )
}
