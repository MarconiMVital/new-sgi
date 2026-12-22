# Cadastros da empresa

Acesse **Cadastros da empresa** em `/workspace/catalogs`. Os atalhos e as consultas acompanham os direitos atuais da sessão. O Admin mantém os catálogos da empresa. Um grupo com `client.manage` mantém clientes, e um grupo com `project.manage` mantém projetos. Ambos são grants de empresa independentes de módulo. A escolha de um cliente para um projeto requer apenas a projeção de seleção. [SPEC 08](./specs/SPEC_08_Cadastros.md) · [Regras da SPEC 07](permissoes.md)

## Contratos

As rotas começam em `/api/v1`. A resposta segue `{data,meta,error}`. Toda escrita exige origem da aplicação, contexto de sessão e chave UUID de idempotência. O servidor confirma a identidade e o gateway reavalia o direito inclusive para repetir um comando. As consultas privadas e os cursores ficam vinculados ao contexto autorizado. A auditoria e o recibo são gravados na transação da alteração.

| Recurso | Métodos e dados |
| --- | --- |
| `clients` | GET lista, POST cria com `name`. GET e PATCH por UUID. A edição envia a revisão atual. |
| `projects` | GET lista, POST cria com `code`, `label`, `is_internal` e `client_id` para externos. GET e PATCH por UUID. Os filtros de código e cliente ou interno permitem verificar um cadastro antes de salvar. Os índices parciais resolvem também a criação simultânea. |
| `vehicle-catalogs/{kind}` | GET lista, POST adiciona opção. GET e PATCH por UUID e categoria. Editar rótulo ou desativar exige revisão. Categorias válidas são `vehicle_type` e `ownership`. A busca histórica pode resolver o código inativo. |
| `selectors/{kind}` | A finalidade `project` habilita a seleção de cliente existente para o editor de projetos. `fleet` requer Registro Veicular e `fleet.write`. `request` requer Logística e `request.create`. Para um pedido, a seleção veicular retorna tipos. A finalidade `unit` no município mantém a autorização administrativa. As finalidades não ampliam a lista administrativa. |

O papel do front executa o gateway privado. As tabelas usam RLS e negam acesso direto ao broker, a `anon` e a `authenticated`. As novas funções auxiliares também não podem ser invocadas por esses papéis. Um projeto apresenta código, nome e cliente ou “Interno”, e seu UUID identifica a seleção. O erro `PROJECT_CODE_TAKEN` indica colisão no mesmo escopo. `PROJECT_IN_USE` impede trocar cliente ou classificação após o primeiro uso.

## Contrato para Frota e Logística

No comando autorizado do consumidor, resolva a empresa, o recurso e as referências no servidor. Na mesma transação da associação, chame `sgi.bind_catalog_projects(company,project_ids,expected_revisions)` e use as linhas retornadas para a associação e o snapshot. O helper relê os UUIDs sob trava em ordem estável. Quando houver revisão da seleção apresentada, envie-a. Um conflito exige nova leitura. Uma primeira associação revertida desfaz a marca. Desvincular uma associação confirmada preserva `first_used_at`.

Para um novo vínculo veicular use `sgi.bind_vehicle_options(company,type_code,ownership_code)` no mesmo commit. A modalidade é obrigatória no cadastro de veículo e o tipo é opcional. Guarde os códigos e os rótulos retornados para o histórico. A modalidade e o tipo são independentes. A SPEC 11 fará a associação real de veículo, a 12 gravará município de origem/destino e projetos do pedido e a 13 validará o projeto no uso da viagem. A versão confirmada do Rateio pertence à 23.

## Busca de municípios

Na consulta por nome, a correspondência normalizada exata vem antes do prefixo, seguida de ocorrências no restante do nome. Dentro de cada classe, o código IBGE ordena e desempata os resultados antes da paginação. A busca por código, o filtro de UF e a consulta apenas por UF continuam disponíveis. Os consumidores recebem código, nome e UF. O cursor emitido pelo servidor vincula a classe e o código à sessão, à consulta e à finalidade. Um cursor anterior válido reinicia na primeira página e a resposta informa `meta.cursor_restarted`. A web anterior conserva a consulta por código durante a atualização.

