# Aceite da SPEC 15

| Critério | Verificação local | Evidência |
|---|---|---|
| A34 | Beneficiário participante sem login, opção de verba, unicidade, valor positivo e entrada na fila somente após aprovação comum ou direta. | [Pedidos](../../../supabase/tests/requests.sql) · [Finanças](../../../supabase/tests/allowances.sql) |
| A01 e A43 | Solicitação de R$ 120 e revisão de R$ 100, aprovação integral, ajuste para R$ 85 com motivo, reprovação individual e estados distintos no mesmo pedido. | [SQL](../../../supabase/tests/allowances.sql) · [API](../../../tests/allowance-http.test.ts) · [Interface](interface.md) |
| A06 | Empresa A com gerente de outra filial, grant vigente, perda da última concessão e negação entre empresas. A edição de manutenção é verificada no fluxo responsável. | [SQL](../../../supabase/tests/allowances.sql) |
| A44 | Dois comandos idênticos acrescentam R$ 10 uma única vez aos R$ 100 originais. Cobertura inclui limite de bigint, reprovação, revisão e vínculo da chave ao conteúdo. | [Duas conexões](../../../supabase/tests/concurrency/allowances.sql) |
| A17 | O mês é determinado pela saída. A reprovação encerra a pendência individual e a aprovação exige prestação. O fechamento real pertence às SPECs 21/23. | [Projeções](../../../supabase/tests/allowances.sql) · [Competência](../../../supabase/tests/allowance_notices.sql) |
| Avisos da 27 | Calendário civil das 08h, duas pendências por resumo, reexecução, resolução/revogação, canais individuais, rollback e recuperação de entrega. | [SQL](../../../supabase/tests/allowance_notices.sql) · [Deno](../../../supabase/functions/tests/allowance_notifications_test.ts) · [Mailpit](../../../scripts/allowance-notices-local.ts) |

No Supabase local, as migrations foram aplicadas sobre a base da SPEC 13. Um contêiner separado instalou o schema desde zero e executou as suítes de verbas e avisos. As duas corridas usaram conexões PostgreSQL independentes. Na integração Deno com Mailpit, três referências de envio corresponderam às três mensagens recebidas, incluindo o motivo da reprovação e um resumo para duas decisões.

O [roteiro autenticado](../../../scripts/allowances-dev-check.ts) aceita `--dev` e `--preview`. Ele aproveita as fixtures e a conferência de deployment da SPEC 12 e opera apenas verbas criadas na própria execução. Usar `SGI_TEST_PASSENGER_ID` de um colaborador sintético sem conta, manter o gerente da outra filial com concessão explícita e encerrar as sessões ao concluir. A correlação no Dev requer o evento, o ID da entrega, a tentativa da Edge, o Message-ID aceito e a mensagem na caixa controlada. Um ciclo real do cron das 08h requer evidência própria.

## Resultado local

Com Node.js 24, passaram formatação, lint, TypeScript, build, 428 testes Vitest (88,93% de cobertura de ramos), 50 testes Deno e 36 testes Playwright. O PostgreSQL local executou 23 suítes SQL e 11 roteiros de concorrência. A instalação limpa aplicou 65 migrations. No ensaio de coexistência, a listagem antiga entregou os dois pedidos representáveis em páginas consecutivas. A nova também incluiu o pedido com decisões mistas. As pranchas e as checagens de acessibilidade estão no [relatório de interface](interface.md).

## Banco de desenvolvimento

O histórico anterior de `sgi-dev` correspondia às 57 migrations versionadas. O dry-run remoto da CLI retornou 403 com a sessão global. A conexão pessoal autorizada aplicou as oito migrations na ordem. O SHA-256 de cada SQL gravado no histórico coincidiu com o arquivo correspondente. Os timestamps atribuídos pelo serviço foram conciliados no checkout e no emulador. O dry-run local confirmou a base atualizada com 65 versões, até `20261221183755`.

A Edge financeira v1 e os modelos operacionais 17 e 18 foram publicados em Dev. Com fila vazia, a função respondeu 403 sem credencial e 204 à chamada autenticada. O projeto ativou as duas agendas após conferir a fila e os destinatários elegíveis.

No ensaio autenticado pré-merge de 21/12, um gerente de outra filial aprovou R$ 100 e autorizou o complemento de R$ 10. A repetição do comando manteve o total em R$ 110. A segunda pessoa recebeu reprovação e uma viagem criada diretamente recebeu ajuste para R$ 85. A viagem original continuou aprovada. O solicitante consultou e marcou o aviso interno de reprovação como lido. Os três Message-IDs aceitos pela Brevo corresponderam a três e-mails na caixa controlada. A mensagem de reprovação continha o mesmo motivo registrado no aplicativo. O recibo sanitizado da execução está em `artifacts/preview/spec15-pre-merge/smoke.json` no checkout de validação.
