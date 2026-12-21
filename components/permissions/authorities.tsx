'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useRead, usePlatformCommand } from '@/components/platform/data'
import { TaskLink } from '@/components/platform/form'
import { CommandFeedback } from '@/components/directory/fields'
import {
  administrator,
  administratorResult,
  leadResult,
  financialSummary,
  group,
  type Group,
  type Member,
} from '@/lib/permissions/contracts'
import {
  ActionLink,
  ConfirmDialog,
  MemberPicker,
  Notice,
  Pagination,
  ReadFailure,
  adminPath,
  groupsPath,
  memberRows,
} from './common'
import type { Completed } from './groups'

const adminRows = administrator.array()

export function AdminHub({ context }: { context: string }) {
  const admins = useRead(context, 'accounts/administrators', adminRows, true)
  const lead = useRead(context, 'groups/lead', group, true)
  const titleRows = useRead(
    context,
    lead.data?.lead_account_id ? 'groups/' + lead.data.id + '/members' : null,
    memberRows,
    true,
  )
  const current = titleRows.data?.find((m) => m.id === lead.data?.lead_account_id)
  return (
    <div className="platform-grid">
      <section className="platform-card">
        <h2>Bloco do Admin</h2>
        <span className="platform-badge permission-fit">Protegido</span>
        <div className="platform-links">
          <TaskLink href="/workspace/employees">
            Colaboradores<small>Cadastre uma pessoa mesmo sem o módulo de RH.</small>
          </TaskLink>
          <TaskLink href="/workspace/accounts">
            Usuários e acessos<small>Crie uma única conta por colaborador.</small>
          </TaskLink>
          <TaskLink href={groupsPath}>
            Grupos personalizados<small>Defina ações, escopos e membros.</small>
          </TaskLink>
          <TaskLink href={adminPath + '/financial-permissions'}>
            Permissões financeiras
            <small>Confira as concessões de consulta e os critérios de entrega.</small>
          </TaskLink>
        </div>
      </section>
      <section className="platform-card">
        <h2>Designações</h2>
        <TaskLink href={adminPath + '/administrators'}>
          Administradores
          {admins.data && <small>{admins.data.map((m) => m.full_name).join(', ')}</small>}
        </TaskLink>
        {!admins.data && <ReadFailure {...admins} />}
        <TaskLink href={adminPath + '/lead'}>
          Gestor Geral
          {lead.data && (
            <small>{lead.data.lead_account_id ? current?.full_name : 'Função sem titular'}</small>
          )}
        </TaskLink>
        {!lead.data && <ReadFailure {...lead} />}
        {lead.data?.lead_account_id &&
          !current &&
          (!titleRows.data ? (
            <ReadFailure {...titleRows} />
          ) : (
            <div role="status">
              A designação mudou.{' '}
              <Button
                variant="outline"
                onClick={() => {
                  lead.retry()
                  titleRows.retry()
                }}
              >
                Reabrir designação
              </Button>
            </div>
          ))}
        <p>Essas funções são geridas por ações próprias, fora da edição de grupos.</p>
      </section>
      <section className="platform-card permission-audit">
        <strong>Consultar auditoria</strong>
        <p id="audit-available">
          Alterações em veículos, leituras e manutenções. Consulta ainda indisponível.
        </p>
      </section>
    </div>
  )
}