## Publicação IBGE

O banco guarda a base corrente por código de sete dígitos, o manifesto nacional de cada versão e suas linhas. Para conferir uma nova publicação, rode `node scripts/municipality-batch.ts IBGE-AAAA-MM-DD` com a data de coleta. O operador compara o resultado da fonte nacional com as relações oficiais de todas as UFs. Os totais e os digests entram no manifesto. A consulta dos usuários usa apenas o banco. [Tabela oficial](https://www.ibge.gov.br/explica/codigos-dos-municipios.php)

Para atualizar, reserve uma migration com `supabase migration new publish_municipality_batch` e grave nela a saída do mesmo comando com `--sql`. Revise e ensaie a migration no emulador antes da publicação. Uma divergência na origem ou no banco interrompe a operação. A versão anterior conserva suas linhas. Código ausente no lote seguinte passa a inativo e permanece consultável nas referências históricas. Atribuir um código novo à matriz ou filial exige sua vigência sob trava até o commit. Um erro depois de uma publicação confirmada exige uma versão corretiva validada.

Em 21/12/2026, duas consultas independentes ao IBGE confirmaram o lote `IBGE-2026-12-20`: 5.571 códigos, 27 UFs, digest do documento nacional `9300fe82e0d7677a4ddfe408b5f995647b38d3ea81c014b81e6b434fc81a434e` e da projeção ordenada `141c95a48a8fa3e76b3b8c699b0f0f5267a06fc6c7276e5e1bf1e767002e179c`. O importador compara os totais da versão consultada.

## Verificação e recuperação

- No emulador, `npm run test:db` executa as suítes de cadastros e de lotes e as corridas em duas conexões. Cobrem P-104 em dois clientes e no conjunto interno, classificação, rollback e desvínculo, seeds, 63 e 80 combinações, municípios homônimos, grants e isolamento.
- Rode o build, a suíte Playwright e o ensaio autenticado local com `node scripts/directory-check.ts --catalogs`, na origem local configurada. O roteiro exige o Auth do emulador, Mailpit e sua allowlist sintética. Mantenha a medição local separada dos cenários hospedados.
- Em `sgi-dev`, confirme a referência `voiwimgnyneiakdcksot`, o SQL no histórico, o número de códigos distintos por versão e as opções padrão por empresa, preservando as personalizadas. Teste os grants com sessões reais controladas. O produto não emite evento ou entrega da 27 para as operações desta SPEC.
- Se uma migration falhar, confira qual versão foi confirmada e corrija a partir dela. Após o merge, uma regressão na web pode ser revertida por outro PR mantendo os cadastros, os recibos e o histórico no banco. Confira os dois jobs do push integrado e o deployment imutável; para o smoke autenticado fixe o alias permitido ao mesmo SHA e ID antes e depois do ensaio.

### Aplicação de 21/12/2026 no sgi-dev

As três migrations foram publicadas individualmente pelo MCP do projeto pessoal. O histórico passou de 29 para 32 versões. O SQL registrado coincide com os arquivos `20261221113622_company_clients_projects.sql`, `20261221113629_company_vehicle_catalogs.sql` e `20261221113636_municipality_batches.sql`. Os digests da revisão começam por `6d72c1a957dd`, `f17d0bb6a58d` e `012a827b4905`, respectivamente.

A leitura pós-publicação encontrou 36 tipos e 28 modalidades nas quatro empresas, sem duplicatas, e 5.571 municípios ativos distintos em 27 UFs. Os quatro novos objetos de tabela e o catálogo veicular têm RLS e negam a leitura direta de `authenticated` e a escrita do broker. As versões do emulador foram alinhadas pelo histórico local; o dry-run final ficou sem pendências. Os resultados do smoke autenticado e do SHA integrado são registrados no [PR da SPEC 08](https://github.com/MarconiMVital/new-sgi/pull/11). A matriz A/B hospedada segue bloqueada por falta de fixtures controladas para B e para as contas comuns.
