# SGI — Plano de implementação

**14/12/2026 · Stage 0 — Foundation · Base local e sgi-dev validados, Preview da develop pendente**

A primeira versão substitui o aplicativo da AGF no Bubble. O [PRD](./docs/PRD.md) define os resultados, o [TRD](./docs/TRD.md) descreve os contratos e o [índice](./docs/specs/SPEC_INDEX.md#fluxos) liga as 30 especificações aos 60 cenários de aceite. Uma tarefa marcada registra o que foi verificado. A existência de uma especificação não comprova sua implementação.

## Como entregar uma alteração

1. Criar uma branch curta a partir de `develop` com prefixo `feature/`, `fix/`, `hotfix/`, `refactor/` ou `docs/`. Identificar a especificação, permissões, dados e riscos afetados.
2. Implementar e testar na própria branch. Rodar formatação, lint, tipos, testes, build e verificações de integração e navegação aplicáveis. Usar dados sintéticos, destinatários controlados e Supabase local para testes destrutivos.
3. Abrir PR para `develop`. Exigir revisão e verificações do GitHub Actions. Depois do merge, testar a versão integrada na Vercel Preview com `sgi-dev`. Registrar SHA, URL, cenários, resultados e aprovação. Se a nuvem estiver indisponível, a promoção fica pendente.
4. Abrir PR de `develop` para `main` somente com a versão validada. Uma alteração posterior exige nova validação. Reservar a promoção para produção a Marconi Vital, com autorização explícita. Criar `sgi-prod` somente ao preparar a publicação. Não há outro projeto Supabase para homologação.

Revisar o [registro de decisões](./architecture-decisions.md), guardar as evidências e atualizar a etapa em [AGENTS.md](./AGENTS.md) ao concluir cada etapa.

## Stage 0 — Fundação

**Objetivo** — estabelecer a base local do SGI e verificar a viabilidade das decisões técnicas antes de tratar dados de usuários. Seguir a [SPEC 01](./docs/specs/SPEC_01_Isolamento.md) e o guia local de configuração `your-turn.md`.

- [x] Inicializar App Router, React, TypeScript estrito e Zod. Fixar versões após instalação limpa e build em Node 24.
- [x] Configurar o tema da Biblioteca SGI 0.3, as duas fontes locais, Tailwind CSS e componentes shadcn/ui.
- [x] Padronizar Codex e Cursor, ESLint, Prettier, EditorConfig, Husky, lint-staged e GitHub Actions.
- [x] Preparar Vitest, Testing Library, Playwright, cobertura de ramos e testes Deno e SQL. Exigir 85% de ramos nas regras de domínio.
- [x] Validar a configuração do Supabase sem credenciais reais. Provar políticas de acesso, chaves compostas, revogação e isolamento entre duas empresas em banco descartável.
- [x] Executar a prova local de PDF e XLSX em Deno com 100, 500, 1.000, 5.000 e 10.000 linhas. Testar concorrência, falha parcial e retomada. Verificar que os dois arquivos preservam os centavos.
- [x] Validar os contratos de sessão, negativas, revogação imediata, conflito de revisão, idempotência, auditoria e transação de negócio e outbox em um modelo reduzido com rollback no [PostgreSQL local](./supabase/tests/isolation.sql).
- [x] Exercitar reserva, expiração e arquivamento na [fila](./supabase/tests/jobs.sql). Gerar os dois arquivos no runtime local, persistir no Storage privado, repetir somente o XLSX após falha e conferir as leituras. Ver [resultados e limites](./docs/relatorios.md).
- [ ] Repetir A24–A26 e A29 com o modelo operacional, permissões reais por unidade, anexos privados e duas sessões concorrentes conforme os módulos forem integrados.
- [x] Vincular somente `sgi-dev`, aplicar as duas migrations da fundação e verificar Auth, Data API, extensões e Storage privado.
- [x] Conferir a identidade do GitHub e testar a [trava local](./README.md#proteção-das-branches) para `main` e `develop`, incluindo exclusões, envios forçados, múltiplos destinos e troca de branch.
- [ ] Ativar as proteções remotas de `main` e `develop` e restringir o ambiente de CI `sgi-dev` à `develop` em um plano elegível. Em 14/12/2026, o GitHub recusou a configuração de proteção do repositório privado no plano atual.
- [ ] Configurar a origem exata da Preview, isolar destinatários e credenciais, integrar por PR e validar o SHA da `develop` em nuvem.
- [ ] Repetir a prova de relatórios no runtime hospedado com fila, gravação privada, leituras concorrentes, retomada e verificação dos arquivos. Registrar CPU, memória, limites e tempo até ambos ficarem disponíveis. Repetir no plano pago na etapa 5.

### Supabase de desenvolvimento

Em 14/12/2026, o projeto pessoal existente **SGI** foi vinculado como `sgi-dev` no plano Free, região `us-west-2`, PostgreSQL 17.12. A referência do projeto está na configuração local ignorada pelo Git. O ID do emulador continua `new-sgi`. Não há projeto de produção.

| Área | Evidência verificada |
| --- | --- |
| Auth | Cadastro público, telefone e acesso anônimo desativados. E-mail com confirmação e reautenticação para troca de senha. Mínimo de 8 caracteres com letra e número. JWT válido por 600 s. OTP de 6 dígitos válido por 600 s. Reenvio após 60 s. Origem local `http://127.0.0.1:3107` e retorno alternativo `http://localhost:3107` até definir a Preview. |
| PostgreSQL | Versões `20261214132004` e `20261214132133` iguais nos dois históricos. Nova simulação sem pendências. Schema `sgi` e função de trigger privados. Queues 1.5.1, Cron 1.6.4, pg_net 0.20.4 e Vault 0.3.2. Lint do schema e diagnósticos de segurança e desempenho sem alertas. |
| Data API | Somente `public` exposto. Após recarregar a configuração, [o teste com chave publicável](./README.md#verificar-o-supabase-de-desenvolvimento) recebeu `PGRST106` em `sgi`, `net`, `pgmq`, `cron`, `vault`, `auth`, `storage` e `graphql_public`. Manter `net` privado e os papéis de cliente sem login direto devido às [permissões próprias do pg_net](https://supabase.com/docs/guides/database/extensions/pg_net#permissions). |
| Storage | RLS ativo em buckets e objetos. Quatro buckets privados sem políticas de liberação. `sgi-staging` e `sgi-documents` limitam PDF, JPEG e PNG a 10.000.000 bytes por arquivo. `sgi-reports` aceita PDF e XLSX. `sgi-import-evidence` aceita CSV. Teto de 25 MiB para os ensaios de desenvolvimento. |

No emulador descartável, uma conta sintética verificada conseguiu entrar e o cadastro público foi recusado. O Storage aceitou 10.000.000 bytes e recusou 10.000.001, tipo indevido, escrita anônima e leitura pública. As três suítes SQL passaram. No projeto hospedado, as conferências de acesso foram de leitura, sem criar contas, arquivos, filas ou agendamentos. A inspeção do conteúdo dos anexos, o OTP administrativo do SGI, as Edge Functions hospedadas e os envios pela Brevo permanecem nas etapas próprias.

### Contrato da prova de relatórios e entregas

O servidor grava a versão imutável, a obrigação de entrega e o evento na mesma transação. Uma fila transporta identificadores persistidos. O processamento começa após o commit. O Cron recupera pendências e agenda lembretes. Supabase Edge Functions em Deno coordenam os trabalhos, geram PDF e XLSX em tarefas independentes e reutilizam o par de cada versão no Storage privado. Não usar um worker Node.js para relatórios, envio de e-mails ou coordenação de avisos.

A cada tentativa, revalidar a empresa, a versão, o acesso, o setor e o e-mail corporativo verificado. Enviar os dois arquivos juntos pela [API transacional da Brevo](https://developers.brevo.com/reference/send-transac-email) por HTTPS. Conciliar retornos incertos antes de repetir. O SMTP da Brevo fica com o Supabase Auth. Códigos gerenciados pelo SGI seguem pela API com prioridade e validade própria.

**Saída** — a instalação limpa deve ser reproduzível. Registrar o comportamento local e os resultados em nuvem separadamente. A meta da versão de 10.000 linhas é p95 de até 120 s da confirmação à disponibilidade de ambos os arquivos, incluindo espera e persistência. O ensaio sintético em Deno mede apenas uma parte desse tempo. Se o formato ultrapassar CPU ou memória, testar processamento incremental e validar a alternativa com Marconi antes de mudar a arquitetura.

## Stage 1 — Identidade e acesso

[SGI · Acesso](./docs/specs/SPEC_02_Autenticacao.md) · [TRD § 7](./docs/TRD.md#sgi-7) · F04, RN01, RN11, RN12

- [ ] Implementar `identities`, `accounts`, `sessions`, `auth_challenges` e `platform_principals`. Vincular a sessão verificada a uma conta e uma única geração da empresa. Isolar a entrada global.
- [ ] Implementar ativação de vínculo, login interno com código da empresa, e-mail e senha, recuperação e encerramento. Manter uma senha por identidade. Impedir enumeração e cadastro público.
- [ ] Exigir OTP administrativo de seis dígitos por e-mail, validade de 10 minutos, até cinco tentativas e reenvio após 60 segundos. Invalidar o anterior. Proteger os endpoints antes da sessão, validar origem e aplicar limites.
- [ ] Revogar por suspensão, redefinição, inatividade de 30 minutos e duração absoluta de 12 horas. A renovação automática do provedor não conta como atividade humana.

**Saída** — demonstrar A29, A30, A55 e A56, inclusive com sessões simultâneas em duas empresas, respostas privadas sem cache e negação por acesso direto.

## Stage 2 — Cadastros, permissões e operações comuns

- [ ] [03](./docs/specs/SPEC_03_Empresas.md) e [04](./docs/specs/SPEC_04_Modulos.md) · Provisionar `companies`, `units`, `capabilities`, `activations` e `provisioning` uma só vez. Bloquear desativação com pendência ou dependência. Não conceder acesso operacional ao Superadmin.
- [ ] [05](./docs/specs/SPEC_05_Colaboradores.md) e [06](./docs/specs/SPEC_06_Contas.md) · Criar `departments`, `employees` e `account_identity_changes`. Garantir colaborador sem conta e uma conta por colaborador. Isolar a troca de login.
  - Em 20/12/2026, o diretório da SPEC 05 passou no emulador com Admin e RH, e as migrations foram aplicadas ao `sgi-dev`. Os percursos de contas, viagens e entregas têm aceite nas SPECs seguintes. [Contratos e evidências dos cadastros](./docs/colaboradores.md)
  - Na SPEC 06, a gestão de contas e as duas modalidades de troca de login passaram no emulador com Auth e Mailpit. O ensaio confirmou a revogação das sessões da conta alterada em A e uma gravação com a sessão original de B. A validação da Preview da `develop` com `sgi-dev`, Brevo e caixa controlada tem registro separado. [Contratos, evidências e recuperação de contas](./docs/contas.md)
- [ ] [07](./docs/specs/SPEC_07_Permissoes.md) · Aplicar `groups`, `memberships`, `permissions`, `grants` e `authority_assignments` por operação e unidade. Preservar último Admin e vacância permitida na matriz.
  - Em 20/12/2026, grupos, concessões por ação e unidade, Admin protegido e titularidade da matriz passaram no banco local, incluindo as disputas em duas conexões. Cinco migrations foram aplicadas ao projeto pessoal `sgi-dev`. A execução de manutenção e verba e a entrega efetiva de avisos têm aceite nos seus módulos. [Contratos e evidências da SPEC 07](./docs/permissoes.md)
- [ ] [08](./docs/specs/SPEC_08_Cadastros.md) · Carregar sete setores, nove tipos, sete modalidades e municípios do IBGE. Garantir identidade estável e vigência em `clients`, `projects`, `municipalities` e `vehicle_catalog_entries`.
  - A implementação da 08 entrega clientes, projetos, marca de primeiro uso, publicação do lote nacional e catálogos independentes por empresa. SQL local em duas conexões e navegação autenticada A/B comprovaram os contratos de A38/A39. Vínculos reais de Frota, Logística e Rateio serão validados nos respectivos módulos. [Contratos e verificação](./docs/cadastros.md)
- [ ] [09](./docs/specs/SPEC_09_Arquivos.md) · Proteger `files`, `storage_usage` e objetos privados. Validar conteúdo e assinatura, armazenamento temporário privado, limite de 10 MB, autorização a cada abertura e alerta de capacidade sem revelar conteúdo.
  - A decisão de 21/12/2026 substituiu o antivírus externo pela validação técnica no worker do SGI. A SPEC 11 integra o pai veicular e versiona os originais. [Contratos e evidências](./docs/arquivos.md)
- [ ] Criar contratos Zod por operação, migrations versionadas, projeções e funções SQL de privilégio mínimo. Persistir `audit_events` e `command_receipts`. Verificar RLS, FKs compostas e concorrência em banco real isolado.

**Saída** — executar A05–A08, A24–A39, A54 e A60 nas partes aplicáveis, inclusive negativas de permissão, ID de outra empresa, suspensão e repetição de comandos.

## Stage 3 — Interface compartilhada

[10 · Interface](./docs/specs/SPEC_10_Interface.md) · [Biblioteca SGI 0.3](./docs/TRD.md#sgi-18) · [Índice de telas](./docs/TRD.md#sgi-16-3)

- [x] Aplicar os 67 tokens e oito estilos de texto em autenticação, menu, painel de ações, tabelas, cartões, filtros, seletores, upload, diálogos e estados de espera, falha e sucesso.
- [x] Conferir todos os fluxos em pt-BR, em 390 × 844 e 1.360 × 900, incluindo os limites 767, 768, 1.199 e 1.200 px. Testar zoom, contraste, teclado, foco, leitor de tela, toque de 44 px e redução de movimento.
- [x] Priorizar a experiência do solicitante. Preservar filtros e edição recuperável, impedir duplicação de ações, limpar dados protegidos ao revogar uma sessão. Diferenciar zero de ausência.

**Saída** — comparar as telas às referências aprovadas no Figma. Registrar adaptações e demonstrar uso com as fontes locais e sem atalhos de protótipo.

A [matriz da SPEC 10](./docs/evidencias/interface/README.md) registra os percursos implementados, as comparações desktop/celular, a revogação entre sessões e os testes com Orca e teclado iOS. As integrações de viagem, veículo e verba seguem a sequência 11 → 12 → 13 e 15→16.

## Stage 4 — Funcionalidades da v1

As seis entregas são obrigatórias. Desenvolver na ordem de dependências do [índice](./docs/specs/SPEC_INDEX.md#fluxos). Esta etapa reúne os critérios de conclusão de cada funcionalidade, inclusive as que começam nas etapas anteriores.

- [ ] **[F01](./docs/PRD.md#f01) · Logística, revisão, protocolos e prestação de contas.** [12](./docs/specs/SPEC_12_Solicitacoes.md), [13](./docs/specs/SPEC_13_Transportes.md), [14](./docs/specs/SPEC_14_Protocolos.md), [15](./docs/specs/SPEC_15_Verbas.md) e [16](./docs/specs/SPEC_16_Prestacoes.md). Testar correção, criação direta, substituição de transporte por etapa, um protocolo, recebimento exclusivo, complemento e prestação pelo uso real. RN02–RN05.
- [ ] **[F02](./docs/PRD.md#f02) · Manutenção veicular e hodômetro.** [11](./docs/specs/SPEC_11_Frota.md), [17](./docs/specs/SPEC_17_Hodometro.md), [18](./docs/specs/SPEC_18_Planos.md), [19](./docs/specs/SPEC_19_Manutencoes.md) e [20](./docs/specs/SPEC_20_Exclusoes_Auditoria.md). Verificar transferência, preventiva por data ou km, corretiva sem km com aceite, leitura manual, auditoria, exclusão lógica e vacância. RN05–RN07, RN10, RN14.
  - SPEC 11 · Cadastro, transferência, vigências, documentos versionados e aviso ao titular pela unidade do autor. O [contrato para a logística](docs/frota.md) prepara a seleção do veículo ativo pelas SPECs 12/13. A [matriz de aceite](docs/evidencias/frota/aceite.md) distingue o ensaio local, a integração Dev e o smoke do merge.
  - SPEC 16 · Prestação vigente por beneficiário, correção de uso e registro da devolução externa. [Contrato](docs/prestacoes.md) · [Matriz por ambiente](docs/evidencias/prestacoes/aceite.md)
  - SPEC 15 · Decisão por beneficiário, complemento e avisos financeiros na viagem de Pessoas. [Contrato](docs/verbas.md) · [Aceite por ambiente](docs/evidencias/verbas/aceite.md)
  - SPEC 13 · A atribuição da matriz alimenta a substituição por etapa, os km por veículo/projeto/dia e o término civil da viagem. [Contrato](docs/transportes.md) · [Evidências por ambiente](docs/evidencias/transportes/aceite.md)
  - SPEC 12 · Solicitação e revisão de viagens de Pessoas com veículo da empresa. A aprovação deixa a atribuição inicial para a SPEC 13 e a verba por beneficiário em avaliação para a SPEC 15. A SPEC 14 reúne Materiais, protocolos, recebimento e respectivos avisos. [Contrato](docs/solicitacoes.md) · [Evidências e limites de aceite](docs/evidencias/solicitacoes/aceite.md)
- [ ] **[F03](./docs/PRD.md#f03) · Rateio e relatórios.** [21](./docs/specs/SPEC_21_Competencias.md), [22](./docs/specs/SPEC_22_Combustivel.md), [23](./docs/specs/SPEC_23_Rateio.md), [24](./docs/specs/SPEC_24_Revisoes.md), [25](./docs/specs/SPEC_25_Destino_Corporativo.md), [26](./docs/specs/SPEC_26_Entregas.md) e [27](./docs/specs/SPEC_27_Notificacoes.md). Conciliar centavos, reimportação e versões sobrepostas. Comprovar distribuição privada, OTP do destino, reenvio seguro e lembretes às 08h de São Paulo. Só usar link de 168 h por excesso de tamanho após compactação sem perda. RN04, RN08, RN11.
- [ ] **[F04](./docs/PRD.md#f04) · Permissões e centralização na matriz.** Integrar SPECs 01, 02, 05–10 e 20. Validar a matriz por ação, grupo e escopo em todos os fluxos, incluindo usuário em duas empresas, Admin sem poderes operacionais implícitos e passageiro sem acesso por esse vínculo. RN01, RN05, RN11–RN14.
- [ ] **[F05](./docs/PRD.md#f05) · Migração de dados e arquivos.** Implementar a ferramenta de ensaio da [28](./docs/specs/SPEC_28_Migracao.md) com entradas fictícias, manifesto, mapeamentos por empresa e unidade, leitura dos fechamentos históricos, pedidos em aberto, anexos e conciliação. Não executar a migração real nesta etapa. RN09.
- [ ] **[F06](./docs/PRD.md#f06) · Administração global.** Integrar SPECs 03, 04, 09 e 27. Confirmar provisionamento único, dependências, estado de suspensão, impossibilidade de exclusão e acesso apenas a métricas agregadas nos patamares 70%, 85% e 95%. RN11–RN13.

**Saída** — registrar evidências das seis entregas e negativas de acesso. Manter as condições de ensaio e transição sem aceite até haver medição. Gestão completa de projetos e RH, almoxarifado e chatbot ficam para expansões posteriores.

## Stage 5 — Homologação, segurança e recuperação

[28 · Migração](./docs/specs/SPEC_28_Migracao.md) · [29 · Operação](./docs/specs/SPEC_29_Operacao.md) · [Dez suítes](./docs/TRD.md#sgi-13-2) · [Matriz A01–A60](./docs/specs/SPEC_INDEX.md#cenarios)

- [ ] Automatizar e executar A01–A60, complementando com provas operacionais. Validar APIs diretas, RLS, escopos, subidas de privilégio, CSRF, XSS, controle de carga, replays e expiração em downloads parciais.
- [ ] Para o piloto com usuários reais, preparar o projeto `sgi-dev` em fase controlada, isolado de testes destrutivos, com credenciais próprias e destinatários autorizados. Contratar somente nesse marco Vercel Pro, Supabase Pro com PITR e Brevo transacional pago. Priorizar São Paulo.
- [ ] Medir com 100 usuários simultâneos, duas empresas ou mais, 100 mil solicitações e 10 mil veículos. Alvos de p95 de 400 ms para leitura, 800 ms para escrita e 60 s para prévia de 10 mil linhas de combustível. Medir LCP p75 de 2,5 s, relatórios em 120 s e disponibilidade mensal de 99,5%. A estimativa inicial de até 80 usuários não reduz a carga de ensaio.
- [ ] Validar política de retenção, minimização da telemetria, alertas Sentry e Better Stack, backups diários dos arquivos e restauração trimestral. Demonstrar RTO/RPO do banco em 4 h/15 min e dos arquivos em 8 h/24 h, incluindo restauração conjunta.
- [ ] Após disponibilização dos dados, obter amostra anonimizada do CSV, concluir o guia SGI-Bubble-Migration-Guide.md e executar dois ensaios completos cronometrados com repetição e uma reversão medida. Desativar envios reais nos ensaios.

**Saída** — aprovação dos critérios do [TRD § 14](./docs/TRD.md#sgi-14-1), conciliação de 100% do acervo em escopo, nenhuma divergência financeira e nenhuma falha obrigatória pendente.

## Stage 6 — Entrada em produção

[30 · Transição](./docs/specs/SPEC_30_Transicao.md) · A58, A59 · responsável pela liberação e reversão — Marconi Vital.

- [ ] Criar `sgi-prod` independente apenas na preparação da publicação. Revisar migrations e segredos de produção, URLs de retorno, remetentes, domínio, DNS, TLS, região, PITR, backups e observabilidade.
- [ ] Validar o SHA aprovado em nuvem, confirmar o plano de retorno e definir janela fora do expediente com 30% de margem sobre a soma do ensaio mais lento e da reversão medida.
- [ ] Após autorização específica, congelar escritas, reconciliar dados e objetos e promover a versão aprovada. Executar smoke tests de acesso, isolamento, relatórios e monitoramento. Manter o Bubble em leitura após o corte.
- [ ] Registrar resultado e responsáveis, comunicar a liberação pelo processo aprovado e acompanhar incidentes e gatilhos de reversão.

**Saída** — dados conciliados, produção monitorada, smoke tests aprovados e reversão documentada. A inicialização não autoriza publicação, contratação, migração ou alteração de DNS.
