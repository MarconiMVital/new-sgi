# Aceite da SPEC 16

| Critério | O que conferir | Evidência reproduzível |
|---|---|---|
| A43 | Verba aprovada/ajustada e reprovada. Vazio pendente, zero, integral, uso R$ 85 com R$ 15 por devolver. | [SQL](../../../supabase/tests/settlements.sql) · [API e contratos](../../../tests/settlement-http.test.ts) · [Interface](interface.md) |
| A44 | Excedente de R$ 10. Complemento da 15 e confirmação distinta do uso. Revisões encadeadas, autoria, cobertura congelada e vigente. | [SQL](../../../supabase/tests/settlements.sql) · [Duas conexões](../../../supabase/tests/concurrency/settlements.sql) |
| Devolução | R$ 150 autorizados, R$ 120 usados. Acumulado de R$ 10 deixa R$ 20 por devolver. Omissão e repetição preservam valores. Total de R$ 30 liquida o saldo. Correção para R$ 130 com R$ 30 devolvidos é recusada. | [SQL](../../../supabase/tests/settlements.sql) · [Ensaio autenticado](../../../scripts/settlements-dev-check.ts) |
| A16 | Saída 30/01 e volta 02/02. O uso vigente aparece uma vez na competência da saída. Devolução isolada mantém a mesma versão da fonte. | [Projeção, troca de revisão e competência](../../../supabase/tests/settlements.sql) |
| A34 estendida | Colaborador sem conta, frota confirmada, viagem aprovada com verba pendente, decisão de R$ 100, uso de R$ 85, saldo de R$ 15, término pela Logística com Rateio desligado. | [Ensaio com sessões independentes](../../../scripts/settlements-dev-check.ts) |
| Direito isolado, concorrência e recuperação | Leitor, escritor, avaliador, duas empresas e revogação. Testar acesso por UUID, replay após limpeza do recibo, duas transações e rollback. | [Gateway e isolamento](../../../supabase/tests/settlements.sql) · [Concorrência](../../../supabase/tests/concurrency/settlements.sql) |
| Avisos, retenção e guarda do módulo | Pendência isolada de prestação ou devolução não alimenta o resumo das 08h. Uma devolução não cria outro custo ou aviso. Auditoria e revisão financeira são conservadas. A obrigação de uso aberto alimenta o produtor da SPEC 04. | [Avisos](../../../supabase/tests/allowance_notices.sql) · [Guarda e fontes reais](../../../supabase/tests/settlements.sql) |

## Reprodução em Dev e Preview

Usar somente pessoas, grupos e endereços controlados em `sgi-dev`. A fixture de frota fornece o solicitante, o titular, o avaliador e o leitor. A fixture de arquivos fornece o escritor e a conta de outra empresa. O avaliador requer `allowance.decide`, o leitor requer apenas `settlement.read` e o escritor apenas `settlement.write` nas operações financeiras. Conferir que o UUID em `SGI_TEST_PASSENGER_ID` pertence a um colaborador da empresa sintética sem conta. Conferir também Rateio desativado. Reverter somente as concessões temporárias criadas para esta execução após o último smoke.

Com o build da candidata em loopback na porta 3196 e as variáveis de Dev carregadas, executar `node scripts/settlements-dev-check.ts --dev --preflight` e `node scripts/settlements-dev-check.ts --dev`. Na Preview, passar `--preview` e conferir `SGI_PREVIEW_SHA`, `SGI_PREVIEW_DEPLOYMENT_ID`, equipe/projeto e proteção da Preview pelos mecanismos privados existentes. O roteiro confere o alias no início, antes de mutações e no fim e encerra as sessões abertas. A referência, capturas e o resultado sanitizado ficam em `artifacts/preview/spec16-<sha-ou-pre-merge>/`. [Preparação do loopback](../cadastros/ensaio-dev.md)

Execute a [conferência SQL de leitura](../../../scripts/settlement-smoke-evidence.sql) no mesmo projeto, com as variáveis psql `request_id`, `allowance_id` (primeira verba), `settlement_id` e `smoke_run` do recibo. Exigir exatamente uma linha, com todas as verificações verdadeiras. Arquivar o resultado junto ao smoke; a ausência de uma conta para o participante e o Rateio desativado dependem desta prova independente.

## Limites dos critérios interdependentes

A 16 fornece os fatos financeiros. A confirmação real de R$ 85 em janeiro com saldo de R$ 15 por devolver aguarda as SPECs 21/23. A reabertura e reconfirmação de cada relatório que compartilha a fonte aguardam a 24. A conferência de PDF/XLSX e entrega depende das 24–26. O prazo de guarda específico para dados reais e a aplicação da política de logs pelo operador permanecem sujeitos à § 4.8. A seleção e persistência da fonte de custo são comprovadas separadamente do fechamento.

## Validação local da candidata

O upgrade da base da SPEC 15 e a instalação limpa com 68 migrations passaram no PostgreSQL do Supabase em Docker. O runner completo executou 24 suítes SQL e 12 roteiros de concorrência. A A34 usou os gateways reais de logística, verba e prestação. O lint SQL encontrou avisos preexistentes em sete funções externas à 16. O Vitest executou 443 testes com 88,89% dos ramos no total; os contratos e o handler do novo módulo de prestação cobriram todos os seus ramos instrumentados. Os 50 testes Deno e os 38 Playwright passaram. Formatação, ESLint, TypeScript e build do Next passaram. A suíte de autenticação em PGlite usa apenas as migrations do seu domínio; a integridade da prestação é exercitada no PostgreSQL.

## Implantação em sgi-dev

Em 21/12/2026, o conector pessoal do Supabase aplicou as três migrations incrementais sobre as 65 da SPEC 15. A CLI vinculada retornou HTTP 403 ao tentar o dry-run remoto. O ensaio de upgrade no emulador e a comparação das 65 versões com o catálogo hospedado precederam a aplicação. Após o deploy, os 68 nomes e versões coincidiram com o checkout e o conteúdo das três migrations coincidiu byte a byte. O dry-run local terminou sem pendências.

O catálogo hospedado confirmou RLS nas tabelas de decisões, complementos, prestações, comandos de prestação e auditoria. Os papéis de aplicação não tinham privilégios de exclusão ou truncamento nessas tabelas. As chaves estrangeiras e agendas ativas examinadas preservavam esses fatos. O ensaio local removeu um recibo técnico e conferiu o histórico e a repetição do comando. A execução real de um expurgo de logs técnicos de 90 dias segue pendente.

A segunda empresa controlada do Dev não tinha verbas elegíveis. O roteiro hospedado exige 403 da conta dessa empresa sem concessão. A suíte SQL local testa a tentativa por ID entre duas empresas com a permissão concedida e exige `NOT_FOUND`.

Registrar no [PR de integração em `develop`](https://github.com/MarconiMVital/new-sgi/pull/18) o resultado do ensaio autenticado da candidata e, após o merge, a repetição na Preview. Identificar o ambiente e o SHA de cada execução. Conferir no feed do solicitante dois avisos de aprovação financeira e a leitura de um deles. Correlacionar separadamente os aceites da Brevo com a chegada à caixa controlada.
