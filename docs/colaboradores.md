# Unidades, setores e colaboradores

Acesse **Administração da empresa** ou **Painel de RH** em `/workspace`. O Admin mantém filiais, setores e pessoas inclusive com RH desligado. O RH precisa do módulo, da seção Cadastro de Colaboradores e de `employee.read` ou `employee.write` conforme a operação. Uma pessoa pode existir sem conta. O e-mail corporativo identifica seu destino de negócio e independe da identidade de login. [SPEC 05](./specs/SPEC_05_Colaboradores.md) · [TRD § 5.3](./TRD.md#sgi-5-3)

## Contrato da empresa

| Papel e configuração | Ações disponíveis na SPEC 05 |
| --- | --- |
| Admin da empresa, com RH ligado ou desligado | Consulta e edição de colaboradores, administração de filiais e setores. A matriz e o Financeiro têm proteção própria. |
| RH e Cadastro de Colaboradores ativos, com `employee.read` | Lista e detalhe de pessoas da própria empresa. |
| RH e Cadastro de Colaboradores ativos, com `employee.write` | Cadastro, edição e seleção de unidade e setor para o formulário. Para consultar a ficha, a conta precisa também de `employee.read`. |
| Conta apenas de RH com o módulo ou a seção desligados, ou sem a permissão da ação | O servidor recusa a operação. A manutenção de setores e a criação de usuários são exclusivas do Admin. |
| Solicitante com Logística ativa e `request.create` | Busca de passageiros da empresa e de contas elegíveis para receber materiais. Cada seletor devolve apenas o identificador e o rótulo de exibição. |
| Sessão de Superadmin | O diretório exige uma sessão da empresa. A sessão de plataforma atua em F06. |

Os caminhos abaixo são relativos a `/api/v1`. A sessão interna verificada determina a empresa. Os comandos exigem origem e host autorizados, `x-sgi-context` e uma `Idempotency-Key` UUID por intenção. Alterações de registro exigem a última revisão observada. Escritas respondem com `data.id` e `data.revision`. Leituras e falhas são privadas. As listas aceitam `q`, `cursor` e `limit`. A paginação aplica o escopo antes da busca e vincula o cursor à sessão e à consulta. [Rotas e validação HTTP](../lib/directory/http.ts) · [Schemas Zod](../lib/directory/contracts.ts)

| Recurso | Operações | Comportamento |
| --- | --- | --- |
| `/directory/access` | GET | Disponibilidade das ações de Admin, leitura e gravação de colaborador para compor o menu. Cada comando revalida o acesso. |
| `/units`, `/units/{id}` | GET e POST na coleção, GET e PATCH no item | `name`, `kind`, `city`. Somente filial nova da empresa com matriz. Nome e município da filial podem mudar. A edição preserva o tipo e o município é validado pelo código IBGE ativo. Empresa legada em conciliação precisa ter sua matriz confirmada antes da primeira filial. |
| `/departments`, `/departments/{id}/deactivations` | GET e POST na coleção, POST de desativação | Criação com `name`, desativação com `revision`. Histórico de atribuições preservado. No Financeiro, a interface mantém a ação desabilitada e apresenta o motivo junto ao botão. |
| `/employees`, `/employees/{id}` | GET e POST na coleção, GET e PATCH no item | `full_name`, `unit_id`, `department_id`, `corporate_email`. Endereço válido obrigatório no Financeiro. A pessoa, a conta e a verificação de destino têm ciclos independentes. |
| `/selectors/{kind}` | GET | `municipalities` apresenta `{code,name,uf}` e aceita `uf`. `units` e `departments` atendem ao formulário. `employees` devolve `{employee_id,label}` para passageiros; `accounts`, `{recipient_account_id,label}` para destinatários elegíveis. Os dois últimos exigem Logística e `request.create`. |

O SQL confere acesso, referências, revisão e elegibilidade dentro da transação que grava cadastro, auditoria e recibo. Uma repetição da mesma intenção revalida o acesso. A mesma chave com outra entrada e a revisão antiga produzem conflitos próprios. Os registros anteriores do primeiro provisionamento continuam legíveis, inclusive sem setor. A atualização cadastral comum exige os campos previstos. [Migration do diretório](../supabase/migrations/20261220203001_employee_directory.sql) · [Projeção do setor](../supabase/migrations/20261220203007_employee_directory_projection.sql) · [Guarda de matriz](../supabase/migrations/20261220203512_branch_headquarters_guard.sql)

A ficha pede `GET /employees/{id}?view=employment`. O campo `department_active` distingue setor ativo, inativo e cadastro ainda sem setor. Um vínculo histórico acompanha a pessoa durante a edição de outros dados. Para quem pode editar, `lead_impact` indica se uma transferência retiraria a titularidade do Gestor Geral. Na consulta apenas para leitura, o campo vale `null`. A edição de unidade envia `expected_lead` com a expectativa exibida. Uma mudança entre a leitura e a gravação devolve `409 LEAD_CONFLICT`. Reabrir a ficha antes de confirmar. O recibo `lead_vacated` acompanha a mesma intenção no replay. [Projeção e conferência transacional](../supabase/migrations/20261220230937_directory_employment_impact.sql)

## Contratos para as próximas SPECs

- **06 · Contas.** `employee_id` é estável na empresa. A situação de conta é informativa no cadastro. Só a ação administrativa separada de conta pode iniciar o provisionamento.
- **07 · Grupos e titularidade.** A base privada verifica grupos, vínculos e concessões. A transferência do titular da matriz encerra somente sua associação exclusiva e audita a vacância. Os ensaios usam vínculos sintéticos no emulador. A edição de grupos e a designação do sucessor pertencem à SPEC 07.
- **12 · Solicitação.** Consumir o identificador do passageiro ou da conta destinatária conforme a finalidade. Revalidar no commit da solicitação.
- **25/26 · Destino e entrega.** `sgi.directory_finance_recipients` filtra empresa ativa, setor protegido e conta elegível na própria empresa. `sgi.directory_verified_destinations` também exige confirmação do destino. A chave individual inclui empresa, pessoa, conta, `corporate_email_revision` e `finance_eligibility_revision`. Alterar o endereço invalida a confirmação. Sair e voltar ao Financeiro invalida a autorização do período anterior. Cada consumidor deverá conferir essas referências no desafio, tentativa de envio e abertura excepcional. Outra pessoa que use a mesma caixa mantém suas revisões. A alteração de cadastro não gera remessa ou redistribuição histórica.

## Evidência e reprodução

| Critério | Verificação do recorte no SGI |
| --- | --- |
| A05 | Pessoa criada sem conta, convite ou provisionamento. O seletor de viagem aceita a pessoa e o de materiais aceita somente contas elegíveis. O pedido completo e a posterior concessão de conta têm aceite nas SPECs 12 e 06. |
| A24 | Duas filiais com códigos oficiais, edição com revisão, uma só matriz e recusa de outra matriz ou município inexistente. O ensaio da plataforma confirma uma linha para a empresa com três unidades. |
| A25 | Leitura e gravação recusam referências de outra empresa. A FK de unidade e setor inclui `org_id`. A administração de contas e grupos em empresas distintas tem aceite adicional nas SPECs 06 e 07. |
| A27 | Endereço obrigatório no Financeiro, pessoa sem conta fora da projeção, troca de endereço e de setor por titular, inclusive compartilhando caixa. As confirmações por OTP, relatórios enviados e downloads reais dependem das SPECs 25/26. |
| A35 e gestão de setores | Sete setores provisionados uma vez. Exercitados o cadastro pelo Admin sem RH, as duas permissões individuais, a revogação, a proteção do Financeiro, a preservação de inativos, o replay e a recusa da criação de usuário pelo RH. |
| TRD § 8.4 | Duas conexões PostgreSQL reproduzem a disputa entre atribuição e desativação de setor e as duas ordens entre designação de titular e transferência para filial. |

[Suíte SQL com rollback](../supabase/tests/employee_directory.sql) · [Concorrência em banco descartável](../supabase/tests/concurrency/employee_directory.sql) · [Percurso autenticado em Chromium](../scripts/directory-check.ts)

Em 20/12/2026 passaram lint, TypeScript, formatação, build de produção, 178 testes no Vitest (92,08% de cobertura de ramos), 17 testes Deno e 12 testes Playwright. As oito suítes do banco e os testes de concorrência passaram no emulador. Em uma instalação PostgreSQL 17.6 descartável, as 19 migrations partiram de um banco vazio. A suíte do diretório passou e seu rollback deixou zero empresas de ensaio e preservou os 5.571 municípios.

Com Node 24 e o emulador preparado conforme o [runbook de autenticação](autenticacao.md), execute `npm run test:db`. Para o percurso visual, sirva o build local em `127.0.0.1:3185` com `SGI_APP_ORIGIN` igual à origem e execute `node scripts/directory-check.ts`. O roteiro exige Auth e Mailpit locais e usa apenas contas de ensaio. O ensaio salva em `artifacts/directory`. Acrescentar `--evidence` grava as [capturas desktop e celular](evidencias/colaboradores/). O mesmo build pode ser usado com o ambiente de desenvolvimento seguindo o runbook, sem publicar na Vercel.

### Interface e verificações em 20/12/2026

O Chromium percorreu 390, 767, 768, 1.024, 1.199, 1.200 e 1.360 px. Onze estados têm capturas nos dois tamanhos de referência. O ensaio autenticado incluiu validação de campos, edição de filial e colaborador, filtro sem resultado, desativação e cancelamento por teclado, foco, alvos de toque, hover, largura da página e axe. O RH recebeu 403 ao tentar gerir setores e criar conta. Desligar RH conservou a resposta 200 do Admin. Para evitar que o tamanho do conteúdo ou a ordem dos registros masque problemas, o ensaio rola até os alvos antes de medi-los. A locução por leitor de tela e o teclado em aparelho físico permanecem sem evidência manual.

| Estado | Desktop | Celular | Referência |
| --- | --- | --- | --- |
| Filial | [Formulário](evidencias/colaboradores/adicionar-filial-1360.png) | [Formulário](evidencias/colaboradores/adicionar-filial-390.png) | Figma 09.01, formulário de filial |
| Pessoa pelo RH | [Formulário](evidencias/colaboradores/cadastrar-colaborador-rh-1360.png) | [Formulário](evidencias/colaboradores/cadastrar-colaborador-rh-390.png) | Figma 08.01, com o e-mail exigido em A35 |
| Pessoa pelo Admin | [Formulário](evidencias/colaboradores/novo-colaborador-admin-1360.png) | [Formulário](evidencias/colaboradores/novo-colaborador-admin-390.png) | Figma 13.03, painel Acesso separado |
| Setores | [Lista](evidencias/colaboradores/setores-1360.png) | [Lista](evidencias/colaboradores/setores-390.png) | Padrão da Biblioteca SGI validado por Marconi, com motivo visível ao lado de Desativar no Financeiro |
| Desativação | [Confirmação](evidencias/colaboradores/desativar-setor-1360.png) | [Confirmação](evidencias/colaboradores/desativar-setor-390.png) | Diálogo com foco inicial em Cancelar e histórico preservado |

O reteste do setor histórico com Chromium autenticado no emulador percorreu a criação da pessoa, a desativação do setor, a abertura da ficha e a edição apenas do nome. O seletor de novos vínculos omitiu o setor inativo. O aviso “Inativo · vínculo histórico” tem linha própria e descrição acessível associada ao campo. O percurso completo conferiu a correção do e-mail no blur e na troca de setor, além das ações do Admin com RH desligado e dos limites do perfil RH. O modo `node scripts/directory-check.ts --historical` concentra a medição visual na ficha e na edição mantendo a mesma jornada autenticada. As duas telas passaram no axe em 390 × 844 e 1.360 × 900. A largura e os alvos foram verificados também em 767, 768, 1.024, 1.199 e 1.200 px.

| Estado com setor inativo | Desktop | Celular emulado |
| --- | --- | --- |
| Ficha do colaborador | [Ficha](evidencias/colaboradores/setor-historico-ficha-1360.png) | [Ficha](evidencias/colaboradores/setor-historico-ficha-390.png) |
| Edição com aviso junto ao campo | [Formulário](evidencias/colaboradores/setor-historico-edicao-1360.png) | [Formulário](evidencias/colaboradores/setor-historico-edicao-390.png) |

## Desenvolvimento hospedado e recuperação

O MCP pessoal confirmou o projeto `sgi-dev` de referência `voiwimgnyneiakdcksot`. A CLI global respondeu 403 ao consultar o histórico remoto. A simulação pelo MCP executou o DDL em transação revertida antes da aplicação versionada. A conferência pós-aplicação verifica o SQL gravado, o histórico, as projeções, RLS, ausência de concessões automáticas e permissão de execução do broker. O histórico ficou com 19 versões e o dry-run local terminou sem pendências. Os digests dos três arquivos coincidem com os do histórico hospedado. Havia zero vínculos e zero concessões automáticas no `sgi-dev` após a aplicação. O front local contra esse projeto respondeu 401 em cinco leituras sem sessão válida e na tentativa de criação anônima, com cache privado. O acesso direto à página redirecionou para `/login`. `npm run check:dev` confirmou Auth e oito schemas internos indisponíveis pela Data API. As jornadas autenticadas foram exercitadas no emulador. A publicação web em Vercel Preview fica para a integração autorizada. Não houve nova Edge Function, configuração de e-mail ou job.

Em falha anterior ao commit, repetir a intenção com a mesma chave. Para conflito de revisão, recuperar o registro atual e reconfirmar a alteração. Se surgir uma incompatibilidade de schema após publicação no `sgi-dev`, recolher o uso das novas rotas no front local e aplicar uma migration corretiva ensaiada no emulador. Preservar empresas, pessoas, histórico e recibos.
