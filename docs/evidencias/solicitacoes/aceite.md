# Aceite da SPEC 12 · viagens de Pessoas

A tabela inicial registra o alcance do ensaio de Pessoas realizado em 21/12/2026. Para os ajustes de Materiais e Mista de 23/12/2026, consulte a [matriz por critério](../auditoria-specs-01-16.md) e o [contrato atual](../../solicitacoes.md).

| Critério | Cenário | Evidência local e fronteira de integração |
| --- | --- | --- |
| A01 e A34 | Solicitante indica colaborador sem conta, veículo por tipo e verba de R$ 120,00. A matriz escolhe veículo ativo e revisa para R$ 100,00. | A viagem fica aprovada, com uma atribuição e uma verba em avaliação. A decisão financeira individual e a independência após essa decisão aguardam a SPEC 15. [SQL](../../../supabase/tests/requests.sql) |
| A03 e A04 | Solicitante, passageiro, gerente de outra filial e matriz leem pedidos. Solicitante filtra período, logística e verba. O gerente tenta decidir. | Listagem, contagem, detalhe e decisões respeitam concessão, empresa e autoria. Participação sozinha não libera o pedido. Manutenção entre filiais pertence a outro fluxo. [SQL](../../../supabase/tests/requests.sql) · [API](../../../tests/requests-http.test.ts) |
| A21 | Autor retoma uma revisão devolvida restaurada sem projeto, informa o projeto e reenvia. Um segundo ciclo exercita devolução, motivo e reenvio. | Mesma identidade do pedido, fotografias e autores preservados. A fixture cobre o formato legado. Importar o Bubble exige a SPEC de migração. [SQL](../../../supabase/tests/requests.sql) · [Interface](../../../tests/requests-ui.test.tsx) |
| A26 | Conta de outra empresa tenta ler ou fazer referência a projetos, passageiros e veículos externos. Titular perde a atribuição e um usuário encerra a sessão durante o replay. | Banco e servidor revalidam escopo. A corrida em conexões independentes protege tanto o replay quanto a decisão concorrente. [Concorrência](../../../supabase/tests/concurrency/requests.sql) |
| A02, parte de Pessoas | Devolução permite correção ao autor. Reprovação encerra a viagem. | A devolução gera e-mail e aviso interno. Aprovação e reprovação geram e-mail. Nenhuma dessas ações cria protocolo de Pessoas. A geração e o recebimento para Materiais aguardam a SPEC 14. [Suíte de avisos](../../../supabase/tests/request_notices.sql) |
| A40, parte de Pessoas | Titular com grupo próprio e grupo básico cria diretamente, inclusive em data passada. | Um único evento identifica o Gestor Geral, com atribuição e verba em avaliação. Remetente alternativo, destinatário, protocolo e avisos de materiais aguardam a SPEC 14. [SQL](../../../supabase/tests/requests.sql) |
| A54 | A viagem de Pessoas não tem anexos de materiais. | A integração de anexos nas revisões e no protocolo está adiada para a SPEC 14. A validação de 10 MB no módulo de arquivos tem [evidência própria](../../arquivos.md). |
| TRD §§ 8 e 11 | Equipe local, hospedagem condicional, tipos por etapa, revisão do projeto, chaves repetidas e falha após decisão. | O rollback desfaz negócio, auditoria e avisos. A concorrência entre decisões produz um único vencedor. A entrega incerta exige conciliação. [Contrato](../../solicitacoes.md) · [Mailpit e tentativas](../../solicitacoes-avisos.md) |

As [comparações desktop e celular](interface.md) identificam o estado exibido, os nós do Figma, os componentes e as larguras verificadas. Os testes SQL usam PostgreSQL e Supabase locais. A suíte Vitest inclui banco embarcado e componentes com dados controlados.

## Banco, consumidor e recuperação

