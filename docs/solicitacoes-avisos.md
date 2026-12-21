# Avisos de decisões de logística

A decisão da matriz grava uma entrega de e-mail para a conta solicitante. Uma devolução também grava a obrigação de aviso no aplicativo. A chave única reúne empresa, evento de revisão, destinatário e canal. O registro já aprovado criado diretamente pelo Gestor Geral tem evento próprio e não dispara um aviso de avaliação. A mensagem externa contém uma orientação genérica. O motivo e os dados do pedido ficam na área autenticada. [Notificações do TRD](../TRD.md#sgi-11)

## Caixa e processamento

O workspace consulta `GET /api/v1/notifications?view=workspace` e marca o item por `PUT /api/v1/notifications/{id}/read?view=workspace` com corpo vazio, origem, contexto e chave da intenção. A projeção combina os avisos próprios de frota e de correção autorizados na sessão. Revalida o direito de cada origem antes de paginar e de marcar a leitura. Um aviso de devolução mantém a data e o estado de leitura após o reenvio. A ação **Corrigir solicitação** requer que a revisão devolvida continue vigente. A API sem o parâmetro `view` conserva o formato e o acesso exclusivo da frota.

A fila `sgi_request_notices` transporta apenas o ID da obrigação. A Edge Deno `request-notifications` exige POST com a credencial do agendador, recupera o trabalho por RPC interna e confere o projeto Dev ou o emulador. A reserva de entrega revalida empresa, geração, destinatário e grant no pedido. Para registrar o envio, o consumidor usa os identificadores da entrega e da tentativa nas tags do provedor. O banco registra o aceite com a referência da Brevo. A confirmação na caixa é uma medição separada. O envio usa a API HTTPS transacional.

## Configuração do Dev

Confirmar o projeto pessoal `sgi-dev`, ref `voiwimgnyneiakdcksot`, as migrations de eventos e inbox, as caixas controladas e o remetente verificado. Configurar `SGI_ENV=development`, `SGI_DEV_PROJECT_REF`, `SGI_JOB_SECRET`, `SGI_ALLOWED_RECIPIENTS`, `BREVO_API_KEY` e `BREVO_NOTIFICATIONS_FROM` nos segredos do ambiente. Quando aplicável, `SGI_EXTRA_ALLOWED_RECIPIENTS` amplia a lista por endereço exato conforme a política existente. Os modelos usam os parâmetros transacionais `title` e `message`.

| Evento | ID e versão do modelo do ambiente | Nome lógico da versão |
| --- | --- | --- |
| Aprovação | `SGI_REQUEST_APPROVED_TEMPLATE_ID`, `SGI_REQUEST_APPROVED_TEMPLATE_VERSION` | `aviso.aprovar.v1` |
| Devolução | `SGI_REQUEST_RETURNED_TEMPLATE_ID`, `SGI_REQUEST_RETURNED_TEMPLATE_VERSION` | `aviso.corrigir.v1` |
| Reprovação | `SGI_REQUEST_REJECTED_TEMPLATE_ID`, `SGI_REQUEST_REJECTED_TEMPLATE_VERSION` | `aviso.reprovar.v1` |

O Dev admite registrar os três pares de ID e versão na tabela privada `sgi.request_notice_templates`. Esta alternativa atende ao provisionamento pela conexão pessoal do projeto. Conferir os modelos no provedor antes de executar o comando como operador, substituindo os parâmetros pelos respectivos IDs verificados.

```sql
insert into sgi.request_notice_templates(event_kind, template_id, template_version)
values
  ('approved', :approved_template_id, 'aviso.aprovar.v1'),
  ('returned', :returned_template_id, 'aviso.corrigir.v1'),
  ('rejected', :rejected_template_id, 'aviso.reprovar.v1')
on conflict (event_kind) do update
set template_id = excluded.template_id, template_version = excluded.template_version;
```

Cada evento usa o par da Edge quando uma das duas variáveis do modelo está presente. Um par parcial ou inválido mantém o e-mail pendente. Com ambas ausentes, a Edge do Dev consulta os modelos do projeto por `public.sgi_request_notice_templates()`, disponível somente ao consumidor com `service_role` e ao operador do banco. A migration cria a configuração vazia. A função lê apenas os códigos de evento, IDs e versões. A chave Brevo, o remetente, a credencial do cron e os destinatários continuam sujeitos à configuração própria da Edge. O emulador usa o modelo local e Mailpit.

Publicar a função com `supabase functions deploy request-notifications --project-ref "$SGI_DEV_PROJECT_REF"`. No Vault, o destino autorizado é `sgi_request_worker_url` com valor `https://voiwimgnyneiakdcksot.supabase.co/functions/v1/request-notifications`. A credencial `sgi_job_secret` deve corresponder à da Edge. Conferir a recusa do POST sem credencial. Após configurar e validar o consumidor, a operação restrita `select sgi.enable_request_notices()` agenda o cron `sgi-request-notices` a cada 15 s. Um modelo de e-mail pendente conserva a obrigação até a configuração.

## Recuperação e evidência

- O consumidor agenda repetições de recusas transitórias confirmadas após 1, 5, 15, 60 e 240 minutos. A sexta tentativa encerra o ciclo. Uma recusa permanente ou a perda de elegibilidade interrompe o envio.
- Em timeout, resposta inconclusiva ou reserva vencida, a obrigação fica em conciliação. O operador confere as tags `sgi-<delivery_id>` e `tentativa-<attempt_id>` nos registros transacionais antes de chamar `sgi.reconcile_request_notice(attempt, accepted, evidence)`. Um aceite localizado encerra a obrigação. Ausência comprovada de submissão permite nova tentativa dentro do orçamento. A consulta inconclusiva conserva o estado.
- Para retomar uma falha terminal conhecida, corrigir a causa, confirmar que não houve aceite e registrar referência de evidência em `sgi.retry_request_notice(job, evidence)`. O histórico de tentativas permanece disponível. Em regressão, pausar o cron dos pedidos com `select cron.unschedule('sgi-request-notices')`, preservar a fila e corrigir a Edge ou SQL incrementalmente.
- Para o ensaio reproduzível no Supabase local, usar `npm run test:db` e, com o stack new-sgi e Mailpit ativos, `node scripts/request-notices-local.ts`. O segundo exige fila de pedidos ociosa, usa empresas sintéticas com códigos próprios e deixa essas empresas suspensas ao concluir.
- Em 21/12/2026, o ensaio local executou envio, devolução, correção, reprovação e aprovação pelo gateway de negócio. Três IDs aceitos pelo consumidor Deno corresponderam a três mensagens na caixa do Mailpit. O banco registrou um aviso no aplicativo e zero repetições. A suíte PostgreSQL exercitou rollback, acesso próprio, restrição do link à revisão, seis tentativas, incerteza, conciliação, perda de acesso e segregação do consumidor de frota. A prova hospedada é registrada separadamente no SHA da release.
