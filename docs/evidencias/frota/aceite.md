# Aceite da SPEC 11

A matriz usa empresas, contas e arquivos sintéticos. “Local” identifica o stack Supabase com PostgreSQL, Auth e Storage em contêineres. O ensaio original usou respostas simuladas de antivírus. A revisão de 21/12/2026 passou a validar os arquivos dentro do próprio SGI. O Mailpit permite confirmar chegada à caixa no emulador. O teste de componentes com dados controlados tem finalidade visual. [Comparações com o Figma](README.md)

| Critério | Cenário e papéis | Resultado observado e evidência |
| --- | --- | --- |
| A31 | Escritor cadastra com só Registro Veicular, sem tipo ou projeto. Leitor consulta o CRLV. Escritor omite unidade ou modalidade. | Local, cadastro pela API e documento pela ficha. Negativas de obrigatoriedade no HTTP e no banco. [Fluxo de arquivos](../../../scripts/files-local.ts) · [SQL](../../../supabase/tests/fleet.sql) |
| A39 | A filial B sugere seu município. A conta muda o município do veículo, depois transfere B→A. As opções de propriedade e tipo variam separadamente. | Local, município escolhido preservado e unidades em ordem. Passaram as 9 × 7 combinações iniciais e as 10 × 8 com expansão dos catálogos, inclusive a preservação ao mudar um só campo. [SQL](../../../supabase/tests/fleet.sql) |
| A04 | Gerentes A e B leem a mesma ficha e o documento. O gerente de B mantém uma edição aberta durante a transferência. | A leitura empresarial e a revalidação da unidade atual foram exercitadas no banco. A escrita efetiva de um serviço, inclusive a do Gestor Geral, pertence à SPEC 19. [Cenários e corrida](../../../supabase/tests/concurrency/fleet.sql) |
| A38 | Projetos homônimos internos e de cliente. Escritor vincula por UUID. Leitor combina filtros, lista e contagem. | Local, a classificação e o cliente diferenciam as opções. O total segue o conjunto de ativos e o vínculo vigente na data local. [SQL](../../../supabase/tests/fleet.sql) · [Formulário](../../../components/fleet/projects.tsx) |
| A26 | Conta comum sem grant, empresa Y com a mesma placa, UUID de unidade, projeto, veículo ou arquivo de outra empresa. | Local, os registros de X e Y permanecem independentes. O acesso direto e o vínculo fora de escopo são recusados. Recibo e cursor são revalidados no contexto da conta. [Banco](../../../supabase/tests/fleet.sql) · [HTTP](../../../tests/fleet-http.test.ts) |
| Vigências | Dois escritores disputam placa normalizada ou períodos do mesmo par veículo–projeto. | Local, uma placa ativa por empresa. O último dia do vínculo antigo causa conflito quando repetido. O dia seguinte é aceito. [Concorrência](../../../supabase/tests/concurrency/fleet.sql) |
| A49 | Fixture de banco encerra o primeiro veículo e libera a placa às 14h. Outra identidade veicular usa a mesma placa. | Local, 13h59 resolve o primeiro UUID, 14h resolve o segundo e os dois históricos continuam distintos. A exclusão autorizada no produto e a conciliação da fonte de combustível pertencem às SPECs 20 e 22. [Teste de fronteira](../../../supabase/tests/fleet.sql) |
| A47, A54 | Escritor vincula a primeira versão do CRLV, tenta vincular documento pendente/reprovado e publica outra versão aprovada. Leitor relê os bytes e os metadados por versão. | Local, TUS e Storage reais, validação interna, metadados e bytes das duas versões. Um texto enviado como PNG foi recusado e a primeira versão permaneceu intacta. No Dev, o worker v6 aprovou um PNG de 10 MB enviado pela Preview e bloqueou o acesso antes do vínculo. [Ensaio local](../../../scripts/files-local.ts) · [Ensaio hospedado](../../arquivos.md#validação-interna-dos-anexos-em-dev) |
| RN10 | Filial B cadastra, repete a intenção e transfere B→A. Há vacância e troca de titular. A matriz também grava. | Local, dois eventos de filial, dois avisos de app e duas mensagens no Mailpit do titular atual. Titular anterior sem acesso e sem e-mail. Contagens preservadas na recusa, no rollback e em ação da matriz. [SQL](../../../supabase/tests/fleet_notices.sql) · [HTTP, workspace e Mailpit](../../../scripts/fleet-notices-local.ts) |
| SPECs 12/13 | Titular da matriz consulta veículos para transporte e tenta selecionar UUID inativo ou de outra empresa. | Local, seleção de ativo da empresa e recusa de inativo/externo. A atribuição em uma viagem e a verba por pessoa entram nas SPECs consumidoras. [Contrato](../../frota.md#identidade-vigência-e-transferência) |
| SPEC 10 | Formulários, erro, foco, filtros, histórico e aviso em desktop e celular, incluindo limites de 768 e 1.200 px. | Capturas autenticadas de cinco telas em 1.360 e 390 px. Playwright e axe exercitam navegação, limites e estados controlados. [Relatório visual](README.md) · [Ensaios de browser](../../../tests/e2e/fleet.spec.ts) |

## Reprodução

Usar Node 24, Deno do projeto, Supabase local e Chromium do Playwright. O teste SQL usa o contêiner local `supabase_db_new-sgi`; o ensaio de concorrência abre conexões diferentes. O roteiro de arquivos precisa do build web e conserva as amostras e caixas no emulador.

```sh
npm run format:check
npm run lint
npx tsc --noEmit
npm run test
npm run test:edge
npm run test:db
npm run build
npm run test:e2e
node scripts/files-local.ts --content --evidence
node scripts/fleet-notices-local.ts
```

## Desenvolvimento hospedado

Em 21/12/2026, o preflight confirmou o projeto pessoal `sgi-dev`, o Auth e os oito schemas privados bloqueados pela Data API. A CLI global recebeu 403 no dry-run vinculado. O conector pessoal confirmou as 38 versões anteriores na ordem do checkout. O bootstrap descartável aplicou as 42 versões desde zero. O conector pessoal instalou as quatro migrations revisadas. O SHA-256 do SQL de cada versão hospedada coincidiu com o arquivo correspondente. O dry-run do emulador após conciliar os carimbos terminou sem pendências.

| Backend instalado em Dev | Conferência |
| --- | --- |
| `20261221153615_fleet_registry`, `20261221153720_fleet_commands`, `20261221153724_fleet_documents`, `20261221153731_fleet_change_deliveries` | 42 versões. Broker pode executar o gateway. Papel `authenticated` sem SELECT direto na tabela de veículos. |
| `fleet-notifications` | A v1 recusou POST sem credencial do agendador com 403. O cron tem uma entrada e o destino no Vault aponta para a função do projeto. A v4 usa a política adicional dos destinatários de teste. |
| `20261221160416_private_file_validation` e `file-worker` v6 | 43 migrations. SQL hospedado idêntico ao local. A chamada anônima recebeu 403. O ensaio entre duas empresas comprovou validação real e acesso negado antes do vínculo. |
| `20261221162728_private_file_metadata_access` | 44 migrations. O Storage hospedado consulta metadados antes de servir o original. As operações de metadados e download exigem o mesmo bilhete específico de arquivo, variante e sessão. |

Dois ensaios usaram as contas comuns controladas de empresas distintas, no build em loopback ligado ao Dev. Cadastro e replay devolveram o mesmo UUID. Placa duplicada e revisão antiga retornaram 409. A outra empresa recebeu 403. A ficha de edição confirmou a mudança de unidade e a preservação do município. Uma leitura agregada dos dois veículos confirmou duas vigências em unidades distintas por veículo, quatro eventos de auditoria e zero obrigações de aviso para as ações dessas contas de matriz. Os ensaios seguintes usam as contas de gerência com `fleet.read` para a consulta ordinária.

A candidata vinculou duas versões do mesmo certificado em Dev, com anos de referência 2025 e 2026, autoria e originais distintos. O transporte usou a origem da Preview da SPEC 10, fixada no commit `e636d55`. O build da candidata concluiu o vínculo por sessão autenticada. Uma conta com somente escrita recebeu 403 na leitura ordinária. Após a migration 44, os gerentes de A e B baixaram ambas as versões antes e depois da transferência do mesmo veículo. Os oito downloads coincidiram byte a byte com os originais. A outra empresa recebeu negativas ao consultar a ficha e os dois documentos nas duas etapas.

O modelo transacional `SGI · aviso.frota.v1` está ativo na conta Brevo do SGI, com o ID 13 configurado no projeto Dev. Os quatro aliases pessoais aprovados foram acrescentados aos cinco destinatários existentes. O provisionamento direto criou um escritor em B, gerentes em A e B e um Gestor Geral na matriz da mesma empresa sintética. Cada conta entrou pelo login normal do SGI e exerceu sua leitura autorizada. O titular conseguiu abrir o feed. A entrega de uma alteração concreta exige também o aceite pela API e a chegada à caixa. [Roteiro de Dev e Preview](../../frota-avisos.md#ensaio-autenticado-em-dev-e-na-preview)

No ensaio da RN10, a filial B cadastrou um veículo, transferiu-o para A e voltou a editá-lo já em A. Os gerentes leram a ficha e o histórico. A transferência preservou o município e fechou e abriu as vigências no mesmo instante. O titular recebeu três avisos no aplicativo e marcou um como lido. O replay e a edição com revisão antiga mantiveram a contagem em três. A Edge tentou os três e-mails com o modelo configurado. A Brevo recusou as três chamadas com `ip_denied`, sem referência de aceite. A busca pelo assunto e pelo alias do titular na caixa pessoal retornou zero mensagens. Naquele ensaio, a Brevo restringia os IPs da API nesta conta. O Supabase usa IPs de saída variáveis na Edge. [Saída de rede do Supabase](https://supabase.com/kb/troubleshooting/why-supabase-edge-functions-cannot-provide-static-egress-ips-for-whitelisting-3d78b0)

Em 21/12/2026, Marconi autorizou a desativação do bloqueio por IP para as chaves de API na SoftwaresMax. A Edge manteve a autenticação por chave e enviou diretamente `POST /v3/smtp/email` com `templateId: 13`. O SMTP do Supabase Auth conservou sua configuração. O operador retomou primeiro uma entrega com recusa confirmada e, após localizá-la na caixa do titular, retomou as outras duas. A Brevo registrou três aceites entre 13h43 e 13h44 de Brasília. Cada um dos três Message-IDs correspondeu a exatamente uma mensagem na caixa de entrada do alias do Gestor Geral, com zero duplicatas e zero mensagens em spam. [API de envio da Brevo](https://developers.brevo.com/reference/send-transac-email)

## Verificações locais da candidata

Passaram lint, Prettier, TypeScript, build, 374 testes Vitest (89,47% de ramos no total e 97,31% em `lib/fleet`), 43 testes Deno, SQL com concorrência e 27 testes Playwright. O ensaio autenticado local repetiu leitura parcial de 2 MiB, duas versões do certificado e revogação entre faixas. O ensaio do consumidor de avisos confirmou a chegada das mensagens ao Mailpit. As 14 pranchas comparam a aplicação com o Figma. O relatório registra também axe, teclado nativo no simulador iOS e leitor Orca no Firefox. O aparelho físico segue sem ensaio. [Relatório visual](README.md)