Em 21/12/2026, o preflight do `sgi-dev` pessoal confirmou Auth e bloqueio dos oito schemas privados pela Data API. A CLI global recebeu 403 no dry-run vinculado. A conexão pessoal confirmou as 44 versões de origem. O Supabase local aplicou as mudanças incrementalmente e em um banco descartável desde zero. Após a instalação no Dev, o histórico tinha 53 versões. O SHA-256 do SQL de cada uma das nove migrations da feature coincidiu com o arquivo correspondente. O broker pode executar o gateway e o papel `authenticated` não pode ler a tabela `sgi.requests` diretamente.

| Versões instaladas no Dev | Efeito |
| --- | --- |
| `20261221172129`, `20261221172140`, `20261221172156` | Seletor versionado de projetos, tabelas de pedidos e gateway de comandos. |
| `20261221172206`, `20261221172215`, `20261221172225` | Outbox, feed de avisos e identificação autorizada da unidade. |
| `20261221172305`, `20261221172329`, `20261221172619` | Mapeamento privado dos modelos, conflitos de projeto, ordenação estável por data e validação das chaves de revisão por UUID. |

A função `request-notifications` v1 está ativa no projeto `voiwimgnyneiakdcksot`. O POST sem autenticação do agendador recebeu 403. A fila tem um único cron ativo a cada 15 s. A Brevo tem três modelos de decisão ativos, com IDs 14, 15 e 16 para aprovação, devolução e reprovação. Os IDs e as versões foram configurados no mapeamento privado do projeto. A política de destinatários controlados da Edge já estava disponível. O fluxo de Pessoas usa o cadastro de frota existente e dispensa bucket, seed hospedado e alteração de SMTP. [Procedimento de configuração, pausa e retomada](../../solicitacoes-avisos.md)

Para uma regressão de interface, a versão anterior da aplicação pode receber o tráfego enquanto o histórico e as obrigações já gravadas são preservados. Para uma regressão de avisos, pausar o cron específico, verificar cada tentativa incerta no provedor e retomar depois da correção incremental. Uma falha após a decisão não justifica excluir o pedido nem repetir um envio sem conciliação.

## Reprodução e qualidade

Usar Node 24, Deno 2.9.5, Chromium e o Supabase local. A candidata passou por Prettier, ESLint, TypeScript, build do Next, 397 testes Vitest (89,38% dos ramos no total e 98,52% em `lib/requests`), 47 testes Deno, 20 suítes SQL com ensaios de concorrência e 30 testes Playwright. O ensaio em Mailpit local identificou uma mensagem recebida por decisão, três ao todo. [Interface e tecnologias assistivas](interface.md)

```sh
npm run format:check
npm run lint
npx tsc --noEmit
npm run test
npm run test:edge
npm run test:db
npm run build
npm run test:e2e
node scripts/request-notices-local.ts
```

O [roteiro autenticado](../../../scripts/requests-dev-check.ts) usa o UUID de um colaborador sintético sem conta em `SGI_TEST_PASSENGER_ID`. No loopback, usar `--dev` com o servidor em 127.0.0.1:3196 ligado ao Dev. Na Preview, usar `--preview` com `SGI_PREVIEW_SHA`, `SGI_PREVIEW_DEPLOYMENT_ID` e a credencial de proteção do mesmo projeto. O roteiro confirma o destino, autentica as contas separadamente e encerra as sessões ao final. Quando a conta de gerência da fixture tem apenas leitura de frota, a opção `--manager-without-request-grant` exige 403 no pedido. O modo padrão exige a consulta entre filiais com concessão de leitura empresarial.

Cada execução grava um recibo sanitizado e seis capturas de fila, revisão e correção, em desktop e celular, sob `artifacts/preview/spec12-<ambiente ou SHA>`. Para cada identificador de ensaio, conferir os eventos e entregas no Dev e procurar cada Message-ID aceito na caixa pessoal de teste. O registro de release no PR identifica o SHA, o deployment e o resultado de cada ambiente.