export function FinancialPermissions({ context }: { context: string }) {
  const summary = useRead(context, 'permissions/financial-summary', financialSummary, true)
  const count = summary.data?.missing_report_read
  return (
    <div className="platform-grid">
      <section className="platform-card">
        <h2>Catálogo da empresa</h2>
        <dl className="platform-fields">
          {Object.entries({
            'Decidir verba': 'Inclui autorizar complemento',
            'Consultar prestação': 'Leitura dos registros',
            'Registrar prestação': 'Uso, correções e devoluções',
            'Consultar relatório': 'Leitura sem exportação',
          }).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <TaskLink href={groupsPath}>
          Editar permissões por grupo
          <small>Membros continuam vinculados ao retirar uma ação.</small>
        </TaskLink>
      </section>
      <aside className="platform-card">
        <h2>Entrega e consulta</h2>
        {count === undefined ? (
          <ReadFailure {...summary} />
        ) : count === 0 ? (
          <p>Nenhuma conta do Financeiro sem consulta.</p>
        ) : (
          <Notice
            title={count === 1 ? 'Uma conta sem consulta' : count + ' contas sem consulta'}
            tone="warning"
          >
            Confira a concessão de consulta nos grupos dessas contas. O vínculo com o Financeiro,
            por si só, não concede leitura.
          </Notice>
        )}
        {count !== undefined && count > 0 && (
          <ActionLink secondary href="/workspace/accounts">
            Ver contas
          </ActionLink>
        )}
        <p>
          A contagem considera a concessão configurada, inclusive com Rateio desligado. Consultar
          relatórios exige Rateio ativo e permissão de leitura. Em cada envio, a entrega depende da
          conta ativa no Financeiro e do endereço corporativo verificado.
        </p>
      </aside>
    </div>
  )
}

export function Administrators({
  context,
  actor,
  done,
  setHeading,
}: {
  context: string
  actor: string
  done: Completed
  setHeading: (s: string) => void
}) {
  const [cursor, setCursor] = useState('')
  const rows = useRead(
    context,
    'accounts/administrators' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
    adminRows,
    true,
  )
  const [candidate, setCandidate] = useState<Member | null>(null)
  const [pickerVersion, setPickerVersion] = useState(0)
  const [review, setReview] = useState(false)
  const [removal, setRemoval] = useState<Member | null>(null)
  const cmd = usePlatformCommand(context, administratorResult, true)
  function reviewAgain() {
    cmd.reset()
    rows.retry()
    setReview(false)
    setHeading('Administradores')
    setCandidate(null)
    setRemoval(null)
    setPickerVersion((v) => v + 1)
  }
  async function assign(target: Member, add: boolean) {
    if (
      await cmd.send(
        'accounts/' + target.id + '/administrator',
        { revision: target.revision },
        add ? 'PUT' : 'DELETE',
      )
    ) {
      if (!add) {
        done(
          'Designação removida',
          'O bloco protegido desta conta foi removido.',
          adminPath,
          'Voltar à administração',
        )
        return
      }
      done(
        'Administradores ativos',
        'Nomeação registrada.',
        adminPath,
        'Concluir',
        <div className="platform-grid">
          <section className="platform-card">
            <h2>Contas com bloco protegido</h2>
            <span className="platform-badge ok permission-fit">Nomeação concluída</span>
            <dl className="platform-fields">
              <div>
                <dt>Quem solicita</dt>
                <dd>{actor}</dd>
              </div>
              <div>
                <dt>{target.unit_name}</dt>
                <dd>{target.full_name}</dd>
              </div>
            </dl>
            <div className="platform-actions">
              <ActionLink href={adminPath}>Concluir</ActionLink>
            </div>
          </section>
          <aside className="platform-card">
            <h2>Auditoria</h2>
            <p role="status">
              A designação preserva o autor, a ação e o instante. Os vínculos operacionais de{' '}
              {target.full_name} foram mantidos.
            </p>
          </aside>
        </div>,
      )
    }
  }
  if (!rows.data) return <ReadFailure {...rows} />
  if (review && candidate)
    return (
      <div className="platform-grid">
        <section className="platform-card">
          <h2>Permissões administrativas</h2>
          <Notice title={candidate.full_name + ' poderá gerenciar acessos'} tone="warning">
            Esta pessoa poderá cadastrar usuários, administrar grupos e nomear outros
            administradores.
          </Notice>
          <dl className="platform-fields">
            <div>
              <dt>Quem solicita</dt>
              <dd>{actor}</dd>
            </div>
            <div>
              <dt>Nova administração</dt>
              <dd>{candidate.full_name}</dd>
            </div>
          </dl>
          <CommandFeedback issue={cmd.issue} onReopen={reviewAgain} />
          <div className="platform-actions">
            <Button disabled={cmd.busy} onClick={() => assign(candidate, true)}>
              Confirmar nomeação
            </Button>
            <Button
              variant="outline"
              disabled={cmd.busy}
              onClick={() => {
                cmd.reset()
                setReview(false)
                setHeading('Administradores')
              }}
            >
              Cancelar
            </Button>
          </div>
        </section>
        <aside className="platform-card">
          <h2>Próximo login</h2>
          <p>A pessoa nomeada precisará confirmar o código enviado por e-mail.</p>
        </aside>
      </div>
    )
  const last = rows.data.some((m) => m.removal_block === 'last_admin')
  return (
    <div className="platform-grid">
      <section className="platform-card">
        <h2>Designação reservada</h2>
        {rows.data.map((m) => (
          <div key={m.id} className="permission-admin">
            <dl className="platform-fields">
              <div>
                <dt>Admin {m.state === 'active' ? 'ativo' : 'pendente'}</dt>
                <dd>{m.full_name}</dd>
              </div>
              <div>
                <dt>Situação</dt>
                <dd>
                  {m.state === 'pending'
                    ? 'Aguardando ativação'
                    : m.removal_block === 'last_admin'
                      ? 'Último Admin'
                      : 'Ativo'}
                </dd>
              </div>
            </dl>
            {m.can_remove && (
              <Button variant="outline" onClick={() => setRemoval(m)}>
                Remover {m.full_name}
              </Button>
            )}
          </div>
        ))}
        {last && (
          <Notice title="Remoção indisponível" tone="warning">
            Nomeie outra pessoa antes de remover ou desativar o último Admin ativo.
          </Notice>
        )}
        <Pagination cursor={cursor} setCursor={setCursor} next={rows.next} />
        <MemberPicker
          context={context}
          key={pickerVersion}
          path="selectors/accounts?purpose=administrator"
          label="Conta ativa selecionada"
          selected={candidate}
          onSelect={setCandidate}
        />
        <div className="platform-actions">
          <Button
            disabled={!candidate || cmd.busy}
            onClick={() => {
              if (candidate) {
                setReview(true)
                setHeading('Nomear ' + candidate.full_name + '?')
              }
            }}
          >
            Revisar nomeação
          </Button>
          <ActionLink secondary href={adminPath}>
            Cancelar
          </ActionLink>
        </div>
      </section>
      <aside className="platform-card">
        <h2>Bloco protegido</h2>
        <p>
          A designação concede administração da empresa. Direitos operacionais continuam dependendo
          dos grupos.
        </p>
      </aside>
      {removal && (
        <ConfirmDialog
          title={'Remover ' + removal.full_name + ' da administração?'}
          label="Confirmar remoção"
          blocked={cmd.issue?.code === 'STALE_REVISION' || cmd.issue?.code === 'LEAD_CONFLICT'}
          busy={cmd.busy}
          onConfirm={() => assign(removal, false)}
          onCancel={() => {
            setRemoval(null)
            cmd.reset()
          }}
          issue={<CommandFeedback issue={cmd.issue} onReopen={reviewAgain} />}
        >
          A conta perderá o bloco protegido. As concessões recebidas por grupos serão preservadas.
        </ConfirmDialog>
      )}
    </div>
  )
}

export function Lead({
  context,
  done,
  lead,
}: {
  context: string
  done: Completed
  lead: ReturnType<typeof useRead<Group>>
}) {
  const rows = useRead(
    context,
    lead.data?.lead_account_id ? 'groups/' + lead.data.id + '/members' : null,
    memberRows,
    true,
  )
  const [candidate, setCandidate] = useState<Member | null>(null)
  const [replace, setReplace] = useState(false)
  const cmd = usePlatformCommand(context, leadResult, true)
  if (!lead.data) return <ReadFailure {...lead} />
  const item = lead.data
  const current = rows.data?.find((m) => m.id === item.lead_account_id)
  if (item.lead_account_id && !current)
    return rows.data ? (
      <div role="alert" className="platform-notice warning">
        A designação mudou.{' '}
        <Button
          variant="outline"
          onClick={() => {
            lead.retry()
            rows.retry()
          }}
        >
          Reabrir designação
        </Button>
      </div>
    ) : (
      <ReadFailure {...rows} />
    )
  async function save(next: string | null) {
    if (
      await cmd.send(
        'groups/' + item.id + '/lead',
        { revision: item.revision, expected_member_id: item.lead_account_id, next_member_id: next },
        'PUT',
      )
    ) {
      if (next && candidate)
        done(
          'Gestor Geral designado',
          'A designação foi registrada para a matriz.',
          adminPath,
          'Voltar à administração',
          <div className="platform-grid">
            <section className="platform-card">
              <h2>Titular ativo</h2>
              <dl className="platform-fields">
                <div>
                  <dt>Conta</dt>
                  <dd>{candidate.full_name}</dd>
                </div>
                <div>
                  <dt>Unidade</dt>
                  <dd>{candidate.unit_name}</dd>
                </div>
              </dl>
              <Notice tone="ok" title="Função disponível">
                A reavaliação dos alertas e avisos pendentes foi solicitada.
              </Notice>
              <div className="platform-actions">
                <ActionLink href={adminPath}>Voltar à administração</ActionLink>
              </div>
            </section>
            <aside className="platform-card">
              <h2>Grupo protegido</h2>
              <p role="status">
                A titularidade não é alterada pela edição comum de membros ou permissões.
              </p>
            </aside>
          </div>,
        )
      else {
        setCandidate(null)
        setReplace(false)
        lead.retry()
      }
    }
  }
  if (current && !replace)
    return (
      <div className="platform-grid">
        <section className="platform-card">
          <h2>Designação atual</h2>
          <dl className="platform-fields">
            <div>
              <dt>Gestor Geral</dt>
              <dd>{current.full_name}</dd>
            </div>
            <div>
              <dt>Unidade</dt>
              <dd>{current.unit_name}</dd>
            </div>
          </dl>
          <Notice title="Deixar a função vaga?" tone="warning">
            Sem titular ficam indisponíveis as decisões logísticas, a operação do hodômetro, os
            alertas preventivos e o fechamento dos rateios.
          </Notice>
          <CommandFeedback
            issue={cmd.issue}
            onReopen={() => {
              lead.retry()
              rows.retry()
            }}
          />
          <div className="platform-actions">
            <Button className="platform-danger" disabled={cmd.busy} onClick={() => save(null)}>
              Confirmar vacância
            </Button>
            <ActionLink secondary href={adminPath}>
              Manter titular
            </ActionLink>
          </div>
          <Button
            variant="ghost"
            onClick={() => {
              cmd.reset()
              setReplace(true)
            }}
          >
            Substituir titular
          </Button>
        </section>
        <aside className="platform-card">
          <h2>Responsabilidade do Admin</h2>
          <p>
            O Admin pode manter a vaga aberta. A função não é transferida para ele e o grupo
            reservado continua protegido.
          </p>
        </aside>
      </div>
    )
  return (
    <div className="platform-grid">
      <section className="platform-card">
        <h2>{current ? 'Substituir Gestor Geral' : 'Designar Gestor Geral'}</h2>
        <span className="platform-badge warning permission-fit">
          {current ? 'Titular atual · ' + current.full_name : 'Vaga aberta'}
        </span>
        <MemberPicker
          context={context}
          path="selectors/accounts?purpose=lead"
          label="Conta ativa da matriz"
          selected={candidate}
          onSelect={setCandidate}
        />
        <CommandFeedback
          issue={cmd.issue}
          onReopen={() => {
            lead.retry()
            rows.retry()
          }}
        />
        <div className="platform-actions">
          <Button
            disabled={!candidate || cmd.busy || candidate.id === current?.id}
            onClick={() => candidate && save(candidate.id)}
          >
            Confirmar designação
          </Button>
          {current ? (
            <Button variant="outline" onClick={() => setReplace(false)}>
              Manter titular
            </Button>
          ) : (
            <ActionLink secondary href={adminPath}>
              Manter vaga
            </ActionLink>
          )}
        </div>
      </section>
      <aside className="platform-card">
        <h2>Avisos preservados</h2>
        <Notice title="Operações exclusivas em espera" tone="warning">
          Após a designação, o novo titular recebe os avisos pendentes aplicáveis. Os alertas serão
          recalculados.
        </Notice>
        {item.waiting_count !== null && <p>Avisos pendentes · {item.waiting_count}</p>}
      </aside>
    </div>
  )
}
