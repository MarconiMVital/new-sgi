# Avisos de decisão de verba

Uma decisão aprovada, ajustada ou reprovada grava duas entregas ao solicitante na transação do evento. Cada entrega identifica a empresa, o evento individual, a conta e o canal. O complemento preserva a autorização original e não gera esse aviso. Na reprovação, o motivo consta no aplicativo e no corpo do e-mail. A mensagem informa que a viagem continua aprovada. O feed financeiro usa `GET /api/v1/notifications?view=workspace-v2` e a marcação usa `PUT /api/v1/notifications/{id}/read?view=workspace-v2`. A lista e a marcação exigem a mesma permissão de leitura do próprio pedido. As URLs anteriores mantêm as origens que seus clientes reconhecem.

A agenda `sgi-allowance-summaries` verifica o minuto civil em `America/Sao_Paulo`. Às 08h, gera um resumo exclusivamente por e-mail para cada combinação de empresa, mês civil de saída vencido, data civil e avaliador. A seleção exige decisão individual pendente de viagem aprovada, conta elegível no setor Financeiro e concessão vigente de `allowance.decide:org`. O consumidor repete a conferência a cada tentativa, atualiza a contagem antes de enviar e descarta um resumo cuja data já passou. Prestações e devoluções isoladas não entram na contagem. Fins de semana, feriados e viradas de ano usam o mesmo calendário.

## Preparar o Dev

Conferir a conta pessoal e a ref `voiwimgnyneiakdcksot`, as migrations de verbas, os modelos versionados, o remetente verificado e os destinatários controlados. A Edge usa o transporte operacional HTTPS da Brevo com `SGI_ENV=development`, `SGI_DEV_PROJECT_REF`, `SGI_JOB_SECRET`, `SGI_ALLOWED_RECIPIENTS`, `BREVO_API_KEY` e `BREVO_NOTIFICATIONS_FROM`. A política já existente admite endereços adicionais exatos por `SGI_EXTRA_ALLOWED_RECIPIENTS`. Manter as credenciais nos segredos da Edge. Não adicionar esses valores à documentação, ao repositório ou aos artefatos de aceite.

| Evento | Modelo lógico e versão | Par opcional nos segredos da Edge |
| --- | --- | --- |
| Decisão individual | `aviso.verba.v1` | `SGI_ALLOWANCE_DECISION_TEMPLATE_ID` e `SGI_ALLOWANCE_DECISION_TEMPLATE_VERSION` |
| Resumo diário | `aviso.resumo.v1` | `SGI_ALLOWANCE_SUMMARY_TEMPLATE_ID` e `SGI_ALLOWANCE_SUMMARY_TEMPLATE_VERSION` |

Ambos recebem `title` e `message` como parâmetros de texto. No modelo HTML, usar interpolação com escape de HTML para o texto recebido, inclusive nomes e justificativas. Conferir a renderização com conteúdo sintético. Um par parcial mantém o e-mail pendente. Na ausência dos dois segredos de um modelo, a Edge consulta a configuração privada do projeto. Para essa modalidade, o operador registra somente IDs conferidos no provedor.

Na conta Brevo pessoal do SGI, os modelos ativos conferidos em 21/12/2026 são o ID 17 para decisão e o ID 18 para resumo. Ambos usam o remetente SGI verificado e a interpolação padrão `{{ params.message }}`, que escapa o HTML. [Documentação da linguagem de modelos da Brevo](https://help.brevo.com/hc/pt/articles/4405381108626).

```sql
insert into sgi.allowance_notice_templates(event_kind,template_id,template_version)
values ('decision', :decision_template_id, 'aviso.verba.v1'),
       ('summary', :summary_template_id, 'aviso.resumo.v1')
on conflict (event_kind) do update
set template_id=excluded.template_id, template_version=excluded.template_version;
```

Publicar com `supabase functions deploy allowance-notifications --project-ref "$SGI_DEV_PROJECT_REF"`. O Vault deve conter `sgi_job_secret` com a mesma credencial do consumidor e `sgi_allowance_worker_url` com o destino `https://voiwimgnyneiakdcksot.supabase.co/functions/v1/allowance-notifications`. A função exige POST e o cabeçalho do agendador. Conferir o 403 sem autenticação e a leitura dos modelos. Conferir ainda no projeto as entregas antigas elegíveis e os destinatários permitidos antes de ativar. Executar `select sgi.enable_allowance_notices()` como operador para instalar as duas agendas identificadas por nome. O consumidor é acionado a cada 15 segundos quando a fila tem trabalho. A rotina de resumos roda a cada minuto com a verificação de horário civil.

## Recuperação e prova por ambiente

A fila `sgi_allowance_notices` transporta somente IDs de entrega. As tentativas têm identificadores próprios e versões de modelo. Uma falha transitória confirmada segue os intervalos de 1, 5, 15, 60 e 240 minutos. Perda de elegibilidade, recusa permanente ou esgotamento das tentativas interrompem o envio. Uma tentativa vencida ou resultado inconclusivo entra em conciliação. Buscar as tags `sgi-<delivery_id>` e `tentativa-<attempt_id>` no registro transacional da Brevo. Registrar aceite comprovado ou ausência comprovada de submissão com `sgi.reconcile_allowance_notice(attempt, accepted, evidence)`. Se o resultado ainda for incerto, preservar o estado. Uma falha terminal conhecida pode ser retomada por `sgi.retry_allowance_notice(job, evidence)` após corrigir a causa e comprovar ausência de aceite.

Para interromper apenas o processamento financeiro, usar `select cron.unschedule('sgi-allowance-summaries')` e `select cron.unschedule('sgi-allowance-notices')` para as agendas ativas. Conservar os dados, a fila e as tentativas. Retomar com o procedimento de ativação depois da correção e conciliação. Nenhum envio é realizado na transação da decisão.

- **SQL local** · `npm run test:db` exerce rollback, replay, dois canais, revogação, acesso por destinatário, compatibilidade do feed e isolamento entre origens. O relógio injetável, restrito ao operador, permite testar domingo, sábado, feriado, viradas de mês/ano, mais de uma competência, repetição da agenda e a última decisão resolvida.
- **Deno e integração local** · `npm run test:edge` verifica modelos, destinos controlados e resposta incerta. Com o emulador e Mailpit ativos e as filas ociosas, `node scripts/allowance-notices-local.ts` usa empresas sintéticas próprias, executa os comandos de negócio e o consumidor Deno, compara o motivo nas duas entregas e concilia os IDs da caixa com os aceites. Ao concluir, suspende as empresas de teste.
- **Dev** · Registrar evento da decisão ou chave do resumo, entrega, tentativa, versão do modelo e referência de aceite. Localizar a mensagem correspondente na caixa autorizada e abrir o aviso com a sessão do solicitante no SHA integrado. Para atestar o agendamento, correlacionar também uma execução real da agenda das 08h com a competência vencida de teste. Conferir separadamente a revalidação e a interrupção do resumo. Usar apenas referências sanitizadas nas evidências.
