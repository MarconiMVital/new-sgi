import type { TransportKind } from '@/lib/requests/transport'
import type { RequestDetail } from '@/lib/requests/contracts'
import type { UnitOption } from '@/lib/directory/contracts'

export interface ProjectChoice extends UnitOption {
  revision: number
}
export const logisticsLabels = {
  pending: 'Em revisão',
  returned: 'Devolvida',
  approved: 'Aprovada',
  rejected: 'Reprovada',
}
export const financeLabels = {
  none: 'Sem verba',
  pending_settlement: 'Prestação pendente',
  recorded_settlement: 'Prestação registrada',
  rejected: 'Verba reprovada',
  mixed: 'Situações por beneficiário',
  not_submitted: 'Não encaminhada',
  awaiting_finance: 'Aguardando Financeiro',
}
export const stageLabels = {
  common: 'Translado e execução',
  transfer: 'Translado',
  execution: 'Execução',
}
export const eventLabels = {
  submitted: 'Solicitação enviada',
  resubmitted: 'Pedido reenviado',
  direct_created: 'Criado pelo Gestor Geral',
  approved: 'Logística aprovada',
  returned: 'Solicitação devolvida',
  rejected: 'Solicitação reprovada',
}
export const stepNames = ['Viagem e projetos', 'Equipe e veículo', 'Hospedagem e verba', 'Revisão']
export type Stage = keyof typeof stageLabels
export const transportLabels: Record<TransportKind, string> = {
  company_vehicle: 'Veículo da empresa',
  rental: 'Aluguel',
  bus: 'Ônibus',
  requester_vehicle: 'Veículo particular do solicitante',
}
export interface AssignmentChoice {
  transport: TransportKind
  vehicle: UnitOption | null
}
export type Assignments = Partial<Record<Stage, AssignmentChoice>>
export type Amounts = Record<string, string>
export interface Draft {
  origin: UnitOption | null
  destination: UnitOption | null
  departure_date: string
  departure_time: string
  return_date: string
  projects: ProjectChoice[]
  team: UnitOption[]
  same_vehicle: boolean | null
  mobilized: boolean | null
  common_type: UnitOption | null
  transfer_type: UnitOption | null
  execution_type: UnitOption | null
  needs_lodging: boolean | null
  lodging_type: '' | 'hotel' | 'other'
  needs_allowance: boolean | null
  amounts: Amounts
  notes: string
}
export function nonnegativeCentsInput(input: string): string | null {
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(input.trim())
  if (!match?.[1] || match[1].length > 17) return null
  const cents = BigInt(match[1] + (match[2] ?? '').padEnd(2, '0'))
  return cents <= 9223372036854775807n ? cents.toString() : null
}
export function signedCents(input: string = ''): string | null {
  const cents = nonnegativeCentsInput(input)
  return cents === '0' ? null : cents
}
export function brlInput(cents: string) {
  const amount = BigInt(cents)
  return (amount / 100n).toString() + ',' + (amount % 100n).toString().padStart(2, '0')
}
export function money(cents: string) {
  const [whole, fraction] = brlInput(cents).split(',')
  return 'R$ ' + BigInt(whole!).toLocaleString('pt-BR') + ',' + fraction
}
export function stageKeys(same: boolean | null): Stage[] {
  return same === true ? ['common'] : same === false ? ['transfer', 'execution'] : []
}
export function projectName(p: { code: string; label: string; client_name: string | null }) {
  return [p.code, p.label, p.client_name ?? 'Interno'].join(' · ')
}
export function draftFrom(d?: RequestDetail['events'][number]['snapshot']): Draft {
  const type = (code?: string | null, label?: string | null) =>
    code ? { id: code, name: label ?? code } : null
  return {
    origin: d ? { id: d.origin, name: d.origin_label } : null,
    destination: d ? { id: d.destination, name: d.destination_label } : null,
    departure_date: d?.departure_date ?? '',
    departure_time: d?.departure_time.slice(0, 5) ?? '',
    return_date: d?.return_date ?? '',
    projects:
      d?.projects.map((p) => ({ id: p.id, name: projectName(p), revision: p.revision })) ?? [],
    team: d?.participants.map((p) => ({ id: p.employee_id, name: p.label })) ?? [],
    same_vehicle: d?.same_vehicle ?? null,
    mobilized: d?.mobilized ?? null,
    common_type: type(d?.common_type, d?.common_type_label),
    transfer_type: type(d?.transfer_type, d?.transfer_type_label),
    execution_type: type(d?.execution_type, d?.execution_type_label),
    needs_lodging: d?.needs_lodging ?? null,
    lodging_type: d?.lodging_type ?? '',
    needs_allowance: d?.needs_allowance ?? null,
    amounts: Object.fromEntries(
      d?.allowances.map((a) => [a.employee_id, brlInput(a.requested_cents)]) ?? [],
    ),
    notes: d?.notes ?? '',
  }
}
export function draftErrors(d: Draft, step: number) {
  const errors: Record<string, string> = {}
  if (step === 0) {
    if (!d.origin) errors.origin = 'Selecione o município de origem.'
    if (!d.destination) errors.destination = 'Selecione o município de destino.'
    if (!d.departure_date) errors.departure_date = 'Informe a data da ida.'
    if (!d.departure_time) errors.departure_time = 'Informe o horário de saída.'
    if (d.return_date && d.return_date < d.departure_date)
      errors.return_date = 'A previsão de retorno deve ser na data da ida ou depois.'
    if (!d.projects.length) errors.project_ids = 'Selecione ao menos um projeto.'
  }
  if (step === 1) {
    if (!d.team.length) errors.employee_ids = 'Selecione ao menos um colaborador.'
    if (d.same_vehicle === null) errors.same_vehicle = 'Informe se o veículo será o mesmo.'
    for (const stage of stageKeys(d.same_vehicle))
      if (!d[(stage + '_type') as 'common_type' | 'transfer_type' | 'execution_type'])
        errors[stage + '_type'] = 'Selecione o tipo de veículo.'
    if (d.mobilized === null) errors.mobilized = 'Informe se precisa de mobilização.'
  }
  if (step === 2) {
    if (d.needs_lodging === null)
      errors.needs_lodging = 'Informe se a equipe precisa de hospedagem.'
    if (d.needs_lodging && !d.lodging_type) errors.lodging_type = 'Selecione o tipo de hospedagem.'
    if (d.needs_allowance === null) errors.needs_allowance = 'Informe se precisa de verba.'
    if (d.needs_allowance) {
      if (!Object.keys(d.amounts).length)
        errors.beneficiaries = 'Selecione ao menos um beneficiário.'
      for (const [person, value] of Object.entries(d.amounts))
        if (!signedCents(value))
          errors['amount-' + person] =
            'Informe um valor positivo em reais com até duas casas decimais.'
    }
  }
  return errors
}
export function draftBody(d: Draft) {
  return {
    kind: 'people' as const,
    origin: d.origin?.id,
    destination: d.destination?.id,
    departure_date: d.departure_date,
    departure_time: d.departure_time,
    return_date: d.return_date || null,
    project_ids: d.projects.map((p) => p.id),
    project_revisions: Object.fromEntries(d.projects.map((p) => [p.id, p.revision])),
    employee_ids: d.team.map((p) => p.id),
    same_vehicle: d.same_vehicle,
    mobilized: d.mobilized,
    common_type: d.same_vehicle ? d.common_type?.id : null,
    transfer_type: d.same_vehicle ? null : d.transfer_type?.id,
    execution_type: d.same_vehicle ? null : d.execution_type?.id,
    needs_lodging: d.needs_lodging,
    lodging_type: d.needs_lodging ? d.lodging_type : null,
    needs_allowance: d.needs_allowance,
    allowances: d.needs_allowance
      ? Object.entries(d.amounts).map(([employee_id, v]) => ({
          employee_id,
          requested_cents: signedCents(v),
        }))
      : [],
    notes: d.notes.trim() || null,
  }
}
export function assignmentBody(stages: Stage[], vehicles: Assignments) {
  return stages.map((stage) => ({
    stage,
    transport: vehicles[stage]?.transport ?? 'company_vehicle',
    ...(vehicles[stage]?.vehicle && { vehicle_id: vehicles[stage].vehicle.id }),
  }))
}
export function dateLabel(value: string | null) {
  return value ? value.split('-').reverse().join('/') : 'A definir'
}
export function reference(id: string) {
  return 'LG–' + id.slice(0, 8).toUpperCase()
}
