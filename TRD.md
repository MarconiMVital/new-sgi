# SGI — Technical Requirements Document

**Versão 0.4** · SGI v1 · PRD, revisão técnica e Design System · 2026-12-13

[Revisão da fundação · 14/12/2026](./architecture-decisions.md#fundacao-sgi) · Prevalecem as decisões de ambientes, processamento assíncrono e entrega aprovadas nesta revisão.

[Business PRD](./PRD.md) · [Especificações e critérios por fluxo](./SPEC_INDEX.md) · [Figma](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-36662)

| Sistema | Aplicação | Validação e entrega |
| --- | --- | --- |
| [§ 1 · Resumo e decisões](#sgi-1) | [§ 7 · Autenticação](#sgi-7) | [§ 13 · Testes de aceitação](#sgi-13) |
| [§ 2 · Arquitetura do sistema](#sgi-2) | [§ 8 · Especificações das funcionalidades](#sgi-8) | [§ 14 · Release e migração](#sgi-14) |
| [§ 3 · Stack e infraestrutura](#sgi-3) | [§ 9 · Integrações](#sgi-9) | [§ 15 · Riscos técnicos](#sgi-15) |
| [§ 4 · Modelos de dados](#sgi-4) | [§ 10 · Metas de serviço](#sgi-10) | [§ 16 · Regras e índice do Figma](#sgi-16) |
| [§ 5 · Contratos de API](#sgi-5) | [§ 11 · Notificações](#sgi-11) | [§ 17 · Decisões e verificações](#sgi-17) |
| [§ 6 · Permissões](#sgi-6) | [§ 12 · Arquivos e mídia](#sgi-12) | [§ 18 · Design System](#sgi-18) |

## § 1 — Executive Technical Summary

→ Cross-reference: Business PRD § 1 — Visão geral / § 2 — Funcionalidades centrais / § 7 — Requisitos não funcionais e aceitação / § 8 — Stack tecnológica <a name="sgi-1"></a>

O SGI é uma aplicação web responsiva que substituirá o aplicativo da AGF no Bubble. O domínio próprio será configurado na preparação para produção. Cada empresa tem suas próprias unidades, pessoas, veículos, funcionalidades ativas, arquivos, permissões e registros operacionais. A matriz e as filiais pertencem ao mesmo tenant.

O SGI separa a identidade de login das contas de cada empresa e dos cadastros de colaboradores. O Gestor Geral de Frotas e Logística da matriz decide a logística. O Financeiro decide as verbas individuais e registra o valor efetivamente utilizado. O Rateio distribui os custos por projeto em prévias editáveis e preserva cada versão confirmada. O servidor verifica o escopo da sessão em cada operação, inclusive na entrega de arquivos.

A futura migração para uma única empresa abrange 100% dos registros e arquivos do Bubble em escopo, inclusive operações em aberto e fechamentos anteriores. Todas as telas devem funcionar em celulares. As notificações operacionais usam a API HTTPS da Brevo e o aplicativo conforme o evento. Os critérios de validação de capacidade e recuperação constam na § 10.

| Campo | Valor |
| --- | --- |
| Nome do produto | SGI |
| Plataforma principal | Web responsiva para desktop e mobile |
| Arquitetura do sistema | Aplicação multiempresa com módulos funcionais compartilhados e dados isolados por empresa. Propõe-se um modular monolith com execução serverless e jobs em fila. |
| Linguagens principais | TypeScript em strict mode e SQL para PostgreSQL. |
| Database engine | Supabase PostgreSQL |
| Auth provider | Supabase Auth |
| Hosting / cloud | Vercel com domínio próprio somente na produção, Supabase Storage e Brevo (API e SMTP do Auth). Planos e marcos na § 2.3. |
| Escopo de compliance | Política central de retenção por categoria aprovada (§ 4.8). Validar as obrigações específicas, prazos aplicáveis e locais autorizados antes de tratar dados reais. |
| Meta de uptime da v1 | ≥ 99,5% por mês civil (§ 10.1) |
| Referência do release | [PRD v0.4](./PRD.md) de 13/12/2026, consolidado após 13 rodadas e 19 respostas complementares. Escopo único de v1. |
| Versão do TRD | 0.4 — 2026-12-13 |
| Responsável técnico e autoridade de release | Marconi Vital decide sobre desenvolvimento, arquitetura, infraestrutura, migração, deploy, entrada em produção e rollback. |

<a name="sgi-1-1"></a>

### 1.1 — Fontes e convenções de leitura

| Fonte | Uso e limites |
| --- | --- |
| [Business PRD v0.4](./PRD.md) | Define F01–F06, RN01–RN14 e os 60 cenários A01–A60. Consultar a § 13.3 para evidências técnicas e a § 16.1 para a ligação entre regra e cenário. |
| [Mapa de fluxos do Figma](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-36662) e [mapa de permissões](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-36620) | Documentam o primeiro acesso, os campos e os estados de interação de cada tela. Ver §§ 16 e 18. Os exemplos e as identidades de demonstração do protótipo são fixtures. |
| Inventário da AGF e guia de migração | A § 8.5 registra as referências do inventário. Revalidar o pacote `agf-files/agf-codex` quando disponível e produzir `SGI-Bubble-Migration-Guide.md` antes do ensaio completo. |
| [Convenções do repositório](./AGENTS.md) | Validação no servidor, isolamento de tenants, tipagem estrita e critérios de aprovação dos testes. As seções 1.2 e 3 registram as decisões posteriores do responsável pelo produto. |
| Contratos propostos | Os nomes de schemas, paths de URL, payloads, códigos de permissão, mecanismos de implementação e agrupamentos de testes representam propostas de implementação dos requisitos. Não descrevem um sistema em produção. |
| Insumos e validações | [TBD — pending engineering input] identifica informação ainda indisponível. A § 17 separa decisões encerradas, insumos externos e validações técnicas. A § 18 identifica os valores lidos na biblioteca, o padrão web aprovado e os grupos ausentes na fonte. |
| Terminologia de release | O marcador de adiamento do SDD (§ 17) identifica as exclusões da v1 do SGI. Não há compromisso de entrega em data posterior. |

<a name="sgi-1-2"></a>

### 1.2 — Decisões consolidadas e precedência

O PRD v0.4 e o TRD v0.4 incorporam as 13 rodadas de revisão e as [19 decisões complementares](./SPEC_INDEX.md#decisoes) de Marconi Vital. O PRD define as regras de produto. O TRD detalha os contratos técnicos e os controles de aceitação. As decisões expressas do responsável pelo produto prevalecem sobre exemplos, cadastros do legado e dados do protótipo. Registrar qualquer mudança funcional nos dois documentos e nos respectivos cenários. Os nomes de implementação e os demais detalhes marcados como proposta permanecem sujeitos à validação de Marconi Vital.

| Área | Decisão confirmada | Efeito sobre os requisitos de referência |
| --- | --- | --- |
| Plataforma | Next.js, TypeScript, Vercel, Supabase PostgreSQL, Auth, Storage, Queues, Cron, Edge Functions e Brevo | PRD § 8. Desenvolvimento gratuito. Contratar os planos pagos apenas ao iniciar os testes com usuários reais (§ 2.3). Fixar versões após ensaio de compatibilidade. |
| Identidade | Atribuir um código curto e exclusivo a cada empresa no cadastro. Exigir código, e-mail e senha no login interno. Exigir código e e-mail na ativação e na recuperação de senha. | Inclui o código da empresa no [login interno](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15026) e aos fluxos seguintes. |
| Credencial compartilhada | Usar uma senha por e-mail. Manter contas, permissões e sessões separadas por empresa. Confirmar cada novo vínculo por código enviado por e-mail e entrar com a senha existente. | Esclarece a RN01. Cada conta de colaborador continua vinculada a uma única empresa. |
| Identidade e segurança | Senha de pelo menos 8 caracteres com letra e número. Admin e Superadmin confirmam OTP de 6 dígitos por e-mail após a senha. | §§ 5.2 e 7. A redefinição da senha encerra todas as sessões da identidade. A troca do e-mail de acesso pelo Admin altera só o vínculo local. |
| Administração da plataforma | Superadmin cadastra a empresa, configura módulos, provisiona matriz e primeiro Admin uma vez e acompanha o consumo agregado de armazenamento por empresa. | F06 e RN12. Sem acesso aos dados operacionais ou aos documentos. |
| Admin e RH | Somente o Admin cria usuários na empresa. Admin e RH mantêm colaboradores no mesmo nível. O Admin conserva esse acesso mesmo sem RH. Pode haver vários Admins com atribuição protegida e pelo menos um ativo. | RN01, F04 e §§ 6 e 8.4. A nomeação de outro Admin é exclusiva e auditada. O Admin também gerencia setores e os dois catálogos de veículos. |
| Gestor Geral de Frotas e Logística | O Admin pode manter o cargo vago e assume o risco operacional. No máximo um titular ativo da matriz. Guardar os avisos devidos até a próxima designação. | F01, F04 e RN10. A vacância não transfere as ações exclusivas. |
| Catálogos | Projetos internos ou de um cliente, códigos únicos por cliente e entre internos, catálogos veiculares por empresa e municípios do IBGE em base local. | §§ 4.3 e 8.0. O seletor identifica código, nome e cliente ou “Interno”. |
| Logística | Transporte por etapa, substituições justificadas, uso diário por veículo e projeto e autoria explícita do Gestor Geral na criação direta. | F01 e RN02. Remetente e destinatário acessam o protocolo e os anexos do envio. |
| Distribuição ao Financeiro | Em cada confirmação ou revisão, enviar PDF e XLSX ao endereço corporativo verificado de quem pertence ao Financeiro e tem conta ativa, verificada e habilitada para login na mesma empresa. Revalidar a cada tentativa, inclusive sem sessão aberta. | PRD § 1.2 e F03. Excluir colaboradores sem acesso. Se o par exceder o limite após compactação, entregar por link autenticado por 7 dias (§ 12.3). |
| Consulta de relatórios | O administrador da empresa pode conceder `report.read` a qualquer grupo interno. Manter o grupo de consulta do Financeiro e sinalizar contas desse setor sem a permissão de leitura. | A consulta no SGI, a avaliação de verbas e o recebimento por e-mail têm critérios próprios. |
| Revisão de verbas | A Logística pode aprovar ou corrigir o valor. Somente o Financeiro pode reprovar a verba. Cada decisão do Financeiro gera uma notificação ao solicitante por e-mail e no aplicativo. | A [revisão pela matriz](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-4694) permite manter ou corrigir o valor conforme F01. |
| Prestação de contas | O Financeiro registra o uso real de cada verba aprovada ou ajustada, inclusive quando integral. Excedente requer complemento autorizado. Devoluções são executadas fora do SGI. | F01, F03 e RN04. O Rateio usa o valor utilizado. A ausência de prestação bloqueia a competência da saída. |
| Ativação e versões do Rateio | Ativação própria com Registro Veicular e Financeiro. O Gestor Geral escolhe o primeiro mês aberto e confirma eventuais exclusões de custos anteriores. | §§ 8.0 e 8.3. Corrigir todas as versões vigentes afetadas mediante nova confirmação. A viagem retroativa criada diretamente mantém revisão opcional. |
| Fim da viagem | A previsão de retorno determina o encerramento automático, salvo prorrogação ou encerramento antecipado. Se ausente, informar a data final na Logística ou no Rateio. | §§ 8.1 e 8.3. A viagem pendente sem retorno bloqueia somente o dia da ida. |
| Frota e manutenção | Auditar criações, edições e exclusões. Excluir logicamente com permissão e motivo. Em preventiva, cada mês vale 30 dias corridos. Corretiva sem km exige justificativa e aceite de risco. | RN05–RN07, RN10 e RN14. Ver A10, A11 e A45–A49. Apenas lançamentos manuais alteram o hodômetro. |
| Fuso horário e importações | Usar `America/Sao_Paulo` em toda a v1. Definir o contrato lógico do CSV e aguardar uma amostra para mapear o formato físico. | Aplica-se às datas de abastecimento, ao fechamento, à competência e aos lembretes. |
| Operação e migração | Priorizar São Paulo. Marconi Vital valida e autoriza a migração e o release após os dois ensaios integrais e a prova de reversão da migração futura. Manter o Bubble em leitura após o corte. | QA08. Metas aprovadas, recuperação e condições de promoção nas §§ 10 e 14. |

---

*Confidencial — SGI*

## § 2 — System Architecture Overview

→ Cross-reference: Business PRD § 1 — Visão geral / § 2 — Funcionalidades centrais / § 4 — Modelo de dados / § 5 — Operações de aplicação e integrações / § 7 — Requisitos não funcionais e aceitação <a name="sgi-2"></a>

<a name="sgi-2-1"></a>

### 2.1 — Padrão de arquitetura e limites de acesso

Cada operação interna usa o contexto de uma única empresa. O cadastro global de empresas tem permissões isoladas. A arquitetura proposta agrupa os módulos de negócio em uma aplicação Next.js na Vercel. O Supabase controla o isolamento no armazenamento e nas transações. A confirmação e a suspensão devem manter consistentes os estados de todos os registros afetados.

| Componente lógico | Entrada e responsabilidade | Saída ou dependência |
| --- | --- | --- |
| Cliente web responsivo | Exibir tarefas autorizadas, formulários, estados de erro e telas conforme o escopo | Requisições autenticadas e streams protegidos de arquivos |
| Identidade e acesso | Verificar a sessão, o status da empresa, todas as dependências dos módulos, a ação e o escopo do registro | Identidade autenticada e decisão da policy vigente |
| Administração da plataforma | Gerenciar identificação e estado das empresas, módulos contratados e primeiro provisionamento. Acompanhar o consumo agregado de armazenamento. | Comandos globais isolados, revogação e métricas sem conteúdo operacional |
| Administração da empresa | Manter unidades, setores, colaboradores, usuários, grupos e atribuições protegidas. Administrar os catálogos da empresa. | Escopo vigente, histórico de vínculos e auditoria |
| RH, Frota e Logística | Manter os cadastros da empresa e os eventos operacionais | Decisões, protocolos e registros de uso, serviços e custos |
| Financeiro e Rateio | Separar autorização, complemento, uso real e devolução registrada. Conciliar custos, projetos e distâncias por fonte. | Pendências por competência, prévias, revisões e snapshots imutáveis |
| Dados persistentes e objetos privados | Preservar os vínculos de propriedade, as referências, a auditoria, a versão e a identidade dos arquivos | Leituras restritas ao escopo e gravações transacionais |
| Inspeção dos anexos | Verificar o conteúdo na quarentena privada e obter veredito do antivírus sobre os mesmos bytes | Somente objetos aprovados e vinculados podem ser abertos (§ 12.2). |
| Geração e entrega de documentos | Gerar protocolo, PDF e XLSX com base nos dados já gravados. Enviar avisos por canal. | Documentos privados, status de entrega por destinatário e estado de retry |
| Processo de migração | Carregar um manifesto privado da origem com mapeamentos versionados | Correspondência entre origem e destino, exceções e relatório de conciliação |
| Referência geográfica | Atualizar o catálogo nacional do IBGE em carga controlada | Consulta local por nome e UF, sem requisição externa no formulário |
| Auditoria e recuperação | Persistir eventos de negócio e verificações independentes do banco e dos arquivos | Histórico por empresa, manifesto de objetos e relatório de restauração |
| Monitoramento | Sentry, Better Stack e diagnósticos dos provedores, com dados técnicos minimizados | Detecção e escalonamento de incidentes para Marconi Vital (§ 14.2) |

#### Diagrama de componentes proposto

```mermaid
flowchart LR
    UI["Celular ou desktop"] --> WEB["Next.js local ou na Vercel"]
    WEB --> AUTH["Supabase Auth e verificação do SGI"]
    AUTH --> SCOPE["Sessão, empresa e escopo vigentes"]
    SCOPE --> ORG["Operações da empresa"]
    SCOPE --> GLOBAL["Comandos da plataforma"]
    ORG --> DB[("PostgreSQL com RLS")]
    GLOBAL --> REG["Cadastro, ativação e métricas agregadas"]
    REG --> DB
    IBGE["IBGE"] --> REF["Carga do catálogo nacional"]
    REF --> DB
    DB --> JOBS["Outbox e Supabase Queues"]
    JOBS --> WORK["Edge Functions · PDF, XLSX, avisos e distribuição"]
    CRON["Supabase Cron"] --> WORK
    WORK --> STORE["Supabase Storage privado"]
    WORK --> MAIL["Brevo API HTTPS"]
    AUTH --> SMTP["Brevo SMTP"]
    ORG --> QUAR["Novos anexos em quarentena privada"]
    QUAR --> SCAN["Inspeção e antivírus"]
    SCAN -->|Aprovado e vinculado| STORE
    ORG -->|Acesso autorizado| STORE
    LEGACY["Exportação futura do Bubble"] --> ETL["Migração e conciliação"]
    ETL --> DB
    ETL --> STORE
    STORE --> BAK["Cópia independente diária de arquivos e manifesto"]
```

Link externo do diagrama de arquitetura [TBD — pending engineering input]. O diagrama acima apresenta os limites propostos sem depender de um arquivo de design externo.

<a name="sgi-2-2"></a>

### 2.2 — Data flow

1. Receber os dados do usuário pelo endereço autorizado do ambiente, com domínio próprio somente em produção. Determinar a identidade pela sessão verificada e rejeitar permissões informadas pelo cliente.
2. Determinar se a operação é global ou interna. Nas chamadas internas, verificar o estado atual da empresa, as dependências dos módulos, a permissão vigente, os vínculos do registro e a unidade.
3. Validar os tipos dos campos e as transições de estado. Resolver cada referência dentro do escopo autorizado. Rever o escopo sujeito a alterações e o número da revisão no commit.
4. Gravar na mesma transação o estado do domínio, o histórico obrigatório e as entregas a realizar. Nas leituras, retornar apenas as projeções permitidas. Seguir o contrato de resultados e erros versionados (§ 5).
5. Gerar os documentos e as entregas a partir de referências já gravadas. Rever a autorização antes de transmitir os bytes ou definir o destinatário do e-mail. Em caso de falha, registrar o estado de retry sem duplicar registros de negócio.

<a name="sgi-2-3"></a>

### 2.3 — Estratégia de ambientes

| Ambiente | Finalidade | Infraestrutura | Auto-deploy |
| --- | --- | --- | --- |
| Desenvolvimento | Somente dados sintéticos e destinos controlados | Next.js e Supabase locais. Vercel, Supabase e Brevo gratuitos quando elegíveis. Um remetente verificado comum (§ 9.2). | Testar na própria branch antes do PR para `develop`. |
| Testes internos | Aceitação com empresas fictícias e mensagens interceptadas | Vercel Preview da `develop` e projeto Supabase `sgi-dev`. | Testar em nuvem após o merge. Vincular as evidências ao SHA integrado. |
| Piloto com usuários reais | Fase controlada de `sgi-dev`. Restringir acessos e destinatários e interromper ensaios destrutivos. | Vercel Pro, Supabase Pro com PITR e Brevo transacional pago. URL de homologação do provedor. Sem terceiro projeto Supabase. | Publicar a versão testada após autorização. |
| Produção | `main`, domínio próprio e empresas com dados conciliados | Criar `sgi-prod` somente ao preparar a publicação. Separar credenciais, arquivos, tarefas, destinos e backups de `sgi-dev`. Manter planos pagos e PITR. | Promoção manual autorizada por Marconi Vital (§ 14). |

**Custo e isolamento.** O gatilho para contratar os três planos é o início dos testes com usuários reais. Não antecipar a contratação durante o desenvolvimento. Começar pelo menor dimensionamento pago que cumpra as metas, ampliar conforme medições de carga, duração dos jobs, armazenamento, transferência, cotas de e-mail e recuperação. Não presumir recursos pagos ou garantias de produção nos testes gratuitos.

Verificar as [condições de uso da Vercel](https://vercel.com/legal/terms) antes de hospedar previews. O plano Hobby é restrito a uso pessoal ou não comercial. Se o projeto ou a carga não for elegível no plano gratuito, manter execução e testes locais nessa fase. Documentar os limites encontrados e repetir os ensaios dependentes do plano efetivo antes da liberação. Separar credenciais, bancos, objetos, segredos e destinatários. Nos ensaios de carga ou migração, interceptar e-mails em caixa de teste sem alcançar listas reais. Com dados reais, aplicar a § 4.8 previamente.

---

*Confidencial — SGI*

## § 3 — Tech Stack & Infrastructure

→ Cross-reference: Business PRD § 8 — Stack tecnológica / § 7 — Requisitos não funcionais e aceitação <a name="sgi-3"></a>

<a name="sgi-3-1"></a>

### 3.1 — Decisões sobre tecnologia

A revisão de 14/12/2026 fixa a fundação local e distingue as responsabilidades da web, do banco e das Edge Functions. As versões efetivas constam no [manifesto](./package.json), no [lockfile](./package-lock.json), no [ambiente Deno](./supabase/functions/deno.json) e no [lockfile Deno](./supabase/functions/deno.lock). Para referências com `latest`, prevalecem os arquivos versionados. O [ensaio local](./docs/relatorios.md) registra os recursos observados. Conferir versões e limites de cada serviço gerenciado no ambiente de destino antes de aprovar a operação.

| Camada | Tecnologia | Versão ou referência | Restrição técnica |
| --- | --- | --- | --- |
| Frontend | Next.js App Router e React | [Next.js 16.5.1](https://registry.npmjs.org/next/latest), [React 19.3.1](https://registry.npmjs.org/react/latest) | Usar Server Components por padrão e Client Components para formulários e interações. Seguir a [convenção de Proxy](https://nextjs.org/docs/app/getting-started/proxy). Não usar `middleware.ts`. |
| Linguagem e validação | TypeScript em strict mode e Zod | TypeScript 6.0.3 compatível com typescript-eslint, [Zod 4.6.7](https://github.com/colinhacks/zod/releases/tag/v4.6.7) | Validar cada requisição, linha importada e ponto de integração. |
| UI | Tailwind CSS, shadcn/ui e tema do SGI | Biblioteca SGI 0.3 aprovada para a v1. [Tailwind 4.3.5](https://registry.npmjs.org/tailwindcss/latest) na instalação local. Revisar o código de cada componente incorporado. | Aplicar as definições do Design System à camada de componentes (§ 18). |
| State management | Estado do React e projeções do servidor | Mesma versão do React | Manter os rascunhos dos formulários localmente e validar as transições finais no servidor. |
| Backend | Route Handlers do Next.js na Vercel e funções transacionais do PostgreSQL | [Node.js 24.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), patch gerenciado pela plataforma | Usar handlers autenticados com poucas responsabilidades. Executar a geração de documentos e o processamento em batch fora das requisições interativas. |
| Estilo de API | REST interno e JSON | `v1` | Contrato same-origin do browser (§ 5). |
| Primary database | Supabase PostgreSQL | PostgreSQL 17.6 local. Confirmar patch e compatibilidade na nuvem. | Usar chaves compostas para verificar a titularidade, RLS, cálculos financeiros exatos e transições atômicas. Verificar a [compatibilidade das extensões](https://supabase.com/changelog/postgres-15-19-17-11-breaking-changes) na configuração inicial. |
| Cache | Somente assets estáticos no edge | Gerenciado | Enviar `Cache-Control: private, no-store` nas respostas com dados de sessão, tenant ou arquivos. |
| Queue e scheduler | [Supabase Queues](https://supabase.com/docs/guides/queues) e [Cron](https://supabase.com/docs/guides/cron) | No emulador, pgmq 1.5.1 e pg_cron 1.6.4. Confirmar versões hospedadas. | Usar registros de outbox, IDs persistentes de jobs e lembretes agendados. |
| Busca | Queries indexadas no PostgreSQL | Mesma versão do banco principal | Restringir os filtros ao escopo e usar critérios determinísticos para os cursores e a ordem da fila. |
| File storage | Supabase Storage | Gerenciado | Usar buckets privados e verificar a titularidade a cada acesso. |
| Authentication | Supabase Auth e cliente Supabase server-side | [@supabase/ssr 0.12.7](https://github.com/supabase/ssr/releases/tag/v0.12.7), [@supabase/supabase-js 2.120.0](https://registry.npmjs.org/@supabase/supabase-js/latest) | Separar a identidade no provedor da autorização de entrada no SGI e das permissões vigentes. |
| E-mail | Brevo SMTP exclusivo do Supabase Auth e [API HTTPS](https://developers.brevo.com/reference/send-transac-email) para o SGI | Gerenciado | Edge Functions com chave privada distinta da credencial SMTP. Remetentes da § 9.2. |
| Relatórios | Edge Functions em Deno, uma tarefa por formato | Prova local com Deno 2.9.5, pdf-lib 1.17.1 e fflate 0.8.4. Validação hospedada pendente. | Preservar a mesma fonte imutável. Registrar e reutilizar o par verificado no Storage privado. |
| Hosting | Vercel | Gerenciado | Domínio próprio somente para a entrada em produção. URL de teste isolada nas etapas anteriores (§ 2.3). |
| Testing | Vitest e Playwright | [Vitest 5.1.2](https://registry.npmjs.org/vitest/latest), [Playwright Test 1.66.0](https://registry.npmjs.org/@playwright/test/latest) | Automatizar os testes de regras de negócio, da API e dos fluxos responsivos. |
| CI/CD | GitHub Actions e Vercel | Commits fixados por SHA no [workflow](./.github/workflows/ci.yml) | Aplicar os critérios de promoção (§ 14). |
| Monitoramento | Better Stack para disponibilidade externa, Vercel para execução e latência, Supabase para PostgreSQL, Auth e Storage, Brevo para entregas | Serviços gerenciados (§ 14.2) | Registrar latências, falhas, fila e idade dos backups com acesso restrito e alertas a Marconi Vital. |
| Error tracking | Sentry para erros correlacionados por IDs técnicos de requisição e de job | Fixar SDK no ensaio de compatibilidade | Suprimir credenciais, dados pessoais, conteúdo de documentos, parâmetros sensíveis e corpos de requisição antes de transmitir. |

<a name="sgi-3-2"></a>

### 3.2 — Topologia da infraestrutura

| Área | Requisito ou proposta técnica | Verificação |
| --- | --- | --- |
| Região | Priorizar São Paulo para processamento, banco e arquivos. Regiões de referência [Vercel `gru1`](https://vercel.com/docs/regions) e [Supabase `sa-east-1`](https://supabase.com/docs/guides/platform/regions). | Verificar plano e região efetiva de cada serviço. Antes de usar serviços auxiliares, recuperação ou backups em outras regiões, validar e documentar as condições aplicáveis. |
| Compute | Next.js em Node.js na Vercel para web e API. Usar Supabase Edge Functions (Deno) para gerar relatórios, enviar e-mails via HTTPS e coordenar notificações. | Validar tempo de CPU, memória e tempo decorrido no serviço hospedado, inclusive com concorrência. |
| Routing | HTTPS, `/api/v1` na mesma origem e ingresso gerenciado. Domínio próprio apenas na preparação para produção (§ 14.1). | Marconi Vital escolhe o nome e controla o DNS nesse marco. Validar certificado, retornos, cache privado e cookies. Não configurar DNS próprio no desenvolvimento nem no piloto anterior à produção. |
| Disparo de jobs | Persistir o evento de outbox com a alteração de negócio. Enfileirar o identificador. Acionar as Edge Functions após o commit. Usar Supabase Cron para recuperar pendências a cada minuto com [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net) e [Vault](https://supabase.com/docs/guides/database/vault). | Autenticar o disparo com credencial dedicada e escopo mínimo. Revalidar o trabalho na execução. Reservas têm prazo. Nunca manter transação aberta durante renderização, envio ou acesso a Storage. |
| Recuperação | Banco com RTO ≤ 4 h e RPO ≤ 15 min. Arquivos com RTO ≤ 8 h e RPO ≤ 24 h e cópia independente diária. | Validar plano, custo e restauração do banco e dos objetos em ensaios separados e combinados (§§ 10.3–10.4). |
| Compatibilidade | Fixar versões compatíveis do Node.js, Next.js, clientes, bibliotecas, extensões, jobs e ações de CI no ambiente de destino. | Registrar versões e planos efetivos, regiões, limites, orçamento de execução, concorrência, cotas e custos. Demonstrar build reproduzível, isolamento e recuperação antes da liberação. |

<a name="sgi-3-3"></a>

### 3.3 — Contrato de acesso ao PostgreSQL

- Exigir [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) e grants explícitos. Manter as tabelas operacionais em um schema não exposto. Expor apenas comandos e projeções revisados. Usar os privilégios do invocador por padrão e revogar a permissão pública irrestrita de execução.
- Conferir a identidade verificada e a sessão ativa no SGI com a conta, a geração do tenant, as dependências habilitadas e o grant específico. Nunca confiar em metadados editáveis pelo usuário nem em um ID de tenant enviado pelo cliente. Em atualizações, verificar a visibilidade, aplicar `USING` à linha existente e `WITH CHECK` ao resultado.
- Usar handlers server-only para o provisionamento privilegiado de identidades. Restringir as leituras e gravações comuns do tenant ao escopo do usuário. Em tarefas agendadas, identificar a empresa pelo job persistido e rever seu status, a operação permitida e os destinatários. Separar os privilégios de worker, plataforma e tenant.
- Indexar os dois lados dos joins que verificam a titularidade. Testar o acesso direto à API do banco com usuário anônimo, usuário comum, acesso revogado e usuário de outra empresa. A policy deve bloquear acessos indevidos mesmo quando a chamada contornar a UI web.
- Nas projeções de leitura e nos cálculos agregados, comprovar a aplicação das mesmas políticas de isolamento das tabelas de origem. Verificar explicitamente privilégios de views e funções, conforme a [orientação do Supabase sobre RLS](https://supabase.com/docs/guides/database/postgres/row-level-security#views). Chaves privilegiadas ficam fora do caminho de acesso interativo.

---

*Confidencial — SGI*

## § 4 — Data Architecture & Models

→ Cross-reference: Business PRD § 4 — Modelo de dados / § 2 — Funcionalidades centrais / § 3 — Regras de negócio <a name="sgi-4"></a>

<a name="sgi-4-1"></a>

### 4.1 — Convenções de tipos lógicos e titularidade

O modelo lógico proposto detalha os 15 grupos de entidades do PRD (§ 4.1). Os nomes em formato de código identificam campos do contrato. Os mapeamentos de tipos do PostgreSQL a seguir são propostas para validação. A migration de implementação é uma entrega separada. Os campos compartilhados aplicam-se a todas as entidades, salvo quando a tabela da entidade definir outra regra.

| Tipo ou campo | Tipo lógico | Constraint | Interpretação |
| --- | --- | --- | --- |
| `id` / `Id` | `uuid`, gerado server-side | Primary key não nula | Transmitir como string. Preservar os IDs externos separadamente. |
| `org_id` | Id | Não nulo em todo registro interno | O servidor determina a chave da empresa. Nunca usar o valor recebido em uma requisição interna. |
| `created_at`, `updated_at` | Instant | Obrigatórios em novas linhas mutáveis | O servidor define os valores. Eventos imutáveis têm apenas o instante de criação e o instante do evento no domínio. |
| `revision` / `Revision` | Integer não negativo | Incrementar a cada alteração do agregado mutável | Rejeitar gravações conflitantes e confirmações de versões desatualizadas |
| `Instant`, `Date`, `Time` | `timestamptz`, `date`, `time` | Preservar a data e a hora civis na importação | Usar datas e horas no formato ISO. Adotar `America/Sao_Paulo` em toda a v1, inclusive nos abastecimentos, nas competências e nos lembretes. |
| `Money` | `bigint` em centavos de BRL | Cálculo exato, sem floating point | Validar os limites antes do parsing. Preservar as exceções históricas de sinal e precisão para revisão. |
| `Decimal`, `Distance` | Decimal exato, quilômetros não negativos | Somente valores finitos | Propõem-se `numeric(18,8)` para pesos e `numeric(12,3)` para km. Rejeitar valores que não possam ser representados com exatidão. |
| `code`, `text`, `boolean`, `integer` | Vocabulário fechado, string, boolean e integer | Obrigatórios, salvo indicação de `?` ou regra condicional | Rejeitar valores de enum desconhecidos. Considerar a ordem dos arrays apenas quando ela tiver significado. |
| `MunicipalityCode` | `char(7)` | Código IBGE existente em `municipalities` | Usar o código nas referências. Resolver nome e UF para exibição. |

- São globais o cadastro de empresas, os catálogos de funcionalidades, permissões e municípios, o mapa restrito de identidades e as identidades da plataforma. No registro da empresa, a chave da própria empresa substitui `org_id`. Isolar os registros globais de sessão e auditoria do acesso operacional.
- Em cada relacionamento interno, verificar a empresa e a chave do registro pai. Declarar `UNIQUE (org_id, id)` nos registros pai internos e foreign keys compostas sobre `(org_id, parent_id)`, inclusive nas tabelas de associação. Resolver referências polimórficas com vínculos explícitos e tipados e verificar a titularidade de cada vínculo.
- Proibir a exclusão de empresas. Restringir a exclusão de históricos referenciados, decisões, versões financeiras e evidências. Representar revogações e correções por mudanças de estado ou registros substitutos. Ver as demais regras de expurgo em § 4.8.
- Aplicar row-level security (RLS) do PostgreSQL a todas as tabelas das empresas. Verificar também a ação, o módulo e o escopo no servidor. Uma query ao cadastro global nunca pode contornar o isolamento operacional dos tenants.
- Exigir que os novos registros atendam ao contrato de validação. Para cada lacuna do legado, registrar explicitamente o resultado da migração e a referência aos dados brutos de origem. Uma exceção de migração nunca dispensa a validação das demais gravações.

<a name="sgi-4-2"></a>

### 4.2 — Titularidade, identidade e acesso

#### `companies`

Mantém um registro por empresa independente.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `id` | Id | Primary key | Também é a chave interna do tenant |
| `name`, `cnpj` | text | Obrigatórios | Campos da allowlist de edição global |
| `status` | active / suspended | Obrigatório | Controla a entrada no sistema |
| `generation` | integer | Monotônico | Incrementar na suspensão. Nunca restaurar um valor anterior. |
| `provisioning_state` | code | New, reserved ou complete | Permitir apenas uma conclusão bem-sucedida do cadastro da matriz e do primeiro administrador |
| `company_code` | text | Exclusivo entre empresas e imutável após o cadastro | Identificador público de login. O código por si só não dá acesso aos dados. |

#### `units`

Representa a matriz e as filiais de uma mesma empresa.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `name`, `city` | text, MunicipalityCode | Ambos obrigatórios no cadastro de matriz e filial | Conservar o texto original da origem na migração |
| `kind` | headquarters / branch | Uma matriz por empresa em operação | Uma filial nunca constitui um tenant separado |

#### `capabilities`

Define o catálogo global de módulos e seções.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `code` | code | Unique | Chave estável do módulo ou da seção |
| `parent_id`, `level` | Id?, integer? | Referência ao módulo pai obrigatória para seções | Níveis e ativação do módulo pai conforme § 8.0 |
| `requires` | set of capability references | Sem ciclos nem arestas duplicadas | Normalizar pares de dependências por origem e destino |

#### `activations`

Registra as funcionalidades disponíveis para a empresa separadamente das permissões de cada usuário.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `capability_id` | Id | Referência ao catálogo, única por empresa | Validar todas as dependências a cada alteração |
| `enabled` | boolean | Obrigatório | Não concede permissões implícitas a grupos |

#### `departments`

Identifica o setor da empresa usado na distribuição dos relatórios.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `name`, `is_finance` | text, boolean | Referência estável ao setor dentro da empresa | Proteger a identificação do setor Financeiro como dado de referência. Não atribuir esse indicador pelo nome de um grupo ou pelo texto do setor. |
| `is_active` | boolean | Setor ativo em novas atribuições. Manter um Financeiro ativo por empresa, identificado pelo cadastro protegido. | Desativar sem exclusão física. Conservar referências e a autoria das mudanças, sem realocar colaboradores ou conceder permissões. |

#### `employees`

Mantém o cadastro de colaboradores, inclusive os que não têm login.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `full_name`, `department_id` | text, Id? | Nome obrigatório e setor vinculado ao cadastro da empresa Permitir ausência de setor apenas no primeiro provisionamento (§ 8.6). | A distribuição de relatórios exige vínculo com o Financeiro e acesso vigente ao SGI na mesma empresa (§ 11.2) |
| `unit_id` | Id | Unidade da empresa | A seleção em solicitações dispensa login |
| `corporate_email` | text? | Obrigatório para colaboradores do Financeiro | Usar o endereço corporativo verificado do destinatário elegível. O e-mail de autenticação pode ser diferente. |
| `corporate_email_verified_at` | Instant? | Exigir antes da entrega. Invalidar ao trocar o endereço. | A verificação da identidade de login e a do destino corporativo têm escopos próprios. |
| `corporate_email_revision` | Revision | Versão da confirmação por pessoa e endereço. Incrementar em cada troca, inclusive no retorno a um valor antigo. | Zerar `corporate_email_verified_at` na mesma transação. Vincular a confirmação à versão exata, por colaborador. |

#### `identities`

Representa a identidade de login compartilhada em um schema de identidades com acesso restrito.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `subject` | uuid | Subject exclusivo do Supabase Auth | Uma identidade no provedor por e-mail verificado |
| `email_key` | text | Chave de login normalizada e única | Somente o broker de autenticação tem acesso. Não expor o cadastro de empresas. |

#### `accounts`

Vincula uma identidade de login verificada a um colaborador.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `employee_id` | Id | Vínculo exclusivo com o colaborador | Exatamente um colaborador por conta interna |
| `identity_id` | Id | `(org_id, identity_id)` único | A identidade verificada pode ser usada em várias empresas. Cada conta interna pertence a uma única empresa. |
| `email` | text | Validado com a identidade vinculada | Restringir a busca à empresa. O e-mail do legado, sozinho, não identifica a qual colaborador pertence a conta. |
| `state` | code | Cadastro pendente, ativo ou inativo. Só admitir estado ativo após validar o vínculo de acesso. | A situação da empresa continua independente. Desativar o vínculo encerra suas sessões e invalida desafios pendentes. |
| `verified_at`, `login_enabled` | Instant?, boolean | Representar verificação do vínculo e habilitação de login separadamente. Atribuição pelo servidor. | Conta elegível requer estado ativo, verificação da conta, login habilitado e empresa ativa. Não inferir acesso de um campo de e-mail preenchido. |

#### `account_identity_changes`

Rastreia a troca do vínculo de acesso em uma única empresa sem mudar o e-mail da identidade compartilhada.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `account_id`, `previous_identity_id`, `target_email_key` | Id, Id, text | Uma solicitação pendente por conta. Acesso restrito ao broker. | Preservar o vínculo anterior até a confirmação |
| `new_identity_id`, `requested_by`, `verified_at`, `state` | Id?, Id, Instant?, code | Admin da empresa inicia. Confirmar a nova identidade antes da troca. | Preservar o mesmo `account_id`, o colaborador, o histórico e os grupos |

#### `authority_assignments`

Protege a administração da empresa independentemente das permissões dos grupos internos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `account_id` | Id | Mesma empresa | Fora da edição comum de grupos |
| `kind`, `from_at`, `until_at` | company_admin, Instant, Instant? | Primeira atribuição em F06 | Não disponibilizar como permissão operacional de atribuição direta |
| `granted_by`, `revoked_by` | Id?, Id? | Admin ativo da mesma empresa, salvo o primeiro provisionamento auditado da plataforma | Permitir vários Admins. Serializar a verificação de que resta pelo menos um Admin ativo depois da primeira ativação. Preservar a atribuição inicial enquanto o primeiro acesso estiver pendente. |

#### `platform_principals`

Separa a gestão global de empresas das identidades internas.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `subject` | text | Unique | Identidade global verificada |
| `enabled` | boolean | Obrigatório | Não cria vínculo implícito com nenhuma empresa |

#### `sessions`

Rastreia o acesso interno revogável em vários dispositivos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `account_id`, `generation` | Id, integer | Conta da empresa e geração no momento da emissão | Qualquer divergência impede o acesso |
| `handle_digest` | text | Unique | Nunca armazenar os handles de sessão em claro |
| `expires_at`, `revoked_at` | Instant, Instant? | Primeiro campo obrigatório | Logout, redefinição de senha e suspensão encerram a sessão em definitivo |
| `provider_session_id` | uuid | Vinculado à identidade verificada e a um único login | Sessões exclusivas para o challenge não permitem a entrada no SGI |
| `last_activity_at`, `otp_verified_at` | Instant, Instant? | Atividade autenticada e OTP administrativo aceito, quando obrigatório | Guardar sessão da plataforma em escopo distinto. Um refresh automático não renova a atividade humana. |

#### `permissions`

Define as ações imutáveis da aplicação e os escopos permitidos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `code` | code | Unique | Ver § 6.2 |
| `allowed_scopes` | set of codes | Pelo menos um código | Excluir os poderes da administração global e de gestão de permissões |

#### `groups`

Identifica um conjunto de permissões definido pela empresa.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `name` | text | Não pode ficar em branco | O nome de exibição não concede permissões |
| `exclusive_lead`, `protected` | boolean, boolean | Um grupo reservado de Gestor Geral por empresa. Impedir a desativação de grupos protegidos. | Zero ou um vínculo ativo no grupo reservado, sempre da matriz |
| `deactivated_at`, `deactivated_by` | Instant?, Id? | Preenchimento conjunto pelo Admin | Encerrar as associações e concessões do grupo personalizado na mesma transação |

#### `memberships`

Vincula contas aos grupos da empresa.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `account_id`, `group_id` | Id, Id | Par ativo único | Somente dentro da mesma empresa |
| `granted_at`, `revoked_at` | Instant, Instant? | Preservar o histórico | Encerrar cada vínculo de forma independente |
| `exclusive_lead` | boolean | Garantir a correspondência com a flag do grupo por FK composta | Usar um partial unique index para limitar o grupo reservado a um único vínculo ativo |

#### `grants`

Associa a um grupo uma ação existente e o escopo específico dessa ação.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `group_id`, `permission_id` | Id, Id | Referências ao grupo e ao catálogo interno | Sem atribuição direta a usuário |
| `scope`, `unit_id` | code, Id? | Escopo válido para a ação e unidade quando necessária | Verificar a ação e o registro em uma única operação atômica |
| `revoked_at` | Instant? | Considerar apenas as permissões vigentes | A remoção de uma permissão preserva o vínculo com o grupo |

#### `provisioning`

Acompanha a execução única do comando da plataforma sem conceder acesso ao cadastro interno.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `org_id`, `command_id` | Id, Id | Unicidade da empresa e do comando | Configuração inicial idempotente |
| `headquarters_id`, `employee_id`, `account_id` | Id?, Id?, Id? | Todos os vínculos são obrigatórios na conclusão | Acesso exclusivo pela operação restrita de configuração inicial |
| `platform_actor`, `state` | Id, code | Auditar a configuração inicial | Retomar o provisionamento de identidade após falha sem duplicar os dados do colaborador |

#### `auth_challenges`

Restringe cada OTP a uma finalidade e ao sujeito verificado no contexto interno ou da plataforma.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `account_id`, `platform_principal_id`, `purpose` | Id?, Id?, code | Exatamente um sujeito. `activate`, `recover`, `change_login`, `admin_login`, `platform_login` ou `verify_corporate_email`. | Separar os registros globais dos internos. Vincular a empresa, a operação ou a tentativa de login e a finalidade imutáveis. |
| `handle_digest`, `verification_ref`, `last_sent_at` | text, text, Instant | Handle opaco, referência protegida do verificador e reenvio após 60 s | Nunca persistir OTP, token ou senha em claro |
| `employee_id`, `corporate_email_revision` | Id?, Revision? | Exigir ambos apenas em `verify_corporate_email`. Conferir `accounts.employee_id`, empresa e versão do endereço. | Separar o verificador do login e vincular o desafio ao destinatário corrente (§ 7.6). |
| `expires_at`, `attempts`, `consumed_at`, `invalidated_at` | Instant, integer, Instant?, Instant? | Validade de 10 min, até 5 tentativas, consumo único e atômico | Um novo código invalida o anterior. O contexto pendente não autoriza acesso operacional. |

<a name="sgi-4-3"></a>

### 4.3 — Projetos, frota e serviços

#### `municipalities`

Catálogo nacional único e compartilhado, disponível para consulta nos formulários autorizados de cada empresa.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `ibge_code`, `name`, `normalized_name` | char(7), text, text | PK pelo código, sete algarismos. Indexar nome normalizado e UF. | Exibir nome oficial e UF. Busca sem distinção de acentos ou caixa. |
| `state_code`, `state_abbreviation` | char(2), char(2) | Código da UF nos dois primeiros dígitos do geocódigo e sigla correspondente | Desambiguar localidades homônimas |
| `is_active`, `source_version`, `updated_at` | boolean, text, Instant | Publicar lote validado em uma operação atômica | Manter referências históricas, inclusive de códigos inativos |

#### `clients`

Mantém o catálogo de clientes da empresa, inclusive clientes com vários projetos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `name` | text | Nome preenchido, identificador interno estável | Usar `(org_id, id)` no vínculo com o projeto. “Interno” é uma classificação, sem cliente sintético. |

#### `vehicle_catalog_entries`

Mantém dois catálogos independentes de tipos de veículo e modalidades de propriedade por empresa. Validar as referências de cada catálogo separadamente. Qualquer tipo ativo da empresa pode ser combinado com qualquer propriedade ativa da mesma empresa (§ 8.0).

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `kind`, `code`, `label` | code, text, text | `vehicle_type` ou `ownership`. Código único por empresa e catálogo. | Opções iniciais personalizáveis pelo Admin |
| `is_active` | boolean | Restringir novas seleções a opções vigentes da categoria correta | Preservar os códigos e rótulos usados no histórico |

#### `projects`

Identifica o projeto ao qual a empresa atribui custos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `code`, `normalized_code`, `label` | text, text, text | Exigir código e nome. Normalizar o código para comparação e ordenação. | O ID imutável identifica o projeto em todas as associações. |
| `is_internal`, `client_id` | boolean, Id? | `is_internal NOT NULL` e `CHECK (is_internal = (client_id IS NULL))`. FK composta para o cliente da empresa. | Exigir opção explícita. Mostrar “Interno” ou o nome do cliente. |
| `first_used_at` | Instant? | Preencher no primeiro uso e nunca limpar | Depois de usado, bloquear a troca de cliente e a mudança de classificação mesmo que a movimentação seja desfeita. |

Aplicar dois índices únicos parciais. Para projetos de cliente, usar `(org_id, client_id, normalized_code) WHERE NOT is_internal`. Para projetos internos, usar `(org_id, normalized_code) WHERE is_internal`. Serializar a primeira movimentação com alterações cadastrais concorrentes (§ 8.0).

#### `vehicles`

Identifica os veículos da frota independentemente do texto da placa.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `plate`, `normalized_plate`, `make`, `model` | text, text, text?, text? | `UNIQUE (org_id, normalized_plate) WHERE deleted_at IS NULL` | Preservar a placa original. Admitir reutilização após liberação. Marca e modelo são obrigatórios no cadastro novo (§ 8.0). O modelo admite lacunas documentadas do legado (§ 8.5). |
| `ownership`, `vehicle_type`, `unit_id` | code, code?, Id | Propriedade e unidade obrigatórias. Códigos dos catálogos da empresa. Tipo opcional, sem filtro cruzado entre os catálogos. | Rever o escopo de escrita após transferência |
| `municipality` | MunicipalityCode? | Campo próprio editável, sugerido a partir de `units.city` na criação | Transferir de unidade não sobrescreve automaticamente o município |
| `lead_days`, `lead_km` | integer, Distance | Valores não negativos, com padrões de 30 dias e 1.000 km | Configuração por veículo |
| `deleted_at`, `deleted_by`, `deletion_reason` | Instant?, Id?, text? | Todos nulos ou todos preenchidos, com motivo não vazio | Exclusão lógica por usuário autenticado. Manter vínculos, evidências e versões. |

#### `vehicle_history`

Registra os estados sucessivos do veículo e preserva seu histórico de filiais.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `vehicle_id`, `effective_at`, `valid_until` | Id, Instant, Instant? | Vigência com início inclusivo e fim exclusivo. Impedir sobreposição para a mesma placa normalizada na empresa. | Encerrar a vigência ao desativar o veículo ou mudar a placa |
| `unit_id`, `plate`, `normalized_plate`, `ownership`, `municipality` | Id, text, text, code, MunicipalityCode? | Estado aplicável no instante consultado | Cruzar com `fuel_rows.filled_at` e preservar autoria em `audit_events` |

#### `vehicle_projects`

Preserva o histórico de vínculos entre cada veículo e seus projetos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `vehicle_id`, `project_id` | Id, Id | Par ativo único | Permitir que o veículo fique sem projetos |
| `valid_from`, `valid_to` | Date, Date? | Dias inclusivos. Impedir períodos sobrepostos para o mesmo par. | Resolver na data do serviço ou abastecimento e preservar o resultado no lançamento. |

#### `files`

Mantém a identidade do arquivo privado independentemente da URL de origem.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `object_key`, `digest` | text, text? | Chave privada. O digest pode faltar apenas antes de a verificação dos bytes terminar. | Exigir digest para liberar o objeto. Nunca expor a credencial de Storage |
| `media_type`, `size_bytes`, `state` | text, integer, code | Quantidade de bytes não negativa | Para novos uploads, distinguir quarentena, inspeção pendente, aprovado, recusado e expirado. Liberar apenas quando aprovado e vinculado ao pai definitivo. |
| `inspected_at`, `inspection_result` | Instant?, code? | A decisão da inspeção vale somente para os bytes verificados pelo digest. | Registrar resultado técnico e instante. Não transferir um resultado para um conteúdo diferente. |
| `reserved_by`, `reservation_expires_at`, `draft_handle_digest` | Id?, Instant?, text? | Em upload interativo, registrar autor e validade. Em rascunho, guardar o digest do identificador opaco. Objetos temporários sem vínculo definitivo expiram em 24 h (§ 12.2). | O mesmo rascunho não permite associação a dois registros pai ou reaproveitamento entre contas. Arquivos gerados ou migrados têm origem própria. |
| `owner_kind`, `owner_id` | code, Id | Associação tipada dentro da mesma empresa | Antes de salvar, aceitar a reserva de rascunho da § 12.2 como vínculo transitório. Exigir pai definitivo antes de disponibilizar o arquivo. |

#### `storage_usage`

Consolida o consumo de objetos privados por empresa para medição e alerta da plataforma.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `org_id`, `category`, `measured_at` | Id, code, Instant | Chave por empresa, categoria e medição | Projetar somente os totais autorizados para a plataforma |
| `total_bytes`, `file_count` | bigint, bigint | Valores não negativos. Contar um objeto físico uma única vez por medição. | Sem nomes, paths, conteúdo, IDs de arquivos ou dados de colaboradores |

Medir a capacidade técnica no escopo do recurso contratado. Se o limite for compartilhado, somar os totais do recurso sem imputar uma cota a cada empresa. Usar os patamares de alerta das §§ 11.1 e 12.1. Guardar o limite efetivo usado na medição para permitir sua conferência.

#### `vehicle_documents`

Vincula um veículo ao documento vigente ou a uma versão anterior.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `vehicle_id`, `file_id` | Id, Id | Obrigatórios | Verificar a permissão de consulta à frota |
| `name`, `reference_year` | text, integer? | Nome obrigatório | Preservar as versões anteriores do documento |

#### `meter_entries`

Registra as leituras autorizadas e as correções como eventos separados.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `vehicle_id`, `reading_km` | Id, Distance | Valor não negativo | A última leitura manual aceita determina os alertas |
| `recorded_at`, `actor_id`, `corrects_id` | Instant, Id, Id? | A correção deve se referir ao mesmo veículo | Preservar o evento original |
| `reason`, `confirmed_at` | text?, Instant? | Redução exige `corrects_id`, motivo preenchido e confirmação explícita | O servidor registra o aceite e a diferença entre valores. Preservar o evento original. |

#### `preventive_plans`

Mantém um plano por veículo e serviço.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `vehicle_id`, `service` | Id, text | Um ciclo ativo por veículo e serviço | Reiniciar cada ciclo de forma independente |
| `interval_months`, `interval_km` | integer, Distance | Ambos positivos. `interval_days = interval_months × 30` | Calcular dias corridos, inclusive em ano bissexto |
| `baseline_date`, `baseline_km` | Date?, Distance? | Par manual obrigatório quando não há execução válida | Referência inicial por serviço, independente do hodômetro |
| `last_service_id`, `due_date`, `due_km` | Id?, Date, Distance | Última execução preventiva válida do plano ou referência inicial | Recalcular após alteração ou exclusão da execução aplicável (§ 8.2) |

#### `services`

Registra os serviços corretivos e preventivos executados.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `vehicle_id`, `kind`, `plan_id` | Id, code, Id? | Na preventiva, exigir plano do mesmo veículo. Na corretiva, manter `plan_id` nulo. | Respeitar o escopo da filial atual |
| `performed_on`, `execution_km` | Date, Distance? | Data real obrigatória. Permitir km nulo somente na corretiva com justificativa e aceite explícito. | Nunca converter ausência em zero |
| `missing_km_reason`, `missing_km_accepted_at`, `missing_km_accepted_by`, `notice_version` | text?, Instant?, Id?, text? | Exigir o conjunto se faltar a quilometragem. Obter autor e horário no servidor. | Ao completar a leitura, manter o aceite anterior na auditoria |
| `service`, `description`, `supplier`, `invoice_ref`, `invoice_file_id` | text, text, text, text, Id? | Campos textuais obrigatórios. Anexo da nota fiscal opcional. | Validar a titularidade do anexo em § 12 |
| `total_cents`, `labor_cents`, `parts_cents` | Money, Money?, Money? | Custo final obrigatório. Se detalhado, a soma deve corresponder ao total. | Um lançamento de custo por serviço |
| `deleted_at`, `deleted_by`, `deletion_reason` | Instant?, Id?, text? | Todos nulos ou todos preenchidos, com motivo não vazio | Exclusão lógica por usuário autenticado. Manter vínculos, evidências e versões. |

#### `service_shares`

Armazena a distribuição opcional do custo de cada serviço.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `service_id`, `project_id`, `weight` | Id, Id, Decimal | Par único e peso não negativo | Quando houver distribuição, validar se está completa |

<a name="sgi-4-4"></a>

### 4.4 — Solicitações, decisões e envios de materiais

#### `requests`

Mantém o estado operacional de uma viagem ao longo das revisões.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `requester_id`, `unit_id`, `kind` | Id, Id, code | Conta e unidade da mesma empresa | Tipo definido em § 8.1 |
| `created_by`, `creation_mode` | Id, code | Autor autenticado e modo `submitted` ou `direct`, imutáveis | Exibir autoria do Gestor Geral na criação direta, inclusive com outro remetente |
| `origin`, `destination` | MunicipalityCode | Origem e destino obrigatórios | Exibir município e UF. Manter o texto legado na conciliação. |
| `departure_date`, `departure_time`, `return_date` | Date, Time, Date? | Datas inclusivas | Lançar a verba na primeira data |
| `extended_until`, `final_date`, `finalized_by`, `finalized_at` | Date?, Date?, Id?, Instant? | Preservar a previsão original. Registrar data, autor e instante em conjunto no encerramento manual. | Prorrogação, encerramento antecipado ou informação da data ausente pelo Gestor Geral. F01 e F03 usam o mesmo registro. |
| `effective_end` | Date? | Derivado por `coalesce(final_date, extended_until, return_date)` | Se ausente, aguardar data final. Encerrar automaticamente após o último dia previsto, sem mudar a competência da ida. |
| `state`, `revision`, `notes` | code, Revision, text? | Transições definidas em § 8.1 | Estado independente do Financeiro |
| `legacy_without_project` | boolean | Uso exclusivo na migração | Manter a origem após a correção e exibir aviso enquanto faltar o projeto |

#### `request_needs`

Registra as necessidades condicionais separadamente do transporte definido.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `request_id` | Id | Unique | Solicitações de Pessoas e de Pessoas e Materiais |
| `same_vehicle`, `mobilized` | boolean | Obrigatórios quando houver viajantes | Distinguir deslocamento de execução do serviço |
| `common_type`, `transfer_type`, `execution_type` | code? | Alternativas mutuamente exclusivas | Ver § 8.1 |
| `needs_lodging`, `lodging_type`, `needs_allowance` | boolean, code?, boolean | Exigir tipo de hospedagem quando aplicável | Vincular as verbas aos colaboradores que viajam |

#### `request_projects`

Associa os projetos a uma solicitação.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `request_id`, `project_id` | Id, Id | Par único | Pelo menos um projeto no envio, no reenvio e na criação direta |

#### `participants`

Identifica os colaboradores que viajam sem lhes conceder acesso.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `request_id`, `employee_id` | Id, Id | Par único | Dispensa conta no SGI |

#### `request_events`

Preserva o histórico de envios, correções e decisões.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `request_id`, `revision`, `event` | Id, Revision, code | Evento único e ordenado por revisão | Não substituir o histórico |
| `actor_id`, `at`, `reason`, `snapshot_ref` | Id, Instant, text?, Id | Referência imutável à revisão correspondente | O snapshot inclui os valores enviados, vínculos e referências a arquivos (§ 8.1) |

#### `transport_assignments`

Registra o transporte escolhido pelo Gestor Geral.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `request_id`, `transport`, `vehicle_id` | Id, code, Id? | Veículo da empresa exige vínculo com a frota | Preservar a atribuição na aprovação |
| `stage`, `valid_from`, `valid_until` | code, Instant, Instant? | `common`, `transfer` ou `execution`. Vigência com fim exclusivo e sem sobreposição por etapa. | O transporte efetivo considera também o período da viagem. Aceitar troca no mesmo dia. |
| `replaces_id`, `reason`, `actor_id`, `recorded_at` | Id?, text?, Id, Instant | Na substituição, exigir referência à atribuição da etapa, justificativa, autor e instante | Versionar sem apagar trechos nem quilômetros anteriores |

#### `usage_entries`

Registra a distribuição diária da quilometragem de cada veículo entre projetos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `request_id`, `vehicle_id`, `day`, `project_id` | Id, Id, Date, Id | Total diário único por solicitação, veículo e projeto | A atribuição deve cobrir pelo menos parte desse dia. Consolidar etapas do mesmo veículo sem duplicação. |
| `km` | Distance | Valor não negativo | Nunca altera o hodômetro atual |

#### `allowances`

Mantém as decisões individuais sobre verbas separadas do estado da viagem.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `request_id`, `employee_id` | Id, Id | Vínculo com um participante, único por solicitação vigente e beneficiário | A migração preserva as revisões anteriores |
| `requested_cents`, `reviewed_cents`, `final_cents` | Money, Money?, Money? | Pedido, revisão da Logística e valor originalmente autorizado pelo Financeiro | Manter `null` enquanto pendente. Preservar a autorização original ao complementar ou prestar contas. |
| `logistics_state`, `finance_state`, `settlement_state` | code, code, code | Decisões independentes. Prestação `not_required`, `pending` ou `recorded` | Apenas a prestação válida fornece o valor utilizado ao Rateio |
| `current_settlement_id` | Id? | Apontar para a revisão vigente da própria verba | Manter versões anteriores para conferência |

#### `allowance_events`

Mantém a sequência de decisões sobre o valor da verba.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `allowance_id`, `stage`, `decision`, `amount_cents` | Id, code, code, Money? | Uma decisão final do Financeiro por avaliação ativa | Preservar os valores anteriores a cada revisão |
| `actor_id`, `at`, `reason` | Id, Instant, text? | Autor e instante nas novas decisões. Motivo obrigatório no ajuste e na reprovação pelo Financeiro. | Aprovação integral dispensa motivo |

#### `allowance_supplements`

Registra cada complemento autorizado pelo Financeiro sem substituir a decisão individual anterior.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `allowance_id`, `amount_cents` | Id, Money | Verba aprovada ou ajustada e valor adicional positivo | Somar ao autorizado apenas uma vez por comando |
| `authorized_by`, `authorized_at` | Id, Instant | Exigir `allowance.decide` na mesma empresa | Preservar evidência da autorização antes de aceitar uso excedente |

#### `allowance_settlements`

Preserva revisões da prestação de contas de cada beneficiário, inclusive uso integral ou igual a zero.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `allowance_id`, `sequence`, `previous_id` | Id, integer, Id? | Sequência única por verba. Vincular substituições à revisão anterior. | Não sobrescrever a revisão usada em um relatório |
| `authorized_cents`, `used_cents` | Money, Money | Autorização original mais complementos vigentes. Exigir `0 ≤ used_cents ≤ authorized_cents`. | Zero informado é diferente de ausência. A fonte do Rateio é `used_cents`. |
| `returned_cents`, `return_note` | Money?, text? | Total efetivamente devolvido informado pelo Financeiro até esta revisão. Quando presente, exigir `0 ≤ returned_cents ≤ authorized_cents − used_cents` | Registro informativo do processo externo. Não abater novamente o valor devolvido. |
| `recorded_by`, `recorded_at` | Id, Instant | Usuário com `settlement.write` e horário do servidor | Auditar alterações de uso e de devolução separadamente |

#### `shipments`

Mantém os dados dos materiais antes da emissão do protocolo.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `request_id`, `sender_id`, `recipient_id` | Id, Id, Id | Um envio por solicitação. Contas ativas da mesma empresa no envio. | Na criação direta, o Gestor Geral pode indicar outro remetente. Manter a autoria em `requests.created_by`. |
| `transport_need`, `shipment_notes` | text, text? | Necessidade de transporte obrigatória | Anexos opcionais por meio do cadastro de arquivos |

#### `shipment_items`

Registra a quantidade e a posição de cada material na lista de envio.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `shipment_id`, `ordinal`, `description`, `quantity` | Id, integer, text, integer | Posição única no envio e quantidade positiva | Enviar pelo menos um item |

#### `protocols`

Registra o envio aprovado e a confirmação de recebimento pelo destinatário.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `shipment_id`, `issued_at`, `document_id` | Id, Instant, Id? | Um protocolo por envio aprovado | Gerar o documento somente a partir da revisão aprovada |
| `received_at`, `received_by` | Instant?, Id? | Ambos ausentes ou preenchidos juntos uma única vez | A confirmação deve partir do destinatário |
| `attachment_ids`, `creator_id` | Id[], Id | Somente versões validadas dos anexos do envio aprovado e autor original | Preferir associação tipada por anexo. O protocolo não expõe a solicitação inteira. |

<a name="sgi-4-5"></a>

### 4.5 — Abastecimentos, prévias e relatórios confirmados

#### `allocation_settings`

Registra a primeira competência aberta da empresa e a confirmação do efeito sobre os custos anteriores.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `first_open_month`, `configured_by`, `configured_at` | Date, Id, Instant | Dia 1 do mês inicial. Uma configuração por empresa, definida pelo Gestor Geral. | Exigir antes da primeira prévia de Rateio |
| `excluded_count`, `excluded_cents`, `exclusion_digest`, `acknowledged_at` | integer, Money, text?, Instant? | Quantidade e total das manutenções anteriores. Com exclusões, exigir identificação do conjunto e aceite explícito. | Revalidar o conjunto no commit. Preservar as referências e o histórico das despesas excluídas. |

#### `fuel_imports`

Identifica o arquivo de origem e o resultado do parser.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `file_id`, `digest`, `parser_version` | Id, text, text | Digest original único na empresa | O replay do mesmo arquivo retoma a importação existente |
| `state`, `row_count` | code, integer | Contar todas as linhas de origem | Incluir as exceções de parsing |
| `reconciled_at`, `raw_purged_at` | Instant?, Instant? | Contar o prazo do bruto a partir da conciliação concluída, sujeito às exceções da § 4.8. | Após descarte, conservar o digest e a identidade lógica da fonte para reconhecer reimportações. |

#### `fuel_rows`

Preserva as linhas normalizadas e a rastreabilidade da origem. A guarda do conteúdo bruto segue a § 4.8.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `import_id`, `ordinal`, `raw_ref` | Id, integer, text? | Posição única da linha de origem na importação | Referenciar o bruto enquanto retido. Depois do expurgo, localizar a evidência por importação, posição, digest e valores conciliados. |
| `plate`, `filled_at`, `source_zone`, `amount_cents`, `driver_km` | text, Instant, text, Money, Distance? | Após o parsing, todos os valores são obrigatórios, exceto a leitura de km | Se o parsing falhar, preservar a referência ao registro bruto e a exceção |
| `vehicle_id`, `canonical_fill_id`, `state` | Id?, Id?, code | Vínculos dentro da mesma empresa | Gravar as correções manuais e bloquear a confirmação enquanto houver linhas do período sem resolução |

#### `fuel_matches`

Registra as possíveis duplicidades e a decisão do Gestor Geral.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `left_row`, `right_row` | Id, Id | Par ordenado e único de linhas distintas | Comparar linhas de arquivos diferentes |
| `verdict`, `canonical_fill_id`, `actor_id`, `decided_at` | code, Id?, Id?, Instant? | Pending, same ou distinct | Rastrear a relação entre todas as linhas e os custos contabilizados |

#### `fills`

Representa um abastecimento contabilizado.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `source_row_id`, `vehicle_id`, `day`, `amount_cents` | Id, Id, Date, Money | Uma linha de origem canônica, com veículo e dia civil explícitos | Não lançar duplicidades ainda em análise |

#### `reports`

Identifica um intervalo de relatório com versionamento próprio.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `start`, `end`, `current_version_id` | Date, Date, Id? | Início ≤ fim, com as duas datas inclusas | A versão indicada deve pertencer ao relatório. Relatórios distintos podem ter períodos sobrepostos. |
| `revision_required` | boolean | Derivado das pendências financeiras ainda sem versão substituta | Sinalizar o relatório vigente enquanto aguarda nova confirmação do Gestor Geral |

#### `report_revision_requirements`

Relaciona uma mudança financeira a cada relatório do SGI atingido, inclusive em períodos sobrepostos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `report_id`, `base_version_id`, `source_kind`, `source_id`, `source_revision` | Id, Id, code, Id, Revision | Deduplicar por relatório, versão de origem e revisão da fonte | Identificar inclusões, remoções e mudanças de data, custo ou distribuição. Excluir fechamentos históricos do Bubble. |
| `detected_at`, `resolved_version_id` | Instant, Id? | Resolver somente com versão confirmada do mesmo relatório que contemple a mudança | Preservar a versão anterior e demais pendências ainda não atendidas |

#### `previews`

Mantém o cálculo editável antes da confirmação.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `report_id`, `base_version_id`, `revision` | Id, Id?, Revision | Versão de base obrigatória na revisão | Manter a proteção contra edições simultâneas |
| `input_digest`, `state` | text, code | Reavaliar mudanças nas fontes | A prévia se torna imutável após a confirmação |

#### `report_versions`

Preserva os resultados confirmados e importados independentemente dos dados de entrada atuais.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `report_id`, `sequence`, `origin` | Id, integer, code | Sequência única por relatório | SGI ou histórico do Bubble |
| `confirmed_at`, `confirmed_by`, `snapshot_digest` | Instant?, Id?, text | Novas versões exigem autor e instante da confirmação | Identificar explicitamente os metadados desconhecidos do legado como pendentes |
| `pdf_id`, `xlsx_id` | Id?, Id? | Vincular os dois arquivos à mesma versão | Validar os dois arquivos em staging privado e publicar o par definitivo uma única vez, após conferir tamanho e integridade (§ 12.3) |

#### `allocation_lines`

Armazena a parcela de uma fonte atribuída a um projeto em uma prévia ou versão.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `preview_id`, `version_id` | Id?, Id? | Vínculo com exatamente uma prévia ou versão | Criar uma cópia imutável na confirmação |
| `category`, `source_id`, `day`, `source_cents` | code, Id, Date, Money | Fonte tipada por categoria | Permitir referências originais do legado nas linhas importadas |
| `project_id`, `weight`, `initial_cents`, `amount_cents` | Id?, Decimal?, Money, Money | Exigir projeto para confirmar dados novos | Cada combinação de fonte e projeto deve ser única na prévia ou versão. Conciliar por fonte. |
| `method`, `km`, `adjusted_by` | code, Distance?, Id? | Registrar a origem das distâncias inferidas | Permitir ajustes manuais apenas nas prévias |
| `source_revision`, `settlement_id`, `event_day` | Revision, Id?, Date | Para verbas, vincular a prestação exata. Registrar vigência e revisão de cada fonte. Para novos cálculos, `source_cents = used_cents` da prestação em cada fonte de verba. | Reconstruir o lançamento sem consultar o cadastro atual |
| `project_code`, `project_label`, `client_label`, `sort_key` | text, text, text, text | Congelar no snapshot confirmado. Usar “Interno” para projetos internos. | Ordem pelo código normalizado e ID imutável. Preservar dados originais das versões legadas. |

<a name="sgi-4-6"></a>

### 4.6 — Notificações, auditoria e migração

#### `notifications`

Mantém o estado da notificação no aplicativo por destinatário.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `recipient_id`, `event_key`, `subject_ref` | Id, text, text | Combinação única de destinatário e evento | Ao abrir, identificar o registro de destino pelo tipo |
| `occurred_at`, `read_at` | Instant, Instant? | Não lida até a confirmação de leitura | O link não concede permissões |

#### `command_receipts`

Preserva a evidência de idempotência dos comandos independentemente da tela atual.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `actor_id`, `operation`, `key_digest` | Id, code, text | Chave única por autor, operação e escopo | Manter os comandos globais em um registro separado da plataforma |
| `input_digest`, `result_ref`, `expires_at` | text, Id?, Instant | Conferir o payload canônico antes do replay | Verificar novamente a autorização de acesso ao resultado antes de retorná-lo |

#### `deliveries`

Acompanha de forma persistente as tarefas de notificação e processamento de documentos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `event_key`, `recipient_id`, `channel`, `version_id` | text, Id?, code, Id? | Unicidade por evento, destinatário, canal e versão aplicável | No Rateio, fixar conta e versão. Para vacância, usar chave específica por evento e canal antes de haver destinatário. |
| `state`, `attempts`, `last_error_code` | code, integer, code? | Não armazenar secrets no estado de falha | Realizar os retries independentemente das gravações de negócio |
| `employee_id`, `address_ref`, `corporate_email_revision` | Id?, text?, Revision? | No Rateio, exigir o colaborador da conta. Fixar a referência protegida e a revisão do endereço antes do envio. | Ausência de verificação mantém a obrigação sinalizada sem remessa. Validar a revisão a cada tentativa e na abertura do link. Não expor o endereço no log. |
| `audience`, `actor_id`, `delivery_mode` | code, Id?, code | Destino individual, Gestor Geral vigente ou Superadmin para alertas agregados da plataforma. Modos `in_app`, `email`, `attachments` ou `secure_link`. | `waiting_for_lead` preserva o evento sem consumir tentativa. Ver § 11.2. |
| `eligible_since`, `provider_message_ref` | Instant?, text? | Medir desde que a entrega estiver devida e elegível. Preservar a referência do provedor quando disponível. | Pausar a contagem em espera por titular ou verificação. Não reiniciar a contagem a cada tentativa. Conciliar resultado incerto antes de repetir (§ 11.2). |

#### `report_delivery_access`

Limita o acesso excepcional aos arquivos de uma versão cuja entrega por anexos excedeu os limites.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `delivery_id`, `recipient_id`, `version_id`, `handle_digest` | Id, Id, Id, text | Vincular cada autorização à entrega elegível, ao destinatário, à revisão do destino da entrega e à versão do relatório. Em endereço compartilhado, a mesma referência opaca pode corresponder a autorizações individuais distintas. | Exigir autenticação e elegibilidade vigente a cada download. Sem permissão geral de exportação. |
| `issued_at`, `expires_at`, `revoked_at` | Instant, Instant, Instant? | Expirar 7 dias (168 h) após a emissão. Recusar se revogado ou se `agora >= expires_at`. Sem prorrogação por uso (§ 12.3). | Registrar acessos e downloads. Não registrar o token de acesso em claro. |

#### `audit_events`

Acrescenta evidências de segurança e de alterações de negócio ao histórico.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `actor_ref`, `action`, `target_ref`, `occurred_at` | text, code, text, Instant | Append only | Registrar as chaves tipadas e os resultados, sem incluir secrets |
| `correlation_id`, `revision_ref` | Id, text? | Associar ao comando | Separar o histórico global de alterações em empresas dos dados dos tenants |
| `vehicle_id`, `reason`, `changes` | Id?, text?, lista de alterações | Referenciar o veículo quando aplicável. Exigir motivo preenchido para exclusão. | Uma alteração por campo com valores anterior e posterior, inclusive ao criar e excluir |

Formato de cada elemento de `changes`, validado pelo servidor. Manter a trilha append-only mesmo após revogação da conta.

| Chave | Tipo | Contrato |
| --- | --- | --- |
| `field` | text | Nome de campo da allowlist da entidade. Para vínculos e arquivos, guardar IDs e revisões. |
| `before`, `after` | valor tipado ou null | Escalar, data ISO ou lista de IDs conforme o campo. Em criação, `before = null`. Na exclusão lógica, registrar a transição e a revisão preservada. Excluir credenciais, OTP e conteúdo binário. |

#### `migration_runs`

Identifica uma carga de dados de origem que pode ser reproduzida.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `manifest_digest`, `mapping_version`, `state` | text, text, code | Restrita a uma única empresa aprovada | Preservar as exceções e as evidências de replay |

#### `migration_links`

Permite rastrear objetos, vínculos e arquivos da origem até seus destinos.

| Campo | Tipo lógico | Constraint | Observações |
| --- | --- | --- | --- |
| `run_id`, `source_type`, `legacy_id`, `source_unit` | Id, text, text, text? | Manter as chaves de origem como texto | Incluir o ambiente de origem na identificação do manifesto |
| `target_type`, `target_id`, `unit_id`, `transform`, `outcome` | text, Id?, Id?, text, code | Mapeamento estável entre origem e destino nas diferentes execuções | Permitir divisões e fusões explícitas de registros. Um destino sem resolução impede a conciliação. |

<a name="sgi-4-7"></a>

### 4.7 — Resumo das relações entre entidades

| Entidade A | Cardinalidade | Entidade B | Regra de integridade |
| --- | --- | --- | --- |
| Empresa | One to many | Unidades, ativações e registros operacionais | Uma empresa por tenant, com filiais representadas como unidades |
| Identidade | One to many | Contas nas empresas | Um e-mail e uma senha. No máximo uma conta por empresa e identidade. |
| Colaborador | One to zero or one | Conta | Associação exclusiva entre colaborador e conta na empresa |
| Conta | Many to many | Grupos por meio de vínculos | Revogar cada via de acesso de forma independente |
| Grupo | Many to many | Permissões por meio de grants | Cada grant mantém seu próprio escopo |
| Empresa | One to many | Atribuições de Admin | Pelo menos um Admin ativo após a ativação inicial, independente dos grupos |
| Empresa | Zero or one | Gestor Geral ativo | Um grupo protegido e até um titular da matriz |
| Cliente | One to many | Projetos externos | Um cliente por projeto externo. Projeto interno não admite cliente. |
| Veículo | Many to many | Projetos por vigência | Resolver pelo dia do custo, inclusive após transferência |
| Veículo | One to many | Versões de placa e unidade | Não confundir a placa reaproveitada com o ID do veículo |
| Unidade | One to many | Veículos | A transferência preserva o histórico anterior |
| Veículo | One to many | Planos, serviços, leituras e documentos | Somente uma leitura manual altera a quilometragem atual |
| Solicitação | Many to many | Colaboradores e projetos | Usar joins distintos para participantes e projetos |
| Solicitação | One to many | Verbas, eventos e registros de uso | Decisão por colaborador e uso por projeto e dia |
| Solicitação | One to many | Atribuições de transporte | Um histórico por etapa, inclusive substituições |
| Verba | One to many | Eventos, complementos e prestações | Separar valor autorizado, utilizado e devolvido |
| Relatório | One to many | Pendências de revisão | Cada relatório do SGI com alteração financeira obrigatória na versão vigente exige nova confirmação |
| Solicitação | One to zero or one | Envio de materiais | Um envio comporta vários itens e no máximo um protocolo emitido |
| Importação | One to many | Linhas de abastecimento | Duplicidades confirmadas apontam para um único abastecimento canônico |
| Relatório | One to many | Prévias e versões | No máximo uma versão vigente por relatório |
| Prévia ou versão | One to many | Linhas de rateio | Cada linha pertence a exatamente um registro |
| Chave de origem | Many to many | Registros de destino por meio dos vínculos de migração | Conciliar divisões, fusões, arquivos e mapeamentos de unidades |

<a name="sgi-4-8"></a>

### 4.8 — Retenção e exclusão

Aplicar a política central de retenção a todas as empresas. Os prazos operacionais abaixo foram aprovados na decisão 3. Antes de processar dados reais, Marconi Vital valida as hipóteses legais e contratuais por categoria, os prazos aplicáveis, os locais de processamento e cópia, os acessos e a forma de descarte. Suspensão ou desativação não antecipa expurgo.

Distinguir registros de acesso à aplicação dos logs técnicos de erro. Verificar a incidência do [art. 15 do Marco Civil da Internet](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm#art15) e as condições de término e conservação dos [arts. 15 e 16 da LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm#art15). A política de produto depende dessa validação para aplicação a dados reais.

| Tipo de dado | Prazo de retenção | Método de exclusão ou preservação | Evento ou restrição |
| --- | --- | --- | --- |
| Empresa e unidades | Exclusão da empresa proibida | Suspender e preservar | F06 e RN12 |
| Identidade, vínculo, conta e evidências de sessão | Conforme finalidade e obrigação aplicável. Quantificar por categoria antes dos dados reais. | Revogar acesso imediatamente quando devido. Minimizar, eliminar ou anonimizar ao final da guarda autorizada. | Separar evidências necessárias de segredos e tokens. |
| Veículos, manutenções, planos preventivos e leituras | Vigência do contrato e prazo legal aplicável | Exclusão lógica, com vínculos e revisões preservados. Sem cascata. | RN05–RN07 e RN14 |
| Relatórios, fechamentos, verbas, decisões, prestações e comprovantes financeiros | Prazos fiscais e contábeis aplicáveis | Preservar valores, originais, atribuições e versões imutáveis. | F01, F03 e F05 |
| Auditoria | Mesmo prazo do registro auditado | Preservar autor, ação, instante e alterações. Proteger evidências mesmo em exclusão lógica. | RN14 e demais ações auditáveis |
| Logs de erros técnicos | 90 dias a partir do evento | Registrar apenas dados técnicos necessários à investigação. Eliminar ao vencer. | Inclui rastreamento externo. Nunca enviar segredos ou documentos. |
| Registros de acesso à aplicação | 6 meses a partir do acesso, conforme aplicabilidade legal | Acesso restrito, separado do diagnóstico de falhas. | Validar abrangência antes do uso de dados reais. |
| Uploads temporários sem vínculo definitivo | 24 h da reserva | Expirar a reserva e remover o objeto transitório sem permitir reaproveitamento. | Não apagar arquivos vinculados, originais do acervo ou evidências sob guarda. |
| CSV bruto e cópias brutas de linhas | 90 dias após a conciliação concluída | Eliminar o bruto no vencimento, mantendo fingerprint, referência à linha, valores normalizados, decisões e evidência de reimportação. | Um lote não conciliado não inicia o prazo. Preservar o resultado financeiro pelo prazo próprio. |
| Cópias independentes de arquivos e manifesto | Janela móvel inicial de 30 dias | Criptografar, restringir, verificar e rotacionar as cópias. | Não confundir com a janela de PITR do banco (§ 10.4). |
| Protocolos operacionais, demais lotes, exceções, vínculos de migração e registros de entrega | Aplicar o prazo do registro associado quando integrarem sua evidência. Validar prazos autônomos antes dos dados reais. | Restringir consulta e preservar a capacidade de conciliação. | Não replicar o bruto em logs. |

Suspender o descarte no escopo de obrigação de guarda, investigação ou preservação de evidência. Registrar fundamento, responsável, alcance, revisão e liberação. No vencimento, conferir exceções, eliminar ou anonimizar conforme a finalidade e auditar o resultado sem reproduzir o conteúdo descartado. Após restauração, reaplicar os descartes e as revogações antes de reabrir acessos.

---

*Confidencial — SGI*

## § 5 — API Design & Contracts

→ Cross-reference: Business PRD § 5 — Operações de aplicação e integrações / § 2 — Funcionalidades centrais / § 4 — Modelo de dados <a name="sgi-5"></a>

As tabelas apresentam uma **proposta** de contrato HTTP para os recursos em `/api/v1`. O path REST e a versão estão sujeitos a validação. Um adapter pode alterar o transporte desde que preserve as operações, validações e resultados descritos a seguir.

<a name="sgi-5-1"></a>

### 5.1 — Convenções comuns

| Aspecto | Contrato |
| --- | --- |
| Prefixo e identificadores | Paths relativos a `/api/v1`. Antes da sessão, o código seleciona a empresa no login, na ativação e na recuperação. Os IDs nas rotas não comprovam titularidade. Somente rotas isoladas da plataforma aceitam a indicação explícita da empresa de destino. |
| Autenticação | Operações internas exigem conta vigente, empresa ativa, dependências dos módulos habilitadas e a condição de acesso (§ 6). A condição `+ lead` exige que a conta seja a do Gestor Geral vigente da matriz, além da permissão indicada. As ações do bloco protegido do Admin seguem a § 6.3, inclusive o cadastro de colaboradores com RH desativado. Os fluxos anteriores à sessão aplicam as verificações de cada finalidade (§ 7). |
| Entrada | Usar JSON, exceto para os bytes dos arquivos. Adotar os tipos definidos em § 4 e os nomes de campos definidos em § 8. Rejeitar chaves desconhecidas, campos de autorização enviados pelo cliente, códigos inválidos e referências fora do escopo. Validar no servidor os formulários conforme o tipo selecionado. |
| Leituras | Retornar apenas os campos autorizados. Aplicar o escopo antes de filtrar, contar ou paginar. As listas aceitam `cursor?`, `limit?` e filtros da allowlist. Usar ordenação estável com o ID como critério de desempate. Vincular o cursor opaco à identidade de quem consulta, aos filtros e à ordenação. Propõem-se 25 registros por padrão e no máximo 100. |
| Gravações | Exigir a última `revision` observada para alterar um agregado existente. Comparar a revisão e autorizar a alteração na mesma transação. Retornar o ID e a revisão resultantes. Repetições sem alteração de uma confirmação de recebimento ou de um vínculo retornam o resultado já registrado. |
| Retry | Enviar `Idempotency-Key` nos comandos de criação, decisão, exclusão lógica, troca de veículo, complemento, prestação, confirmação e importação que admitam retry. Verificar autor, escopo do tenant ou da plataforma, operação e chave. Rever o acesso, retornar o resultado registrado para entradas idênticas e rejeitar entradas diferentes com a mesma chave. Propõe-se reter os resultados por 24 horas. Manter as constraints de unicidade de negócio por toda a vida do registro. |
| Status | `200` para leitura ou alteração aplicada, `201` para recurso novo e `202` para trabalho aceito ainda pendente. Enfileirar a entrega não confirma o recebimento do e-mail. Streams de arquivos usam o próprio content type e dispensam o wrapper JSON. |
| Processamento em background | A migração usa processamento em batch controlado, sem endpoint público. Somente as operações da plataforma gerenciam a ativação de empresas. |
| Rate limits | Aplicar a cada conta autenticada na empresa, salvo indicação de limite anterior à sessão ou para toda a empresa. Os limites de OTP da § 7.5 são obrigatórios. Os demais são propostas. Retornar `429` com `Retry-After`. Nos fluxos sensíveis, aplicar controles por identidade e por IP. |

| Categoria | Limite aplicável | Chave |
| --- | --- | --- |
| Login | 5 tentativas em 15 minutos por par de login e 30 por IP | Identificador da empresa e digest do e-mail normalizado, além do IP |
| Code | Até 5 tentativas por código de 6 dígitos, validade de 10 min, uso único e pelo menos 60 s entre envios. Limite adicional proposto de 3 envios por hora. | Empresa, finalidade e identidade ou contexto de plataforma isolado, além de IP |
| Read | 120 por minuto | Conta |
| Write | 30 por minuto | Conta |
| File | 10 reservas de upload e 30 aberturas protegidas por minuto | Conta |
| Import | 5 inícios em 10 minutos | Empresa |
| Close | 5 confirmações por minuto | Empresa |

<a name="sgi-5-2"></a>

### 5.2 — Acesso e sessões

| Method | Endpoint | Auth | Entrada e resultado | Rate limit |
| --- | --- | --- | --- | --- |
| POST | `/auth/login` | Pre-session | `{company_code,email,password}` → sessão de uma empresa ou `202` com `challenge_id` pendente para Admin | Login |
| POST | `/auth/challenges` | Pre-session | `{company_code,email,purpose}` com `activate` ou `recover` → confirmação genérica e handle do challenge | Code |
| POST | `/auth/challenges/{id}/resend` | Challenge | Substituir o código de acesso atual → mesma resposta genérica. Recusar desafios de destino corporativo | Code |
| POST | `/auth/challenges/{id}/verify` | Challenge | `{code}` → grant de configuração, vínculo confirmado, troca de identidade local ou sessão de Admin conforme a finalidade fixada pelo servidor. Recusar desafios de destino corporativo | Code |
| POST | `/auth/password` | Setup grant | `{password,confirmation}` → senha salva, login obrigatório | Write |
| POST | `/auth/refresh` | Renewal | Verificar o estado atual de revogação → sessão renovada | Write |
| POST | `/auth/logout` | Session | Revogar a sessão e remover o cookie → confirmação | Write |
| GET | `/me` | Session | Retornar a navegação permitida, as funcionalidades do dashboard e o status da empresa | Read |
| GET | `/me/corporate-email` | Session + own finance account | Consultar o próprio destino cadastrado, revisão e situação da verificação. Verificação individual por OTP (§ 7.6). | Read |
| POST | `/me/corporate-email/challenges` | Session + own finance account | `{corporate_email_revision}` → `202` com `challenge_id`, endereço mascarado e próximos prazos | Code |
| POST | `/me/corporate-email/challenges/{id}/resend` | Session + own finance account | Substituir o código da própria conta e do destino ainda vigente, respeitando o intervalo mínimo | Code |
| POST | `/me/corporate-email/challenges/{id}/verify` | Session + own finance account | `{code}` → confirmação do destino e instante. Não emitir sessão nem grant | Code |
| POST | `/platform/auth/login` | Pre-session | `{email,password}` → `202` com `challenge_id` exclusivo da plataforma após a validação da senha | Login |
| POST | `/platform/auth/challenges/{id}/resend` | Platform challenge | Substituir o OTP pendente do Superadmin | Code |
| POST | `/platform/auth/challenges/{id}/verify` | Platform challenge | `{code}` → sessão exclusiva da plataforma após as duas verificações | Code |
| GET | `/me/events` | Session | Sinais privados de revogação da sessão atual, sem dados da empresa | Read |

<a name="sgi-5-3"></a>

### 5.3 — Administração da empresa e consultas restritas ao escopo

| Method | Endpoint | Auth | Entrada e resultado | Rate limit |
| --- | --- | --- | --- | --- |
| GET, POST | `/units` | `company.admin` | Listar ou criar unidades da empresa conforme § 8.4 | Read / Write |
| PATCH | `/units/{id}` | `company.admin` | Atualizar os campos permitidos da unidade sem mudar a empresa | Write |
| GET, POST | `/departments` | `company.admin` | Listar setores da empresa ou criar setor ativo com `{name}`. Atribuir o identificador no servidor, sem permitir marcar Financeiro. | Read / Write |
| POST | `/departments/{id}/deactivations` | `company.admin` | `{revision}` → desativar setor não protegido da empresa e preservar histórico. Revalidar versão, empresa e proteção no commit. | Write |
| GET, POST | `/accounts` | `company.admin` | Listar contas do escopo com avisos de permissões do Financeiro ou vincular um colaborador a uma identidade | Read / Write |
| PATCH | `/accounts/{id}` | `company.admin` | Ativar ou desativar só o vínculo interno. Proteger o último Admin ativo. | Write |
| POST | `/accounts/{id}/identity-changes` | `company.admin` | `{revision,email}` → solicitar a verificação do novo endereço. Retornar ao Admin apenas a situação pendente. A substituição depende da § 7.6 | Write + Code |
| PUT, DELETE | `/accounts/{id}/administrator` | `company.admin` | Nomear ou remover Admin em operação própria, com revisão, verificação do último ativo e auditoria | Write |
| GET | `/permissions` | `company.admin` | Consultar o catálogo interno apenas com os escopos válidos | Read |
| GET, POST | `/groups` | `company.admin` | Listar grupos da empresa ou criar um grupo com permissões iniciais | Read / Write |
| PATCH | `/groups/{id}` | `company.admin` | Alterar o nome ou substituir o conjunto de permissões. Gerenciar os vínculos separadamente. | Write |
| POST | `/groups/{id}/deactivations` | `company.admin` | `{revision}` → desativar grupo personalizado, encerrar vínculos e revogar seus grants | Write |
| GET | `/groups/{id}/members` | `company.admin` | Retornar os membros atuais de um grupo | Read |
| PUT, DELETE | `/groups/{id}/members/{accountId}` | `company.admin` | Assegurar o vínculo da conta da empresa com o grupo ou revogar somente essa associação | Write |
| GET | `/selectors/{kind}` | Autorização da operação de origem | Projeção mínima de colaborador, setor, conta, cliente, veículo, município, unidade, catálogo, projeto ou verba habilitada para o comando. Para projeto, incluir ID, código, nome e cliente ou “Interno”. Para novas seleções, devolver apenas setores e opções de catálogo ativos da empresa, sem restringir modalidade pelo tipo de veículo. | Read |
| GET, POST | `/employees` | `company.admin` ou `employee.read` / `employee.write` conforme o método | Listar ou cadastrar colaboradores sem provisionar contas. O Admin atua mesmo com RH inativo. | Read / Write |
| GET, PATCH | `/employees/{id}` | `company.admin` ou `employee.read` / `employee.write` conforme o método | Consultar ou editar cadastro. Login e grupos ficam em `/accounts` e `/groups`. | Read / Write |
| PUT | `/groups/{id}/lead` | `company.admin` | `{revision,expected_member_id,next_member_id}` → designar, substituir ou deixar o cargo vago atomicamente | Write |
| GET, POST | `/clients` | `company.admin` ou `client.manage` | Listar ou cadastrar cliente da própria empresa | Read / Write |
| PATCH | `/clients/{id}` | `company.admin` ou `client.manage` | Atualizar nome sem reescrever snapshots | Write |
| GET, POST | `/projects` | `company.admin` ou `project.manage` | Listar ou cadastrar projeto interno ou de cliente | Read / Write |
| PATCH | `/projects/{id}` | `company.admin` ou `project.manage` | Revalidar unicidade e proibir reclassificação após o primeiro uso | Write |
| GET, POST | `/vehicle-catalogs/{kind}` | `company.admin` | Listar ou acrescentar opção de tipo ou propriedade | Read / Write |
| PATCH | `/vehicle-catalogs/{kind}/{id}` | `company.admin` | Atualizar rótulo ou desativar opção preservando o histórico | Write |
| GET | `/audit-events` | `company.admin` ou `audit.read` | Consultar logs de frota e manutenção por alvo, período, autor ou ação. Aplicar o escopo da empresa. | Read |

<a name="sgi-5-4"></a>

### 5.4 — Logística e Financeiro

| Method | Endpoint | Auth | Entrada e resultado | Rate limit |
| --- | --- | --- | --- | --- |
| GET | `/requests` | `request.read` | Filtrar por período, status operacional e status da verba, no escopo do solicitante ou da empresa | Read |
| GET | `/requests/{id}` | `request.read` | Revisão da solicitação, envolvidos e campos de decisão permitidos | Read |
| POST | `/requests` | `request.create` | Envio conforme § 8.1 → pendência ou aprovação direta determinada pelo servidor para o Gestor Geral | Write |
| POST | `/requests/{id}/resubmissions` | `request.create` + owner | Corrigir solicitação devolvida com os campos previstos em § 8.1 → mesmo ID e próxima revisão | Write |
| POST | `/requests/{id}/decisions` | `request.review` + lead | Transporte, valores revisados ou motivo → resultado operacional e protocolo quando aplicável | Write |
| POST | `/requests/{id}/transport-replacements` | `request.review` + lead | `{revision,assignment_id,vehicle_id,effective_at,reason}` → substituir por etapa, preservando a atribuição anterior | Write |
| PUT | `/requests/{id}/final-date` | `request.review` + lead | `{revision,final_date}` → concluir sem previsão ou antecipar o término pela Logística, inclusive sem Rateio | Write |
| PUT | `/requests/{id}/extension` | `request.review` + lead | `{revision,extended_until}` → prorrogar e atualizar o intervalo efetivo e as prévias afetadas | Write |
| PUT | `/requests/{id}/usage/{day}/{vehicleId}` | `trip.usage` + lead | Substituir os lançamentos por projeto da data e do veículo → quilometragem diária conciliada | Write |
| GET | `/protocols` | `protocol.read` + party | Retornar apenas os envios em que o usuário é remetente ou destinatário | Read |
| GET | `/protocols/{id}` | `protocol.read` + party | Documento, autor, partes, anexos específicos do envio e estado do recebimento. Omitir a solicitação completa e os dados financeiros. | Read |
| PUT | `/protocols/{id}/receipt` | `protocol.receive` + recipient | Registrar uma única vez com a identidade autenticada e o horário do servidor | Write |
| GET | `/allowances` | `allowance.decide` | Retornar pendências individuais com o contexto da viagem e o valor revisado | Read |
| GET | `/allowances/{id}` | `allowance.decide` | Retornar o beneficiário selecionado e o histórico de valores | Read |
| POST | `/allowances/{id}/decisions` | `allowance.decide` | Formulário do Financeiro (§ 8.1) → decisão individual, valor autorizado quando aplicável e estado da prestação. Somente o uso registrado entra no Rateio | Write |
| POST | `/allowances/{id}/supplements` | `allowance.decide` | `{revision,amount_cents}` → autorizar complemento positivo, sem substituir a decisão inicial | Write |
| GET | `/settlements` | `settlement.read` | Listar prestações e pendências por beneficiário e competência | Read |
| GET | `/allowances/{id}/settlements` | `settlement.read` | Consultar autorização, complementos, uso, devolução registrada e histórico | Read |
| POST | `/allowances/{id}/settlements` | `settlement.write` | `{revision,used_cents,returned_cents?,return_note?}` → prestar contas ou substituir por nova revisão, conferir o total autorizado e sinalizar impactos | Write |

<a name="sgi-5-5"></a>

### 5.5 — Frota e manutenção

| Method | Endpoint | Auth | Entrada e resultado | Rate limit |
| --- | --- | --- | --- | --- |
| GET | `/vehicles` | `fleet.read` | Listar ativos por placa, unidade, projeto, cliente, classificação interna ou município no escopo | Read |
| POST | `/vehicles` | `fleet.write` | Cadastrar veículo conforme § 8.0 | Write |
| GET | `/vehicles/{id}` | `fleet.read` | Cadastro do veículo com a unidade atual e referências aos documentos permitidos | Read |
| PATCH | `/vehicles/{id}` | `fleet.write` | Alterar dados cadastrais, unidade ou vínculos com projetos e preservar o histórico | Write |
| POST | `/vehicles/{id}/deactivations` | `fleet.delete` | `{revision,reason}` → bloquear se houver atribuição futura ou vigente, senão excluir logicamente com auditoria e avisos | Write |
| GET | `/vehicles/{id}/history` | `fleet.read` | Retornar o histórico cronológico do veículo dentro do escopo | Read |
| POST | `/vehicles/{id}/documents` | `fleet.write` | Vincular um anexo validado ao veículo | Write |
| GET | `/vehicles/{id}/services` | `service.read` | Consultar serviços executados, planos e histórico aplicável | Read |
| POST | `/vehicles/{id}/services` | `service.write` | Gravar o serviço executado e o custo após verificar a unidade atual | Write |
| PATCH | `/services/{id}` | `service.write` | Corrigir os dados atuais do serviço, manter o histórico e recalcular o ciclo afetado | Write |
| POST | `/services/{id}/cancellations` | `service.delete` | `{revision,reason}` → verificar escopo, excluir logicamente, reavaliar ciclo e rateios, auditar e notificar | Write |
| POST | `/vehicles/{id}/plans` | `plan.write` | Definir o ciclo de um serviço preventivo | Write |
| PATCH | `/plans/{id}` | `plan.write` | Editar os intervalos após verificar novamente a unidade atual | Write |
| PATCH | `/vehicles/{id}/alert-settings` | `preventive.settings` + lead | Somente o Gestor Geral define a antecedência por veículo | Write |
| GET | `/preventive-alerts` | `preventive.alert` + lead | Listar os serviços vencidos e próximos do vencimento por veículo | Read |
| GET | `/meter-entries` | `meter.write` + lead | Listar valores mais recentes, leituras ausentes e histórico manual | Read |
| POST | `/meter-entries` | `meter.write` + lead | Lote de leituras manuais ou correções vinculadas conforme § 8.2 | Write |

<a name="sgi-5-6"></a>

### 5.6 — Abastecimentos e versões dos relatórios

| Method | Endpoint | Auth | Entrada e resultado | Rate limit |
| --- | --- | --- | --- | --- |
| GET | `/allocation-settings` | `allocation.manage` + lead | Consultar configuração ou simular `first_open_month` com contagem, custo total e digest das despesas anteriores | Read |
| POST | `/allocation-settings` | `allocation.manage` + lead | `{first_open_month,exclusion_digest?,acknowledge_exclusions?}` → registrar competência inicial após conferir o aceite e o conjunto | Write |
| POST | `/fuel-imports` | `allocation.manage` + lead | `{file_id}` → importação canônica e estado do processamento | Import |
| GET | `/fuel-imports/{id}` | `allocation.manage` + lead | Linhas, registros rejeitados, placas sem correspondência e possíveis duplicidades | Read |
| PUT | `/fuel-rows/{id}/vehicle` | `allocation.manage` + lead | `{vehicle_id}` → vínculo corrigido e recálculo | Write |
| PUT | `/fuel-matches/{id}/decision` | `allocation.manage` + lead | Decisão conforme § 8.3 → um ou dois abastecimentos contabilizados | Write |
| PUT | `/previews/{id}/requests/{requestId}/final-date` | `allocation.manage` + lead | `{final_date,revision,request_revision}` → mesma operação da Logística para data ausente, conferindo ambas as revisões | Write |
| POST | `/previews` | `allocation.manage` + lead | Exigir configuração inicial. Período → snapshot editável, datas sobrepostas e impedimentos ao fechamento | Write |
| GET | `/previews/{id}` | `allocation.manage` + lead | Exibir linhas originais e ajustadas, diferenças, impedimentos pendentes e revisão | Read |
| PATCH | `/previews/{id}` | `allocation.manage` + lead | Alterações da distribuição conforme § 8.3 → nova revisão e impedimentos ao fechamento | Write |
| POST | `/previews/{id}/confirmations` | `allocation.manage` + lead | Confirmar a revisão atual → versão imutável e estado da entrega | Close |
| POST | `/reports/{id}/revisions` | `allocation.manage` + lead | `{base_version_id}` → recalcular as fontes vigentes, apontar diferenças e incluir retroativos elegíveis sem duplicidade | Write |
| GET | `/reports` | `report.read` | Filtrar por período e retornar versões vigentes e fechamentos do legado. Para o Gestor Geral com `allocation.manage`, indicar os relatórios afetados e revisões pendentes | Read |
| GET | `/reports/{id}/versions/{versionId}` | `report.read` | Verificar o par relatório e versão. Retornar o snapshot com linhas somente para leitura. | Read |
| GET | `/reports/{id}/versions/{versionId}/exports/{format}` | `allocation.manage` + lead | Stream autenticado do PDF ou XLSX desta versão | File |
| GET | `/reports/{id}/versions/{versionId}/delivery-status` | `allocation.manage` + lead | Proposta de consulta do modo, integridade do par, estado agregado e última tentativa. Não expor endereço, destinatários ou segredo do link | Read |
| GET | `/report-deliveries/{handle}` | Session + recipient | Conferir a autorização vigente, registrar abertura e devolver o período, a versão e os nomes do par. Restringir ao conteúdo dessa entrega (§ 12.3) | Read |
| GET | `/report-deliveries/{handle}/files/{format}` | Session + recipient | Somente PDF ou XLSX da entrega excepcional. Conferir conta, versão, empresa, setor e validade a cada acesso (§ 12.3). | File |

<a name="sgi-5-7"></a>

### 5.7 — Arquivos, notificações e administração global

| Method | Endpoint | Auth | Entrada e resultado | Rate limit |
| --- | --- | --- | --- | --- |
| POST | `/files` | Session + parent write | `{purpose,parent_ref?,name,media_type,size_bytes}` → reserva por pai autorizado. Se o pai ainda não existir, exigir ação de criação correspondente e devolver referência opaca de rascunho (§ 12.2) | File |
| POST | `/files/{id}/completion` | Session + parent write | Validar titularidade, bytes e digest. Retornar `202` se a inspeção estiver pendente. Na repetição, devolver o estado atual sem duplicar vínculos ou inspeções. Aprovar só após inspeção limpa. Aguardar o pai definitivo em rascunhos (§ 12.2). | Write |
| GET | `/files/{id}/content` | Session + parent read | Revalidar objeto e acesso ao registro pai. Para protocolos, liberar às partes só o documento e os anexos do envio. Separar exportação e entrega de rateio (§ 5.6). | File |
| GET | `/notifications` | Session + recipient | Feed autorizado do usuário com indicação de notificações não lidas | Read |
| PUT | `/notifications/{id}/read` | Session + recipient | Marcar uma notificação como lida uma única vez | Write |
| GET, POST | `/platform/companies` | `platform.company` | Consultar o cadastro global ou registrar uma empresa conforme § 8.6 | Read / Write |
| PATCH | `/platform/companies/{id}` | `platform.company` | Somente nome e CNPJ | Write |
| POST | `/platform/companies/{id}/suspensions` | `platform.company` | Confirmar a empresa, revogar todas as suas sessões e preservar os dados | Write |
| POST | `/platform/companies/{id}/reactivations` | `platform.company` | Liberar novos acessos sem restaurar sessões antigas | Write |
| GET, PUT | `/platform/companies/{id}/modules` | `platform.company` | Consultar ou aplicar as funcionalidades contratadas, incluindo todas as dependências | Read / Write |
| POST | `/platform/companies/{id}/initial-administrator` | `platform.company` | Cadastro único da matriz e do primeiro colaborador com carga de setores e catálogos conforme § 8.6 → somente o status do provisionamento | Write |
| GET | `/platform/companies/{id}/storage-usage` | `platform.company` | Consumo agregado por empresa e alertas por faixa de capacidade do recurso, sem identificação ou abertura de objetos | Read |
| POST | `/internal/work/dispatch` | Credencial do scheduler | Aceitar apenas o evento agendado autenticado. Buscar o trabalho pendente na fila persistente. Quem faz a chamada não escolhe a empresa. | 1/min por scheduler |

<a name="sgi-5-8"></a>

### 5.8 — Exemplos de requisições e envelope padrão de resposta

Os identificadores e valores dos exemplos são fictícios. O servidor determina a identidade, a empresa, o autor da ação e o status resultante.

#### Envio de materiais

```json
{
  "kind": "materials",
  "origin": "5300108",
  "destination": "5101837",
  "departure_date": "2026-12-10",
  "departure_time": "07:30",
  "return_date": "2026-12-11",
  "project_ids": ["1d852634-d362-4706-b6c2-fd65d5948ef0"],
  "transport_need": "Compartimento fechado",
  "items": [{"description": "Caixa de ferramentas", "quantity": 2}],
  "recipient_account_id": "594ae894-e5c2-435a-a1a6-e7c248197a71"
}
```

#### Ajuste da verba de um colaborador

```json
{
  "revision": 2,
  "decision": "adjust",
  "final_cents": 12000,
  "reason": "Ajuste ao período de viagem aprovado"
}
```

#### Prestação de contas da mesma verba

Em `POST /api/v1/allowances/{id}/settlements`, o Financeiro registra uso de R$ 95,00 sobre R$ 120,00 autorizados. A devolução de R$ 25,00 ocorre fora do sistema. O Rateio considera 9.500 centavos uma única vez.

```json
{
  "revision": 3,
  "used_cents": 9500,
  "returned_cents": 2500,
  "return_note": "Devolução conferida pelo Financeiro"
}
```

#### Fechamento de viagem sem previsão de retorno

Em `PUT /api/v1/previews/{id}/requests/{requestId}/final-date`, incluir a revisão atual da prévia. Verificar se a viagem consta na prévia e continua sem previsão de retorno. Rejeitar datas anteriores à ida e revisões desatualizadas.

```json
{
  "revision": 7,
  "request_revision": 3,
  "final_date": "2026-02-02"
}
```

#### Sucesso e falha

```json
{
  "data": {"id": "3e338dc6-e5bd-430e-ac5a-838c0ae3adca", "revision": 1, "state": "pending"},
  "meta": {"request_id": "8b6ecde7-cff8-4018-8430-7bc7c42fefd8", "next_cursor": null},
  "error": null
}
```

```json
{
  "data": null,
  "meta": {"request_id": "bf7dc973-15de-4631-bf8b-f174352e9415"},
  "error": {
    "code": "PROJECT_REQUIRED",
    "message": "Select at least one project.",
    "fields": [{"path": "project_ids", "code": "MIN_ITEMS"}]
  }
}
```

Em listas, retornar um array em `data`. Na prévia autorizada, expor identificadores tipados dos impedimentos e as ações correspondentes. Usar códigos estáveis para localização das mensagens. As mensagens não podem revelar stack traces, credenciais nem a existência de registros fora do escopo.

<a name="sgi-5-9"></a>

### 5.9 — Catálogo de erros

| HTTP | Code | Message | Condição |
| --- | --- | --- | --- |
| 400 | `INVALID_INPUT` | Check the request format. | Body malformado, chave de entrada proibida ou cursor inválido |
| 401 | `AUTH_REQUIRED` | Sign in again. | Sessão ausente, expirada ou inválida |
| 401 | `INVALID_CREDENTIALS` | Unable to sign in. | Identidade ou senha inválida |
| 403 | `COMPANY_SUSPENDED` | Company access is suspended. | Conta verificada de empresa suspensa |
| 403 | `ACTION_FORBIDDEN` | Action unavailable. | Papel, vínculo do autor ou filial atual sem autorização |
| 403 | `FEATURE_DISABLED` | Feature unavailable. | Módulo, seção ou dependência inativa |
| 404 | `NOT_FOUND` | Record unavailable. | ID, arquivo ou versão inexistente ou fora do escopo |
| 409 | `STALE_REVISION` | Reload and review changes. | Atualização simultânea ou alteração no conjunto de fontes |
| 409 | `STATE_CONFLICT` | Action no longer applies. | Transição inválida ou repetição de uma decisão final com intenção diferente |
| 409 | `IDEMPOTENCY_CONFLICT` | Request key already used. | Mesma chave de comando com dados de entrada diferentes |
| 409 | `COMPANY_CODE_TAKEN` | Select another company code. | Código de empresa já registrado no cadastro global |
| 409 | `INITIAL_SETUP_COMPLETE` | Initial setup already completed. | Outro comando tenta provisionar um segundo administrador pela plataforma |
| 409 | `LEAD_CONFLICT` | Refresh the current lead. | Segundo titular ou titular esperado divergente. A vacância deliberada é válida. |
| 409 | `ACCOUNT_LINKED` | Employee already linked. | Conta duplicada na empresa autorizada |
| 409 | `DEPENDENCY_REQUIRED` | A required dependency is active. | Tentativa de remover um pré-requisito em uso |
| 409 | `LAST_ADMIN` | Keep an active administrator. | A operação removeria a atribuição inicial pendente ou deixaria a empresa já ativada sem Admin ativo |
| 409 | `WORK_PENDING` | Resolve pending operations. | Desativação de módulo ou seção com operações pendentes |
| 409 | `VEHICLE_ASSIGNED` | Complete or reassign the trip. | Exclusão de veículo ainda atribuído a viagem aprovada futura ou em curso |
| 409 | `PROJECT_IN_USE` | Create a new project. | Tentativa de trocar classificação ou cliente após a primeira movimentação |
| 409 | `SUPPLEMENT_REQUIRED` | Authorize the additional amount. | Uso superior à soma autorizada |
| 409 | `SETUP_REQUIRED` | Configure the first open month. | Primeira prévia sem configuração do Rateio |
| 409 | `CLOSING_BLOCKED` | Resolve the listed items. | Pendência de viagem, data final, decisão, prestação, abastecimento, km, projeto ou distribuição |
| 413 | `FILE_TOO_LARGE` | File exceeds the limit. | Tamanho acima do limite de bytes configurado |
| 415 | `FILE_TYPE_REJECTED` | Unsupported file. | Media type reprovado na validação |
| 422 | `FILE_UNSAFE` | File rejected. | Conteúdo malicioso detectado. Não vincular nem liberar o arquivo. |
| 422 | `PROJECT_REQUIRED` | Select at least one project. | Solicitação nova ou reenviada sem projeto |
| 422 | `VALIDATION_FAILED` | Review highlighted fields. | Campo, senha, justificativa, aceite, vínculo, valor, distância, atribuição ou arquivo inválido |
| 422 | `CHALLENGE_INVALID` | Check the code or request another. | Challenge inválido, expirado, reutilizado ou incompatível |
| 429 | `RATE_LIMITED` | Retry later. | Limite de requisições atingido |
| 500 | `SERVER_ERROR` | Unable to complete the operation. | Erro interno não tratado, com ID de correlação |
| 503 | `DEPENDENCY_UNAVAILABLE` | Service temporarily unavailable. | Serviço obrigatório indisponível antes da aceitação |

<a name="sgi-5-10"></a>

### 5.10 — Eventos de webhook

A v1 usa chamadas HTTPS de saída, SMTP no Auth e importações por arquivo. Não há webhook de entrada nem evento de pagamento definido.

---

*Confidencial — SGI*

## § 6 — Roles & Permission Matrix

→ Cross-reference: Business PRD § 1 — Visão geral / § 2 — Funcionalidades centrais / § 3 — Regras de negócio / § 10 — Definições encaminhadas ao TRD <a name="sgi-6"></a>

<a name="sgi-6-1"></a>

### 6.1 — Catálogo inicial de grupos (QA06)

Criar os modelos a seguir para cada empresa com base no [mapa de permissões do Figma](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-36620) e no PRD (§§ 1.2 e 2). Os identificadores pertencem ao catálogo interno proposto. Consultar os grants vigentes no momento da execução. Renomear um grupo deve preservar suas permissões efetivas.

| Modelo | Finalidade inicial | Escopo dos registros |
| --- | --- | --- |
| Solicitante | Criar, acompanhar e corrigir as próprias solicitações | Solicitante autenticado |
| Gestor Geral de Frotas e Logística | Centralizar as decisões exclusivas e a operação da frota | Empresa. Grupo reservado da matriz com zero ou um titular ativo. |
| Gerente local de Frotas e Logística | Consultar outras unidades e gerenciar a manutenção local | Todas as unidades para leitura. Unidade atual do veículo para gravação. |
| Avaliador do Financeiro | Decidir por beneficiário e autorizar complementos. Ler relatórios ou registrar prestação exige a permissão específica. | Empresa, com Controle de Gastos de Logística ativo |
| Consulta do Financeiro | Consultar versões confirmadas e históricas. O administrador também pode conceder `report.read` a outros grupos. | Empresa. O envio automático segue § 11.2. |
| Gerente de RH | Cadastrar, consultar e editar colaboradores, com ou sem login. Não provisionar usuários. | Empresa, com Cadastro de Colaboradores ativo |

<a name="sgi-6-2"></a>

### 6.2 — Matriz de permissões

| Ação do catálogo | Solicitante | Gestor Geral | Gerente local | Avaliador do Financeiro | Consulta do Financeiro | Gerente de RH |
| --- | --- | --- | --- | --- | --- | --- |
| `request.create` · criar e reenviar | Self | Own direct | — | — | — | — |
| `request.read` · listar e consultar detalhes | Self | Org | Org | — | — | — |
| `request.review` · decidir, definir transporte e revisar verbas | — | Lead | — | — | — | — |
| `trip.usage` · lançar quilômetros por projeto | — | Lead | — | — | — | — |
| `protocol.read` · consultar envio | Party | Party | Party | Party | Party | Party |
| `protocol.receive` · confirmar recebimento | To | To | To | To | To | To |
| `fleet.read` · consultar cadastro, histórico e documentos | — | Org | Org | — | — | — |
| `fleet.write` · cadastrar, transferir e gerenciar documentos | — | Org | — | — | — | — |
| `fleet.delete` · excluir veículo logicamente | — | Org | — | — | — | — |
| `service.read` · consultar histórico de serviços | — | Org | Org | — | — | — |
| `service.write` · registrar serviços executados | — | Org | Unit | — | — | — |
| `service.delete` · excluir manutenção logicamente | — | Org | — | — | — | — |
| `plan.write` · configurar intervalos preventivos | — | Org | Unit | — | — | — |
| `meter.write` · lançar e corrigir leituras | — | Lead | — | — | — | — |
| `preventive.settings` · configurar antecedência dos alertas por veículo | — | Lead | — | — | — | — |
| `preventive.alert` · consultar alertas de vencimento | — | Lead | — | — | — | — |
| `allowance.decide` · decidir e autorizar complementos | — | — | — | Org | — | — |
| `settlement.read` · consultar prestações | — | — | — | — | — | — |
| `settlement.write` · registrar ou corrigir uso e devoluções | — | — | — | — | — | — |
| `report.read` · consultar relatórios confirmados e históricos | — | Lead | — | — | Org | — |
| `allocation.manage` · gerenciar abastecimentos e prévias, confirmar, revisar e exportar | — | Lead | — | — | — | — |
| `employee.read` · consultar cadastro de RH | — | — | — | — | — | Org |
| `employee.write` · manter cadastro de RH | — | — | — | — | — | Org |
| `project.manage` · manter projetos | — | — | — | — | — | — |
| `client.manage` · manter clientes | — | — | — | — | — | — |
| `audit.read` · consultar auditoria veicular e de manutenção | — | — | — | — | — | — |

| Símbolo | Condição verificada pelo servidor |
| --- | --- |
| — | Este modelo não concede a permissão. Outro grupo elegível pode concedê-la. |
| Self / Own direct | O solicitante deve corresponder à conta da sessão. A criação pelo Gestor Geral designado segue a aprovação direta mesmo que ele também tenha a permissão de solicitante. |
| Org | Verificar a empresa da sessão e o módulo ou a seção exigida. |
| Unit | No momento de salvar, verificar se a unidade atual do veículo é uma filial autorizada para a ação. |
| Lead | Exigir a permissão do grupo correspondente e a condição de único Gestor Geral vigente da matriz da empresa. |
| Party / To | Somente o remetente e o destinatário podem consultar o envio. Apenas o destinatário pode confirmar o recebimento. Essas condições dependem da relação com o registro e do acesso habilitado a protocolos, independentemente do cargo. Não concedem acesso à solicitação de origem. |

Ao preparar uma solicitação, o solicitante pode buscar colegas, contas e projetos elegíveis nos seletores restritos. Retornar somente os campos necessários à seleção. Os seletores não concedem poderes de administração de RH, contas ou frota. O avaliador do Financeiro vê apenas o contexto da viagem necessário à análise de cada verba.

#### Concessões e limites do catálogo

A matriz registra as concessões iniciais. Atribuições protegidas do Admin constam na § 6.3. Ao habilitar o controle de gastos, propõe-se sinalizar ao Admin a ausência de grupos com permissão para registrar prestações, sem atribuir permissões automaticamente. Para grants adicionais sem grupo inicial aprovado, a matriz usa “—” e a ativação depende da atribuição explícita pelo Admin.

| Ação | Regra de concessão |
| --- | --- |
| `fleet.delete` | Inicialmente só no grupo do Gestor Geral. O Admin pode delegar a outros grupos em `Org`. `fleet.write` não inclui exclusão. |
| `service.delete` | Inicialmente só no grupo do Gestor Geral. Delegável em `Org` ou `Unit`. Revalidar a filial atual no commit. `service.write` não inclui exclusão. |
| `project.manage`, `client.manage`, `audit.read` | Admin tem acesso protegido. Cada ação é delegável a grupos da empresa em `Org`. `fleet.read` permite o histórico operacional, sem abrir o log completo. |
| `settlement.read`, `settlement.write` | O Admin concede as duas permissões separadamente em `Org` a grupos autorizados para a rotina do Financeiro. Não derivar de `allowance.decide`, de `report.read` ou do setor. A escrita por si só não abre a fila completa. Para registrar, o seletor restrito à operação retorna a referência, o beneficiário, a revisão e os totais indispensáveis da verba autorizada, sem liberar o histórico ou a fila de leitura. |
| `allowance.decide` | Inclui autorização de complemento. Não concede a gestão do Rateio, a prestação de contas ou a leitura de relatórios. |
| `report.read` | Conceder a grupos de qualquer setor em `Org`. A consulta não habilita exportação nem inclui o titular na distribuição automática. As consultas de situação de envio no módulo exigem `allocation.manage` e titularidade vigente. |
| `request.review`, `trip.usage`, `meter.write`, `preventive.settings`, `preventive.alert`, `allocation.manage` | Exclusivas do titular vigente. Na Logística, a substituição de transporte e a gestão do término da viagem usam `request.review`. Na prévia do Rateio, completar uma data ausente exige `allocation.manage` e o vínculo da viagem com a prévia. Aplicar a mesma validação de data e revisão nos dois caminhos. Configuração, confirmação, revisão e exportação do Rateio usam `allocation.manage`. Não delegar a outros grupos. |

<a name="sgi-6-3"></a>

### 6.3 — Atribuições fora das permissões editáveis

| Responsável | Ações permitidas | Ações que a atribuição, sozinha, não autoriza |
| --- | --- | --- |
| Administrador da empresa (`company.admin`) | Bloco permanente e bloqueado enquanto ocupar a função. Gerir unidades, setores da empresa com proteção do Financeiro, colaboradores mesmo sem RH, usuários, grupos, membros e concessões. Gerir clientes, projetos e catálogos veiculares, consultar auditoria, designar o Gestor Geral e nomear outros Admins por ação própria. | Criar códigos de permissão, distribuir grants diretamente a pessoas, delegar a gestão de permissões por grupos, operar frota, Financeiro ou Rateio sem os direitos correspondentes ou acessar a plataforma |
| Superadministrador do aplicativo (`platform.company`) | Listar e cadastrar empresas, editar nome e CNPJ, ativar módulos, provisionar uma vez a matriz e o primeiro Admin, suspender, reativar e acompanhar alertas e métricas agregadas de armazenamento | Excluir empresas, ler conteúdo operacional, listar arquivos, abrir relatórios, atribuir-se direitos internos ou administrar usuários, grupos e unidades após o provisionamento |
| Operador da migração | Executar uma importação controlada para um único destino aprovado em contexto isolado | Acesso interativo, acesso geral aos dados da plataforma ou importação entre empresas |
| Colaborador sem conta | Participar de uma viagem | Receber relatórios de rateio por e-mail, fazer login, realizar upload ou enviar arquivos pelo SGI, abrir telas protegidas ou confirmar recebimento |
| Conta interna do Financeiro (`own finance account`) | Verificar por OTP próprio (§ 7.6) o próprio destino corporativo com vínculo de acesso verificado, login habilitado e empresa e conta ativas. Para receber o relatório, aplicar § 11.2. | Verificar o endereço de outra pessoa, obter `report.read`, decidir verbas ou registrar uso apenas pelo setor |
| Todas as identidades autenticadas | Encerrar a própria sessão e ler as notificações permitidas, quando aplicável | Excluir empresas ou referenciar dados de outras empresas |

O bloco administrativo fica fora dos grupos editáveis. Conceder a função de Admin exclusivamente pelo procedimento auditado da § 8.4 ou pelo provisionamento inicial da § 8.6. Sinalizar na gestão de contas os colaboradores do Financeiro com login e sem `report.read`. Resolver o recebimento por e-mail pela § 11.2. Restringir a migração a uma identidade de execução.

<a name="sgi-6-4"></a>

### 6.4 — Cálculo das permissões efetivas

1. Verificar a sessão, a empresa ativa e a natureza da operação. Para uma ação administrativa protegida, exigir atribuição vigente e aplicar a § 6.3. O Admin mantém os colaboradores mesmo sem o módulo de RH.
2. Para uma ação operacional, validar a funcionalidade e suas dependências. Localizar vínculo, grupo ativo e grant vigentes **para a ação solicitada** cujo escopo inclua o registro. Verificar as atribuições exclusivas. Negar a ação quando nenhuma combinação atender aos requisitos.
3. Unir os escopos aplicáveis somente àquela ação. Uma permissão financeira válida para toda a empresa não amplia o escopo da manutenção da filial. Recalcular o acesso ao remover vínculos ou permissões, transferir veículos ou suspender a empresa.
4. Aplicar a mesma condição a contagens de listas, opções de busca, arquivos, notificações, exportações e entregas em background. Na distribuição de relatórios, aplicar os critérios específicos de destinatário da § 11.2. Ao gravar, verificar novamente o acesso a cada registro referenciado.
5. Montar um único dashboard com as ações permitidas. Incluir nos testes de regressão o cenário que combina gestão local de frota e Financeiro (§ 16).

---

*Confidencial — SGI*

## § 7 — Authentication & Authorization

→ Cross-reference: Business PRD § 4 — Modelo de dados / § 6 — Requisitos de interface e experiência / § 7 — Requisitos não funcionais e aceitação / § 8 — Stack tecnológica <a name="sgi-7"></a>

<a name="sgi-7-1"></a>

### 7.1 — Login e limites da identidade

Um e-mail corresponde a uma identidade no Supabase Auth e a uma senha. Cada conta interna do SGI vincula essa identidade a **um colaborador de uma única empresa**. A mesma identidade pode ter uma conta em A e outra em B. Cada sessão interna do SGI autoriza acesso a exatamente uma empresa. Uma sessão da plataforma só permite as operações globais de F06. O código da empresa seleciona o contexto do login e não concede permissões.

1. Para o login interno, receber `company_code`, `email` e `password` via HTTPS. Exigir o código curto definido no cadastro global, inclusive no primeiro acesso e na recuperação de senha. Usar uma entrada separada para a plataforma, com verificação explícita da identidade global.
2. Verificar as credenciais pelo [Supabase Auth](https://supabase.com/docs/reference/javascript/auth-signinwithpassword). Identificar o subject único e a conta vinculada à empresa indicada pelo código. Retornar o mesmo erro genérico para empresa desconhecida, e-mail sem vínculo e credenciais inválidas. Informar a suspensão somente após verificar o vínculo da conta.
3. Rejeitar vínculos inativos, não verificados ou suspensos. Determinar a função no servidor. Para um usuário comum, seguir para a emissão da sessão. Para Admin da empresa ou Superadmin, emitir um challenge de login após a senha válida e exigir a confirmação do OTP de 6 dígitos enviado por e-mail. Vincular o desafio à tentativa, identidade, finalidade e empresa ou plataforma de origem.
4. Até a confirmação, retornar somente o identificador temporário, sem cookie operacional, acesso ao banco do tenant ou navegação protegida. Ao consumir o OTP, revalidar a atribuição, o estado da conta e a geração. Não aceitar códigos de ativação, recuperação, confirmação de destino corporativo, outra identidade, outra empresa ou do ambiente global.
5. Somente o broker cria a autorização operacional. Vincular o `session_id` validado, o subject e, para a conta interna, o `account_id`, a empresa e sua geração. Emitir a sessão da plataforma em contexto isolado. A promoção a Admin exige autenticação administrativa antes de usar a nova atribuição.
6. Montar a navegação com ativações e permissões vigentes. Exigir login independente por empresa. Vincular páginas e formulários à sessão de origem e descartar dados em cache se o contexto do browser mudar. Nunca trocar de tenant por um ID enviado pelo cliente.

A verificação adicional por e-mail é um controle do SGI. Após validar a senha, o broker mantém a sessão do provedor vinculada à tentativa e solicita um OTP nativo para a identidade já existente. O Supabase Auth envia todos os códigos de autenticação pelo mesmo SMTP da Brevo. O broker confere o código da tentativa, confirma seu consumo no Auth e encerra a sessão temporária desse OTP. Somente a sessão original da senha recebe a autorização da empresa ou da plataforma. O fluxo preserva o nível de garantia atribuído pelo provedor. [OTP do Supabase Auth](https://supabase.com/docs/guides/auth/auth-email-passwordless)

<a name="sgi-7-2"></a>

### 7.2 — Cadastro e primeiro acesso

Sem cadastro público. Apenas um Admin da empresa vincula o colaborador a uma conta, salvo o provisionamento único da plataforma (§ 8.6). O RH mantém o cadastro de pessoas. Resolver vínculos ambíguos da importação antes de liberar o acesso. Nunca copiar senhas do Bubble.

1. Receber o código curto da empresa e o e-mail. Retornar a mesma confirmação genérica para todas as requisições com sintaxe válida. Enviar o código apenas a contas pendentes elegíveis.
2. Para uma nova identidade, propõe-se o [provisionamento da identidade](https://supabase.com/docs/reference/javascript/auth-admin-createuser) exclusivamente no servidor e o envio de um código de seis dígitos por e-mail via Brevo. Desabilitar o cadastro sem convite. No fluxo de OTP, usar [`shouldCreateUser: false`](https://supabase.com/docs/guides/auth/auth-email-passwordless) para identidades já provisionadas.
3. Vincular o challenge local à conta selecionada, à identidade, à finalidade e ao handle opaco. Associar cada código a uma única empresa determinada pelo servidor. Serializar os challenges do provedor por identidade, mesmo quando as finalidades forem diferentes. Impedir que um handle anterior de outra empresa aceite o código atual. Invalidar o handle anterior no reenvio. Aceitar zeros à esquerda e prever a troca de e-mail, os estados de código incompleto, inválido ou expirado e a nova tentativa.
4. Consumir o challenge verificado uma única vez. Autorizar apenas a definição da senha ou a confirmação do vínculo pendente. Uma sessão do provedor obtida na verificação não dá acesso operacional ao SGI. Para uma identidade nova, comparar a senha com a confirmação e exigir novo login.
5. Se a identidade já tiver credencial, nunca substituir a senha compartilhada ao adicionar uma empresa. Verificar o novo vínculo por código enviado ao e-mail existente. Marcar apenas esse vínculo pendente como verificado, descartar a sessão do provedor usada exclusivamente no challenge e exigir login com a senha existente e o código da nova empresa. Não oferecer a definição de senha nesse fluxo.

<a name="sgi-7-3"></a>

### 7.3 — Recuperação de senha

1. Exigir código da empresa e e-mail. Retornar a mesma confirmação para identidades desconhecidas, vínculos inválidos e empresas não elegíveis. Enviar códigos de recuperação apenas a identidades elegíveis.
2. Exigir os seis dígitos e conferir a finalidade do challenge. Concluir a verificação antes de aceitar a nova senha e a confirmação. Explicar que a alteração de senha vale para esse e-mail em todas as empresas.
3. Após gravar a senha e consumir o grant, revogar todas as sessões da identidade em todas as empresas e exigir novo login. Invalidar também autorizações locais e desafios pendentes. Tratar falhas sem exibir sucesso indevido. Suspensão, troca de vínculo de e-mail e logout têm alcance local (§§ 7.4 e 7.6).

<a name="sgi-7-4"></a>

### 7.4 — Refresh, logout e revogação

| Fluxo | Sequência de ações no servidor |
| --- | --- |
| Refresh | 1. Verificar a autorização de entrada no SGI, a conta e a geração da empresa. 2. Serializar o token refresh por sessão do provedor. 3. Salvar as novas credenciais somente se a autorização continuar vigente. |
| Logout | 1. Revogar a sessão atual do SGI. 2. Encerrar somente a sessão correspondente do provedor. 3. Remover o cookie correspondente e limpar o estado do cliente. Os retries mantêm a sessão revogada. |
| Suspensão | 1. Sob o lock da empresa, marcar a suspensão, incrementar a geração e revogar as sessões do SGI dessa empresa no mesmo commit. 2. Limpar as telas privadas conectadas e informar a suspensão. 3. Negar renovação, leituras, entrega de arquivos e gravações mesmo que o cliente não receba o sinal. |
| Reativação | 1. Voltar a permitir o acesso à mesma empresa. 2. Manter a geração incrementada. 3. Exigir novo login. Sessões de outras empresas continuam independentes, mesmo para o mesmo e-mail. |

<a name="sgi-7-5"></a>

### 7.5 — Política de credenciais

| Credencial | Armazenamento | Validade | Rotação ou invalidação |
| --- | --- | --- | --- |
| Sessão do SGI | Handle opaco em cookie `Secure`, `HttpOnly`, `SameSite=Lax`. Manter digest e autorização no servidor. | 30 minutos de inatividade ou limite absoluto de 12 horas, o que ocorrer primeiro | Logout da sessão, redefinição de senha da identidade, troca ou desativação do vínculo ou suspensão da empresa |
| Supabase access token | Session store criptografado no servidor | Proposta de 10 minutos | Executar o refresh sob o lock da sessão. A revogação independe da expiração. |
| Refresh token | Somente em armazenamento criptografado no servidor | Não renovar a sessão do SGI além da validade da autorização de entrada | Substituir de forma atômica após a renovação e descartar na revogação |
| OTP de ativação, recuperação, troca de vínculo, login administrativo e confirmação do destino corporativo | E-mail com 6 dígitos, incluindo zeros iniciais. Proteger verificador e contadores no servidor. | 10 minutos, máximo de 5 tentativas por código e intervalo mínimo de 60 segundos entre envios | Uso único. Reenvio invalida o código anterior. Impedir reuso e confirmação concorrente. |
| Grant de definição de senha | Vinculado ao challenge verificado e à finalidade | Proposta de 5 minutos | Consumir após salvar com sucesso |

- Para toda nova senha, inclusive de Admin e Superadmin, exigir **no mínimo 8 caracteres, pelo menos uma letra e pelo menos um número**. Não exigir combinação de maiúsculas com minúsculas. Permitir símbolos sem obrigá-los. Exigir confirmação idêntica no primeiro acesso e na redefinição. Validar no servidor e verificar compatibilidade com o provedor.
- Exibir “Sua senha deve conter pelo menos 8 caracteres, incluindo letras e números.” Rejeitar senha curta, só com letras ou só com números. Nunca registrar senha, OTP ou token nos logs.
- Usar broker server-only para renovar credenciais. Validar a integração de `@supabase/ssr` com o armazenamento da versão fixada em staging. Não pressupor que `auth.storage` substitua o mecanismo de cookies. Impedir exposição de refresh tokens ao browser. Ver [Supabase SSR](https://supabase.com/docs/guides/auth/server-side/advanced-guide). Validar origem e proteger mutações contra CSRF.

A política aprovada difere da referência [NIST SP 800-63B](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/) para senha como fator único, que exige pelo menos 15 caracteres e veda a imposição de regras de composição. A mesma referência veda o uso de e-mail como autenticador fora de banda. Distinguir esse uso da validação de um endereço de entrega ou do envio de um código de recuperação, que a referência trata separadamente. Manter a decisão de produto e registrar essa divergência na avaliação de segurança (§ 15). Manter os limites da § 5.1. Pela decisão 5, opção B, a v1 não acrescenta [bloqueio por lista de senhas comprometidas](https://supabase.com/docs/guides/auth/password-security) à regra de senha. Preservar os demais controles de autenticação e revogação, inclusive ao migrar de plano.

O servidor do SGI aplica os limites de OTP e sessão também no plano gratuito, independentemente dos controles nativos do provedor. Validar a cada requisição os limites de 30 minutos sem atividade humana e 12 horas desde o login. Uma renovação de token ou consulta automática não prolonga a sessão. Ensaiar a integração com as [sessões do Supabase](https://supabase.com/docs/guides/auth/sessions) nos dois planos.

<a name="sgi-7-6"></a>

### 7.6 — Contrato de controle de acesso

Conferir o `session_id` verificado pelo provedor com a autorização de entrada vigente no SGI e com o subject. O Supabase explica o identificador e as limitações do uso de registros de sessão na [documentação de sessões](https://supabase.com/docs/guides/auth/sessions). Aplicar a revogação no SGI independentemente da expiração do token. Desconsiderar metadados de identidade editáveis pelo usuário ao determinar permissões.

- Usar o mesmo lock da empresa para admitir uma sessão, concluir uma gravação ou suspender a empresa. Verificar a geração e o status sob esse lock. Bloquear toda alteração cujo commit ocorreria após a suspensão.
- Sinalizar a suspensão aos clientes conectados por um event stream autenticado. Revalidar o acesso quando a tela recuperar o foco, na reconexão e em toda operação protegida. Em staging, propõe-se que as telas conectadas reflitam a suspensão em até dois segundos após o commit. A autorização muda no commit, independentemente do sinal enviado à tela.
- Rever a autorização a cada download e para cada destinatário em fila no momento da entrega. Clientes offline devem revalidar o acesso antes de exibir dados privados. A revogação no servidor não recupera dados já entregues externamente.

#### Alteração do e-mail de login

1. O Admin solicita a troca da conta da própria empresa. Registrar a operação e exigir verificação do novo endereço antes de efetivá-la. Entregar ao titular o contexto opaco de `change_login` pelo novo endereço. O Admin acompanha a situação sem acesso ao código. O contexto isolado não autentica nem confirma a troca. Impedir duplicidade nessa empresa sem revelar outros vínculos.
2. Resolver a identidade de destino pelo fluxo da § 7.2. Para uma identidade existente, preservar a senha. Para uma nova, concluir a definição de senha antes de habilitar o acesso.
3. Substituir apenas o vínculo da conta local e revogar suas sessões anteriores. Preservar `account_id`, colaborador, grupos, permissões, autoria, histórico e e-mail corporativo. Manter intactas a identidade original e as sessões das outras empresas.
4. Auditar solicitante, conta, referências protegidas das identidades e instante da confirmação. Em caso de expiração ou conflito, manter o vínculo original.

#### Verificação do e-mail corporativo de relatórios

**Regra de produto.** A entrega exige endereço corporativo verificado e conta do Financeiro com acesso à mesma empresa. A verificação do destino independe da verificação de login. A gestão da pessoa pelo RH ou pelo Admin não confirma o destino nem cria acesso.

**Mecanismo aprovado (S5).** Usar OTP de 6 dígitos enviado ao endereço corporativo atual pelo fluxo autenticado de `/me/corporate-email` (§ 5.2). Validade de 10 minutos, uso único, até 5 tentativas e reenvio após 60 segundos (§ 7.5).

1. Derivar empresa, conta e colaborador da sessão interna válida. Exigir vínculo vigente com o Financeiro, conta ativa e verificada e login habilitado. Disponibilizar a ação na própria conta, inclusive sem permissão para ler relatórios ou decidir verbas. Rejeitar destino, setor, conta, colaborador ou `org_id` enviados pelo cliente.
2. Conferir a revisão do endereço cadastrado antes de emitir o código. Usar `verify_corporate_email`, verificador protegido e código de uso único. Não gerar o primeiro envio ao cadastrar o colaborador. Sem endereço válido, indicar correção no cadastro. Reenvio deliberado respeita o prazo e invalida o código anterior. Repetir o mesmo comando com a mesma chave de idempotência não dispara novo envio.
3. Revalidar titular, empresa, conta, setor e a versão do endereço ao reenviar, enviar e confirmar. Consumir o desafio e marcar `corporate_email_verified_at` na mesma transação. Recusar finalidade trocada, repetição ou expiração com `CHALLENGE_INVALID`, conflito de revisão com `STALE_REVISION` e excesso de tentativas com `RATE_LIMITED`. Não emitir sessão, alterar senha, e-mail de acesso ou permissões.
4. Na troca do endereço, invalidar os desafios e as autorizações de download ligadas à revisão antiga. Não reutilizar a confirmação de um endereço compartilhado entre pessoas ou empresas. Registrar a ação com identificadores, versão, responsável, instante e resultado, sem código ou endereço em claro no log. A verificação libera a reavaliação de entregas já devidas pela § 11.2. Não cria redistribuição de versões históricas.
5. Uma caixa compartilhada só deve ser usada se a empresa restringir sua leitura a pessoas elegíveis. A verificação do acesso à caixa não comprova quem mais consegue ler uma mensagem já entregue. A empresa responde pela gestão dessas permissões externas. No SGI, exigir confirmação e autorização individual por titular e versão do endereço.

---

*Confidencial — SGI*

## § 8 — Feature Technical Specifications

→ Cross-reference: Business PRD § 2 — Funcionalidades centrais / § 3 — Regras de negócio / § 5 — Operações de aplicação e integrações / § 6 — Requisitos de interface e experiência / § 7 — Requisitos não funcionais e aceitação <a name="sgi-8"></a>

<a name="sgi-8-0"></a>

### 8.0 — Módulos e cadastros de apoio

Avaliar a ativação por empresa. Habilitar um módulo e suas dependências em uma operação atômica. Na desativação, verificar dependências e pendências novamente no commit. Recusar com `DEPENDENCY_REQUIRED` se outro módulo ativo exigir o item ou `WORK_PENDING` se a operação impedir a conclusão de fluxos em aberto. Preservar histórico, arquivos e vínculos. Não conceder grants durante a ativação.

| Módulo | Nível | Ativação obrigatória | Funcionamento independente |
| --- | --- | --- | --- |
| Registro Veicular | 1 | Nenhuma | Cadastrar veículos, registrar propriedade e unidade e manter projetos, histórico e documentos |
| RH | 1 | Nenhuma | RH com permissão mantém colaboradores com ou sem conta. O Admin conserva o mesmo cadastro sem contratar RH. |
| Financeiro | 1 | Nenhuma | Pode funcionar com a seção Controle de Gastos de Logística desabilitada |
| Manutenção Veicular | 2 | Registro Veicular | Registrar serviços executados sem Logística ou fluxo de rateio ativo |
| Gestão de Solicitações de Logística | 2 | Registro Veicular, RH com Cadastro de Colaboradores e Financeiro com Controle de Gastos de Logística | Ativar os três mesmo em solicitações só de materiais ou sem verba. Manter as demais seções inalteradas. |
| Rateio (F03) | Ativação própria, nível 2 pelas dependências | Registro Veicular e Financeiro | Aceitar as fontes disponíveis. Logística, Manutenção Veicular e a seção de controle de gastos são opcionais para essa ativação. |

São exemplos de pendências impeditivas as solicitações em avaliação ou devolvidas, as viagens ainda em curso, os protocolos por receber, as decisões ou prestações obrigatórias em aberto e as revisões financeiras obrigatórias. Identificar as dependências afetadas antes de confirmar a alteração. O cadastro de colaboradores pelo Admin independe do RH e mantém inalteradas as dependências da Logística. Uma devolução de dinheiro gerida fora do SGI não é uma tarefa operacional pendente. A plataforma recebe apenas o conflito e as funcionalidades afetadas, sem dados internos.

**Setores iniciais (D2).** No provisionamento, carregar por empresa, uma única vez, **Administrativo, Diretoria, Financeiro, Recursos Humanos, Frotas e Logística, Operações e Almoxarifado**. São sete setores, sem Comercial na carga padrão. O Admin pode acrescentar e desativar setores (§ 8.4), inclusive sem RH. Proteger a referência ativa do Financeiro, sem depender do rótulo exibido. Não permitir a edição de `is_finance` pelo cliente. A gestão de colaboradores apenas seleciona o setor na empresa. Não há criação de conta nem concessão de direitos na atribuição. Na migração futura, conciliar os IDs e as equivalências reais da AGF.

**Opções de veículo (D2).** Carregar estes dois catálogos independentes por empresa uma única vez. O Admin pode personalizar cada catálogo. Não restringir, preencher ou apagar a modalidade ao selecionar o tipo. Aplicar a mesma independência no sentido inverso.

| Catálogo | Valores iniciais |
| --- | --- |
| Tipo de veículo (9) | Automóvel, Caminhonete, Veículo 4×4, Van, Micro-ônibus, Ônibus, Caminhão, Motocicleta e Utilitário |
| Modalidade de propriedade (7) | Próprio, Alugado, Financiado, Arrendamento (leasing), Cedido, Terceirizado e Comodato |

As **63 combinações** iniciais são válidas. Toda nova opção ativa pode ser combinada com todas as opções ativas do outro catálogo da empresa. Conferir cada referência, sem tabela de compatibilidade entre os dois valores. Preservar vínculos históricos e reconciliar separadamente o acervo da AGF e a versão do catálogo do IBGE na carga correspondente.

#### Notação dos formulários e contratos de apoio

Os campos sem `?` são obrigatórios na operação indicada. O ponto de interrogação indica entrada opcional. As linhas condicionais só se aplicam quando a condição correspondente for satisfeita. Tipos, identificadores de recursos e nomes de rotas são propostas de contratos técnicos. As exigências identificadas somente no design estão indicadas a seguir. Tratar os valores de exemplo como fixtures. Rejeitar tentativas de gravação em campos desconhecidos e vínculos fora da empresa autorizada.

| Operação | Entrada | Verificações do servidor e resultado |
| --- | --- | --- |
| Colaborador | `full_name:text`, `unit_id:Id`, `department_id:Id`, `corporate_email?:text` | Admin e RH autorizado usam as mesmas regras. Conferir unidade e, para novas atribuições, setor ativo da empresa, com a exceção do primeiro Admin (§ 8.6). Exigir e-mail corporativo válido no Financeiro. O cadastro da pessoa ou do e-mail não cria conta. Ao alterar o destino, aplicar § 7.6. Recusar campos de verificação ou habilitação controlados pelo servidor. |
| Cliente | `name:text` | Admin ou `client.manage`. Exigir nome preenchido e vínculo com a empresa autenticada. |
| Projeto | `code:text`, `label:text`, `is_internal:boolean`, `client_id?:Id` | Admin ou `project.manage`. Aplicar a exclusividade e os índices da § 4.3. Recusar cliente de outra empresa. |
| Catálogos de veículos | `kind:vehicle_type / ownership`, `code:text`, `label:text`, `is_active:boolean` | Admin personaliza as opções de cada catálogo da própria empresa. Desativar sem invalidar o histórico. A lista inicial consta acima. |
| Veículo | `plate:text`, `unit_id:Id`, `ownership:code`, `vehicle_type?:code`, `make:text`, `model:text`, `municipality?:MunicipalityCode`, `project_ids?:Id[]` | Exigir modalidade de propriedade ativa. Validar o tipo apenas se informado, independentemente da modalidade. Conferir unidade e projetos da empresa. Permitir ausência de projetos. Sugerir município da unidade, permitir alterá-lo separadamente e manter o valor em transferências. Validar a placa normalizada antes de gravar. |
| Documento veicular | `vehicle_id:Id`, `name:text`, `file_id:Id`, `reference_year?:integer` | Exigir nome preenchido e acesso autorizado ao arquivo. Acrescentar ao histórico. O ano consta no certificado de registro. |
| Seletor de projeto | `project_id:Id` | Selecionar entre projetos existentes. Exibir juntos o código, o nome e o cliente ou “Interno”, inclusive na Logística e no veículo. Persistir o ID. |
| Busca de veículos | `client_id?:Id`, `is_internal?:boolean`, `project_id?:Id`, `municipality?:MunicipalityCode` | Resolver cliente pelo projeto associado e município pelo cadastro do veículo. Aplicar o mesmo escopo a filtros, contagens e resultados. |
| Municípios | `query?:text`, `uf?:text` | Consultar a base local pelo nome normalizado e UF. Retornar código IBGE, nome oficial e sigla. |

#### Identidade dos projetos e vigência da frota

- Oferecer a checkbox **Projeto interno**. Ao marcar, limpar `client_id`, desabilitar o seletor e exibir **Interno**. Ao desmarcar, exigir um cliente existente. Rejeitar as combinações inválidas também na API. Repetir a identificação em listas, filtros e relatórios nos quais o cliente aparece.
- Comparar códigos normalizados na mesma empresa. Permitir o mesmo código para clientes diferentes e para um projeto interno. Recusar a repetição para o mesmo cliente ou entre internos. A primeira movimentação, inclusive o vínculo operacional com logística, veículo ou custo, trava a classificação e o cliente. Para mudar depois, cadastrar novo projeto.
- Manter uma única placa ativa normalizada por empresa. Ao liberar a placa, preservar o histórico de vigências. Consultar o veículo pelo instante do abastecimento, inclusive em importações tardias. No mesmo dia, respeitar o horário da troca. Encaminhar ausência ou ambiguidade para revisão pelo Gestor Geral.
- Carregar uma única vez por ambiente o [catálogo de códigos do IBGE](https://www.ibge.gov.br/explica/codigos-dos-municipios.php) e atualizá-lo em lotes controlados. A [referência territorial](https://educa.ibge.gov.br/jovens/materias-especiais/22754-um-pais-com-quase-seis-mil-municipios.html) de 2025 tem 5.569 municípios. Com o Distrito Federal (Brasília/DF) e o Distrito Estadual de Fernando de Noronha/PE, são 5.571 entradas de referência no catálogo. Validar a versão publicada em cada carga sem fixar esse total para sempre. Usar nas unidades, nos veículos e na origem e destino. As empresas apenas consultam a base compartilhada.

**Critérios de aceitação**

- [ ] Com os demais módulos de negócio desativados, cada módulo de nível 1 executa sua operação independente. A inclusão de Manutenção Veicular ativa apenas o Registro Veicular como pré-requisito.
- [ ] A ativação de Logística em A habilita exatamente as dependências necessárias em A e preserva as permissões e configurações de B. O sistema rejeita a desativação de uma dependência obrigatória enquanto o módulo dependente permanecer ativo.
- [ ] Ativar somente o Rateio em A. Registro Veicular e Financeiro ficam disponíveis, sem ativação automática de Logística ou Manutenção Veicular. Importar abastecimentos e calcular o rateio sem criar custos inexistentes. Rejeitar a desativação de qualquer um dos dois pré-requisitos.
- [ ] Uma requisição direta de usuário sem a permissão correspondente não dá acesso à ação nem aos dados, mesmo com a funcionalidade ativa.
- [ ] Desativar RH quando independente. O Admin mantém o cadastro de colaboradores. A rotina de RH fica indisponível e nenhuma conta é criada automaticamente.
- [ ] Com o mesmo código, aceitar dois clientes distintos e um projeto interno. Recusar duplicatas no mesmo escopo e a reclassificação de um projeto usado. Verificar o rótulo “Interno”.
- [ ] Bloquear a desativação com operação pendente mesmo sem módulo dependente. Recusar referências a opções veiculares de outra empresa.

<a name="sgi-8-1"></a>

### 8.1 — F01 · Solicitações de logística, revisão e protocolos de materiais

Manter a mesma solicitação no envio, na devolução e no reenvio. A revisão operacional trata da viagem. O Financeiro decide separadamente sobre a verba de cada colaborador. O [wizard de solicitação](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15030) complementa o PRD (§ 2) com campos condicionais.

| Tipo | Sequência de etapas | Conjuntos obrigatórios |
| --- | --- | --- |
| `people` | Viagem → equipe e veículos → hospedagem e verba → revisão | Pelo menos um colaborador |
| `materials` | Viagem → envio de materiais → revisão | Pelo menos um item e um destinatário elegível |
| `mixed` | Viagem → equipe e veículos → hospedagem e verba → envio de materiais → revisão | Os dois conjuntos na mesma solicitação |

#### Formulário de solicitação e validação

| Etapa | Campos | Validação |
| --- | --- | --- |
| Viagem | `kind:enum`, `origin:MunicipalityCode`, `destination:MunicipalityCode`, `departure_date:Date`, `departure_time:Time`, `return_date?:Date`, `project_ids:Id[]` | Preencher as cidades. Exigir pelo menos um projeto distinto da empresa, inclusive na criação direta. O retorno não pode anteceder a ida. Sem previsão de retorno, somente o dia da ida fica bloqueado durante a avaliação operacional. Ao gerar o rateio, seguir § 8.3. |
| Identidade | Determinar solicitante, unidade e autor pela sessão. | Preservar solicitante nas correções. Na criação direta, exibir “Criado pelo Gestor Geral” e identificar o autor na logística e no protocolo, mesmo com outro remetente. |
| Equipe | `employee_ids:Id[]`, `same_vehicle:boolean`, `mobilized:boolean` | Os colaboradores devem pertencer à empresa. O login é opcional. A mobilização registra uma exigência para o veículo usado no local do serviço. |
| Necessidades de veículos | `common_type:code` para veículo comum ou `transfer_type:code` e `execution_type:code` para etapas separadas | Validar no catálogo da empresa. O solicitante indica as necessidades e o Gestor Geral atribui o transporte. Usar os tipos ativos da empresa sem impor modalidade de propriedade. A modalidade do cadastro do veículo e o transporte da etapa são informações distintas. |
| Hospedagem | `needs_lodging:boolean` e, quando aplicável, `lodging_type:code` | Exigir o tipo de hospedagem quando solicitada. O protótipo mostra hotel e outra opção. Endereço e contato adicionais podem constar nas observações. |
| Verbas | `needs_allowance:boolean`, `allowances:[{employee_id:Id,requested_cents:Money}]` quando aplicável | Selecionar participantes sem repetição e exigir valor solicitado positivo. Sem limite máximo de negócio por colaborador na v1. Validar representação exata em `Money`. Recusar linhas quando não houver verba. |
| Envio de materiais | `transport_need:text`, `items:[{description:text,quantity:integer}]`, `recipient_account_id:Id`, `sender_account_id?:Id`, `shipment_notes?:text`, `file_ids?:Id[]` | Exigir descrição, itens com quantidades positivas e destinatário elegível. Preencher remetente pela sessão. Somente na criação direta permitir ao Gestor Geral selecionar outra conta ativa da empresa. Validar anexos conforme § 12. |
| Revisão | `notes?:text` | Exibir as respostas aplicáveis e o valor de cada beneficiário. Ao trocar o tipo, excluir os dados das etapas que deixaram de se aplicar. |
| Transporte pela matriz | `assignments:[{stage,transport,vehicle_id?}]` com `transport:company_vehicle / rental / bus / requester_vehicle` | Exigir `vehicle_id` da frota ativa da empresa para `company_vehicle`. Na aprovação ou criação direta, registrar `common` ou o par `transfer` e `execution`. Admitir veículos distintos no deslocamento e na execução. |
| Revisão da verba pela matriz | Para cada beneficiário, `allowance_id:Id` e `reviewed_cents:Money` | Preservar separadamente o valor solicitado e o revisado. Na revisão logística, aprovar o valor ou corrigi-lo para outro valor positivo. Reservar a reprovação da verba ao Financeiro com `allowance.decide`. |
| Decisão operacional | `decision:approve / return / reject`, `reason?:text` | Rejeitar decisões sobre revisões desatualizadas. O contrato proposto exige motivo para devolução ou reprovação. Nenhuma dessas duas ações gera protocolo. |
| Decisão do Financeiro | `decision:approve / adjust / reject`, `final_cents?:Money`, `reason?:text` | Aprovação integral copia o valor revisado e dispensa motivo. Ajuste exige valor positivo e motivo. Reprovação exige motivo, encerra sem custo e dispensa prestação. |
| Uso por projeto | `vehicle_id:Id`, `day:Date`, `entries:[{project_id:Id,km:Distance}]` | Gestor Geral registra por dia, veículo atribuído e projeto da solicitação. Validar a vigência no dia informado. Não incrementar o hodômetro. |

#### Contrato de transições

| Estado atual | Comando e responsável | Resultado após o commit |
| --- | --- | --- |
| Nova | Solicitante envia | `pending` com uma revisão, sem protocolo nem decisão final do Financeiro |
| Nova | Gestor Geral cria diretamente | `approved` imediato, inclusive em retroativos. Mesmo protocolo e pendências financeiras da aprovação. Em materiais, avisar as partes conforme § 11.1 e preservar autoria. |
| `pending` | Gestor Geral devolve | `returned` com histórico e e-mail ao solicitante. A pendência operacional continua a bloquear o fechamento. |
| `returned` | Solicitante original corrige e reenvia | `pending` com o mesmo ID, uma revisão adicional e histórico preservado |
| `pending` | Gestor Geral reprova | `rejected` com e-mail ao solicitante, sem protocolo nem custo. Desconsiderar, entre os impedimentos ao fechamento, as avaliações de verba que não chegaram ao Financeiro. |
| `pending` | Gestor Geral aprova | `approved` com transporte, e-mail ao solicitante, protocolo quando aplicável e verbas pendentes de decisões individuais do Financeiro |
| `awaiting_finance` | Financeiro com `allowance.decide` decide por beneficiário | `approved` ou `adjusted` cria prestação `pending`. `rejected` gera `not_required`. Notificar a decisão separadamente sem alterar o estado da viagem. |
| Verba aprovada ou ajustada | Financeiro com `allowance.decide` autoriza complemento | Registrar autorização adicional sem alterar a decisão original ou lançar custo em duplicidade |
| Prestação `pending` ou `recorded` | Financeiro com `settlement.write` declara ou corrige o uso | `recorded` se o uso estiver coberto. Caso contrário, exigir complemento. Uma correção de uso gera nova revisão da prestação e identifica todos os relatórios afetados. |
| `awaiting_receipt` | Destinatário confirma o recebimento | `received` com autor e horário, uma única vez |

- Diferenciar ausência de verba, verba reprovada, decisão pendente e prestação pendente. Exibir as contagens por tipo sem alterar a decisão operacional.
- Gravar na mesma transação a decisão operacional, a identificação do protocolo, o conteúdo imutável do envio e a notificação a realizar. Gerar o documento do protocolo a partir desse conteúdo. Um retry de renderização deve manter o mesmo protocolo.
- Na tela própria do protocolo, liberar documento e anexos específicos do envio ao remetente e ao destinatário. Omitir a solicitação completa, os demais anexos e os dados financeiros, salvo outro acesso explícito. Passageiros não ganham direitos por participação.

#### Substituição de transporte e encerramento

| Operação do Gestor Geral | Condição e efeito |
| --- | --- |
| Substituir veículo | Antes ou durante a viagem aprovada, exigir veículo ativo da empresa, etapa, instante efetivo e justificativa. Em uma transação, encerrar a atribuição anterior, criar a substituta, registrar autor, data e hora e revalidar os usos. Antes da partida, preservar a escolha original no histórico sem criar trecho de uso fictício. |
| Preservar o histórico | No dia de uma troca, aceitar por exemplo 30 km do veículo A e 80 km do B no mesmo projeto. Não mover km entre veículos, recriar protocolo nem reiniciar avaliações. Reavaliar os vínculos de abastecimento e prévias afetadas. |
| Encerrar automaticamente | Manter a viagem aprovada em curso até o fim do último dia previsto em `America/Sao_Paulo`. Usar a prorrogação vigente quando houver. Liberar cada veículo que não tenha outra atribuição vigente ou futura. |
| Prorrogar ou antecipar | Registrar revisão, autor e nova data. Preservar a previsão inicial. Rejeitar fim anterior à partida, uso fora do intervalo ou reativação de veículo excluído. Atualizar prévias afetadas. |
| Sem previsão de retorno | Exigir `final_date` para concluir. O Gestor Geral pode informar a data na Logística, inclusive sem Rateio, ou na prévia da competência da ida. Ambos os caminhos alteram o mesmo registro e rejeitam revisão desatualizada. |

#### Prestação de contas por beneficiário

- O Financeiro mantém os valores solicitados, revisados, autorizados, complementados, utilizados e devolvidos identificáveis. Prestar contas é obrigatório para cada verba aprovada ou ajustada, inclusive quando o uso for integral. Registrar explicitamente o uso zero quando aplicável.
- Calcular o total autorizado pela decisão individual acrescida dos complementos. Se o uso exceder esse total, manter a prestação pendente até a autorização do complemento por `allowance.decide`. Recusar o lançamento excedente com `SUPPLEMENT_REQUIRED`. Não reduzir o uso automaticamente ao limite autorizado.
- Calcular a sobra como total autorizado menos uso real. O Financeiro realiza a devolução fora do SGI e registra o ocorrido no sistema. A devolução pendente não bloqueia o fechamento. Não executar transferência bancária nem deduzir novamente o valor devolvido. Ao corrigir o uso, validar o saldo e o valor devolvido na mesma revisão.
- Proposta para transmissão do saldo. `returned_cents` representa o total devolvido até a revisão, nunca um incremento a somar em cada tentativa. Omitir o campo preserva o total anterior. Sem registro, usar zero apenas para calcular a diferença, sem inventar um evento de devolução. O saldo pendente é a sobra menos o total já devolvido. Rejeitar a correção que tornaria esse saldo negativo e apresentar os valores ao Financeiro para conciliação.
- O Financeiro responde pela consistência dos lançamentos. Ao corrigir o uso, preservar as revisões anteriores e aplicar a § 8.3. Atualizar somente o registro de devolução não muda o custo do projeto.

**Critérios de aceitação**

- [ ] Enviar uma solicitação de cada tipo, incluindo uma de Pessoas e Materiais com um viajante sem conta. Não há protocolo antes da aprovação. A criação direta de Pessoas e Materiais gera exatamente um protocolo.
- [ ] Devolver e reenviar duas vezes a mesma solicitação. Preservar o identificador, as respostas anteriores e os anexos. Somente o solicitante pode reenviá-la.
- [ ] Aprovar viagem com duas verbas, ajustar uma e reprovar a outra. Exigir os motivos e apenas uma prestação. O uso registrado da verba ajustada entra em F03. A viagem continua aprovada.
- [ ] O remetente pode ler o documento, mas a condição de remetente não autoriza a confirmação. O destinatário pode confirmar uma vez sem obter acesso à solicitação. Os lançamentos de uso preservam a leitura do hodômetro.
- [ ] Na criação direta com outro remetente, exibir o Gestor Geral como autor. Remetente e destinatário recebem somente os avisos aplicáveis e os anexos do envio.
- [ ] Registrar substituição no mesmo dia, manter os km de cada veículo e liberar o anterior se não houver outro compromisso. Recusar a tentativa de excluir o substituto durante a viagem.
- [ ] Encerrar na Logística sem Rateio e, com Rateio ativo, conciliar a mesma data pela prévia. Simular gravações concorrentes e rejeitar a revisão antiga.
- [ ] Autorizar R$ 100,00 e tentar registrar uso de R$ 115,00. Exigir complemento de pelo menos R$ 15,00 antes de aceitar o uso. Confirmar um único custo de R$ 115,00.

<a name="sgi-8-2"></a>

### 8.2 — F02 · Manutenção veicular e hodômetro

Vincular cada serviço executado a um veículo. Cada combinação de veículo e serviço tem seu próprio plano preventivo. Somente o lançamento ou a correção manual autorizada na área do hodômetro altera a leitura atual.

| Formulário | Entrada | Regras |
| --- | --- | --- |
| Plano preventivo | `vehicle_id:Id`, `service:text`, `interval_months:integer`, `interval_km:Distance`, `baseline_date?:Date`, `baseline_km?:Distance` | Exigir intervalos positivos e conferir unidade atual. Sem execução válida, exigir referência inicial manual de data e km. Não derivar a referência do hodômetro. |
| Alertas do veículo | `lead_days:integer`, `lead_km:Distance` | Exclusivos do Gestor Geral. Padrões de 30 dias e 1.000 km. Aceitar valores não negativos. Manter os limites por veículo, separados da edição local do plano. |
| Serviço executado | `vehicle_id:Id`, `kind:preventive / corrective`, `service:text`, `description:text`, `performed_on:Date`, `execution_km?:Distance`, `supplier:text`, `invoice_ref:text`, `invoice_file_id?:Id`, `total_cents:Money` | Exigir identificação da nota, custo, data real, descrição, fornecedor e serviço. Anexo opcional. Sugerir hoje e rejeitar data futura. Na preventiva, exigir `plan_id` do veículo e km real. Aplicar a regra de retroatividade da § 8.3. |
| Corretiva sem quilometragem | `missing_km_reason:text`, `accept_missing_km_risk:boolean`, `notice_version:text` | Se a leitura for desconhecida, exigir motivo não vazio, aceite explícito verdadeiro e versão vigente do aviso. Gravar `execution_km = null`. Validar também na edição que remove a leitura. |
| Composição do custo | `labor_cents?:Money`, `parts_cents?:Money`, `shares?:[{project_id:Id,weight:Decimal}]` | Quando houver detalhamento, conferir se a soma de mão de obra e peças corresponde ao total. Se houver distribuição, exigir pesos não negativos e distribuição integral. Salvar o serviço mesmo sem projetos. |
| Hodômetro | `entries:[{vehicle_id:Id,reading_km:Distance,corrects_id?:Id,reason?:text,confirm_reduction?:boolean}]` | Só o Gestor Geral envia linhas alteradas. Leituras não negativas. A inclusão normal é monotônica. Para reduzir, usar correção vinculada com motivo e `confirm_reduction = true`. |

#### Aviso de corretiva sem quilometragem

| Elemento | Texto ou comportamento |
| --- | --- |
| Título | Registrar manutenção corretiva sem quilometragem? |
| Mensagem | Sem a quilometragem real, o histórico de uso do veículo fica incompleto. Isso pode dificultar a previsão e o planejamento de outras manutenções. Recomendamos informar a quilometragem antes de continuar. |
| Justificativa | Informe o motivo da ausência da quilometragem. |
| Aceite | Checkbox inicialmente desmarcada. “Estou ciente dos riscos envolvidos e desejo continuar sem informar a quilometragem.” |
| Ações | **Informar quilometragem** retorna ao campo. **Salvar sem quilometragem** fica disponível com justificativa e aceite. O servidor recusa a omissão desses requisitos, inclusive por chamada direta. |

O servidor grava autor, horário e versão do aceite. A exceção é exclusiva de corretivas e não altera o hodômetro nem reinicia ciclos preventivos.

#### Cálculo do ciclo

| Grandeza | Cálculo |
| --- | --- |
| Base do plano | Usar data e km da execução preventiva válida mais recente do mesmo veículo e serviço. Na ausência de histórico válido, usar `baseline_date` e `baseline_km` informados manualmente. |
| Data de vencimento | **1 mês = 30 dias corridos**. `interval_days = interval_months × 30` e `due_date = base_date + interval_days`. Somar dias à data civil da execução ou referência inicial. Seis meses equivalem a 180 dias e doze a 360. |
| Quilometragem de vencimento | `due_km = base_km + interval_km`. Manter o limite de km independente da data. |
| Saldo | Comparar a data de vencimento com o dia civil da empresa e a quilometragem de vencimento com a última leitura manual. Indicar a leitura ausente como desconhecida, nunca como zero. |
| Vencimento ou atraso | Sinalizar quando qualquer um dos saldos conhecidos atingir zero ou ficar negativo. Indicar se o serviço vence hoje ou se já ultrapassou o limite. |
| Alerta antecipado | Antes do vencimento, alertar se qualquer saldo conhecido for menor ou igual à antecedência configurada. Manter a verificação por data mesmo sem leitura. |
| Recálculo | Reavaliar nas mudanças de serviço, plano, limites, leitura e na virada do dia civil. Após correção ou exclusão, buscar a última execução válida do plano afetado. Sem execução remanescente, usar a referência manual ou exigir o par de referência para concluir o recálculo. |

- Registrar o serviço corretivo após a execução. A solicitação antecipada e a aprovação de serviços corretivos ficam fora do escopo [Out of Scope — deferred to V1/V2].
- Registrar o custo final sem aprovação intermediária. Usar a data real em F03 quando a fonte for elegível. A falta de projetos permite salvar o serviço e exige distribuição antes da confirmação da prévia.
- Nos ciclos de um mês com antecedência de 30 dias, o alerta temporal já se aplica na execução. Manter uma única indicação por plano e condição vigente, somente no aplicativo do Gestor Geral. Os avisos de alterações e exclusões seguem a § 11.

#### Auditoria da frota, correções e exclusões

| Evento | Regra de gravação e efeitos |
| --- | --- |
| Criação, edição ou exclusão de dados veiculares e de manutenção | Gravar o registro, `audit_events` e entregas devidas no mesmo commit. Incluir empresa, autor da sessão, ação, alvo, veículo, valores antes e depois, motivo quando aplicável, revisão e instante real do servidor, independente da data retroativa do serviço. Abranger documentos, placa, unidade, projetos, serviços, custos, planos, limites e leituras. |
| Redução do hodômetro | Mostrar valor anterior e novo, exigir leitura de origem, justificativa e confirmação explícita. Acrescentar evento de correção, manter o original e reavaliar alertas por km sem modificar as execuções. |
| Exclusão de veículo | Exigir `fleet.delete`, confirmação, revisão corrente e justificativa. Sob o mesmo lock da atribuição de transporte, impedir a exclusão enquanto o veículo estiver vinculado a viagem futura aprovada ou em curso. Exigir conclusão ou substituição. |
| Exclusão de manutenção | Exigir `service.delete`, confirmação, revisão e justificativa. Verificar `Org` ou `Unit` no commit. Recalcular o ciclo afetado e aplicar as revisões financeiras obrigatórias da § 8.3. |
| Efeitos comuns | Usar `soft delete`. Retirar da operação corrente e dos seletores ativos. Preservar auditoria, documentos, vínculos históricos, usos, custos já versionados e evidência da exclusão. A exclusão do veículo não cancela serviços anteriores. |
| Autoria e aviso | Registrar toda exclusão, inclusive a do próprio Gestor Geral. Se o autor for outra pessoa autorizada, avisar o Gestor Geral por e-mail e no aplicativo, inclusive em operação da matriz. Unificar com o aviso de alteração local. Em vacância, manter a entrega pendente (§ 11.2). |

**Critérios de aceitação**

- [ ] Executar troca de óleo em 10/06/2026 aos 49.000 km, com seis meses e 10.000 km de intervalo. Vencer em 07/12/2026 ou aos 59.000 km. Com a antecedência padrão, alertar em 07/11/2026 ou aos 58.000 km, o que ocorrer primeiro. Manter o ciclo de freios.
- [ ] Uma alteração manual que reduz o saldo de 1.200 para 850 km dispara um alerta. Testar os limites exatos de 1.000 km e 30 dias, limites personalizados e cada critério isoladamente. Nenhum e-mail de vencimento é enviado.
- [ ] Transferir um veículo enquanto o formulário da filial estiver aberto. A filial anterior não consegue salvar. Ambas as filiais mantêm acesso ao histórico. Uma alteração local concluída gera os dois avisos e uma alteração negada não gera nenhum.
- [ ] A importação de abastecimentos, o registro de manutenção e a distribuição dos quilômetros da viagem nunca substituem a leitura manual atual.
- [ ] Para uma execução em 31/01/2026, um mês vence em 02/03/2026. Para 31/01/2028, vence em 01/03/2028. Somar 30 dias nos dois casos.
- [ ] Recusar preventiva sem km. Na corretiva com km ausente, recusar o registro se faltar motivo ou aceite. Aceitar corretiva justificada com aceite, sem usar zero e sem alterar o hodômetro.
- [ ] Reduzir de 150.000 para 105.000 km somente pela correção autorizada. Verificar os dois eventos, a justificativa e o recálculo de alertas.
- [ ] Excluir a última preventiva e recuperar a anterior ou a referência inicial. Um retry não duplica o log de negócio nem o aviso.

<a name="sgi-8-3"></a>

### 8.3 — F03 · Rateio, fechamento e relatórios

Gerar uma prévia editável para um intervalo de datas civis que inclua o primeiro e o último dia. A confirmação torna imutáveis os dados de entrada, os ajustes e as linhas de rateio em uma versão numerada. O Rateio tem ativação própria e exige Registro Veicular e Financeiro. Incluir somente as categorias de custo disponíveis. Apenas o Gestor Geral pode alterar a prévia, confirmar, revisar ou exportar.

#### Configuração inicial e lançamentos de manutenção

| Situação | Comportamento |
| --- | --- |
| Rateio não contratado ou inativo | Permitir a manutenção em qualquer data passada válida ou hoje. Nenhuma configuração de Rateio é necessária. |
| Rateio ativo, sem mês inicial | Manter a mesma liberdade de lançamento, inclusive sem Gestor Geral. Exigir que o Gestor Geral defina o primeiro mês aberto antes de gerar a primeira prévia. |
| Existem despesas anteriores ao mês escolhido | Exibir o período, a quantidade de manutenções e o valor total que ficará fora do Rateio. Oferecer **Alterar período** e exigir aceite expresso antes de **Confirmar configuração**. Registrar autor, horário, mês, fontes identificadas, total e aceite. Se a lista mudar, renovar o aviso. Manter os serviços no histórico. |
| Rateio configurado | Manter as manutenções anteriores ao mês inicial fora dos novos cálculos, inclusive quando a consulta alcança o histórico. Identificar a competência mais antiga ainda aberta a partir do mês inicial e da cobertura dos intervalos confirmados. Para novos serviços retroativos, admitir desde o primeiro dia desse mês. Preservar as correções de registros já contabilizados conforme o quadro de revisões. |
| Dia já coberto em mês parcialmente aberto | Aceitar o lançamento dentro do limite anterior e exigir revisão de todos os relatórios vigentes do SGI afetados pelo novo custo. O fechamento do mês depende da cobertura de todos os dias. |

A equivalência de 30 dias por mês vale exclusivamente para manutenção preventiva. O Rateio opera por datas e meses civis.

#### Fontes e cálculos

| Fonte | Data e valor do lançamento | Distribuição inicial | Exceção |
| --- | --- | --- | --- |
| Verba | Primeiro dia da viagem e valor efetivamente utilizado por beneficiário, conforme `used_cents` da prestação vigente do Financeiro | Dividir igualmente entre os projetos da solicitação | Verba reprovada sem custo. Aprovação ou ajuste sem prestação válida bloqueia a competência. Uso zero informado é válido. A devolução externa não altera a distribuição. |
| Manutenção | Data real do serviço e custo final da nota fiscal | Usar os percentuais registrados ou, na ausência deles, dividir igualmente entre os projetos vinculados ao veículo na data do serviço, sem ponderar km | Aceitar serviço sem projeto. Exigir distribuição na prévia antes de confirmar. Preservar o conjunto de vínculos aplicado. |
| Combustível | Dia do abastecimento em `America/Sao_Paulo` e valor do CSV | Por veículo e dia, somar os km de cada projeto nas viagens identificadas, inclusive nos dias de substituição de veículo. Ponderar cada abastecimento pelas proporções do dia. | Somente quando a viagem não puder ser identificada com clareza, dividir igualmente entre os projetos do veículo vigentes no dia do abastecimento. Sem esses vínculos, exigir atribuição manual. |

- Usar centavos inteiros. Para valor de origem `A` e pesos `w` com soma positiva, calcular cada parcela como `floor(A × wᵢ / Σw)` com aritmética exata. Distribuir os centavos residuais **um por vez**, um por projeto de peso positivo, em ordem crescente de código normalizado e, nos empates, de ID imutável do projeto. Comparar chaves normalizadas por bytes. Para normalizar os códigos, propõe-se remover espaços externos e converter as letras em maiúsculas. Usar essa mesma chave nos índices da § 4.3 e no snapshot.
- Preservar o valor de origem. Após qualquer ajuste manual, exigir que a soma das parcelas dos projetos corresponda exatamente ao valor dessa fonte, independentemente dos totais das demais. Armazenar distribuição original, distribuição ajustada, autor e revisão.
- Com vários abastecimentos no mesmo dia, contar a quilometragem de uso uma única vez e aplicar as proporções a cada custo distinto. Quando todas as distâncias das viagens identificadas forem conhecidas e somarem zero, exigir distribuição manual explícita pelo Gestor Geral antes da confirmação. Não dividir por zero nem aplicar a regra de viagem não identificada.

#### Contrato de importação de abastecimentos

| Entrada lógica | Tipo | Regras do parser |
| --- | --- | --- |
| Placa | `text` | Preservar o texto bruto conforme a § 4.8. Buscar a placa normalizada na empresa pelo instante do abastecimento em `vehicle_history`, inclusive para veículos hoje inativos. Sinalizar desconhecidos e ambiguidades. Não inferir por semelhança ou placa atual. |
| Data e hora do abastecimento | `local datetime` com a precisão de origem | Registrar o instante, a precisão e a interpretação do fuso. Reter o texto original conforme a § 4.8. No perfil de parser proposto, interpretar horários do fornecedor sem offset em `America/Sao_Paulo`. Converter timestamps com offset para esse fuso antes de determinar o dia civil. Rejeitar datas ambíguas e incluí-las na lista de exceções. |
| Valor | `Money` | Interpretar com exatidão o formato decimal de origem e preservar o texto original conforme a § 4.8. Rejeitar escalas ambíguas, valores malformados e arredondamento implícito. |
| Leitura informada pelo motorista | `Distance?` | Sinalizar leituras ausentes ou inferiores às anteriores. Nunca atualizar o hodômetro. |
| Arquivo físico | `CSV` | Grafia dos cabeçalhos, mapeamento de colunas, encoding, delimitador, formato de data, separadores decimais e de milhar, offsets de origem, precisão e ID do evento na origem [TBD — pending engineering input]. |

O schema de staging do Bubble expõe `Placa`, `Data/Hora` e `Valor`. A [tela de importação](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15048) também exige a leitura informada pelo motorista. Nenhuma das duas fontes define o layout físico do fornecedor.

**Quando o fornecedor disponibilizar o formato.** Adotar o arquivo efetivamente usado pela AGF. Obter cabeçalho e pelo menos duas linhas anonimizadas que conservem codificação, aspas, delimitadores, datas, fuso, precisão e separadores numéricos. Preferir também dois arquivos com sobreposição conhecida. Identificar placa, data/hora, valor, leitura e eventual ID estável do evento. Versionar o mapeamento e demonstrar reimportação e colisões antes de fechar o leitor físico e a comparação entre arquivos. Até lá, testar o contrato lógico com amostras sintéticas. Não inferir o formato real do Bubble nem criar um mapeador genérico.

1. Vincular o upload à empresa e calcular o fingerprint dos bytes originais. Preservar a identidade do arquivo, a posição da linha, os valores brutos pelo período da § 4.8, a versão do parser e os resultados. Ao reenviar um arquivo idêntico, retomar a importação anterior. Nunca sobrescrever vínculos de veículos corrigidos, decisões anteriores ou ajustes da prévia.
2. Para um arquivo diferente, comparar os registros dentro da empresa. Nos ensaios sintéticos, sinalizar como candidatos os registros com a mesma placa normalizada ou o mesmo veículo vinculado, o mesmo timestamp na precisão comum às fontes e o mesmo valor em centavos. Exibir as duas leituras e os arquivos de origem. O ensaio compara os timestamps de forma exata na precisão comum, sem janela de tolerância. Só fixar a chave definitiva com a amostra real e a verificação do ID do fornecedor, se houver. Reavaliar quando o vínculo do veículo mudar.
3. Exigir que o Gestor Geral escolha um abastecimento canônico se confirmar a duplicidade ou mantenha os dois se forem distintos. Preservar a referência às duas linhas, os dados conciliados e a decisão explícita, respeitando o prazo do bruto (§ 4.8). A mera suspeita de duplicidade nunca elimina um custo. Permitir a correção do vínculo e a resolução da duplicidade em qualquer ordem.
4. Priorizar as distâncias completas registradas por projeto. Inferir um valor ausente apenas quando leituras consecutivas do mesmo veículo abrangerem exatamente as viagens em análise e houver uma única distância desconhecida. Subtrair as distâncias conhecidas da diferença entre leituras. Rejeitar resultados negativos ou ambíguos. Registrar os dados usados e o resultado inferido.
5. Se todas as distâncias necessárias por projeto forem conhecidas, uma leitura posterior ausente ou inferior à anterior gera aviso sem bloquear o fechamento. Se faltarem distâncias necessárias a uma distribuição identificada, bloquear a confirmação até o preenchimento. Não usar o fallback de viagem sem vínculo claro para contornar a pendência.

#### Exemplos de rateio de combustível

| Mesmo veículo e intervalo verificado | Dados conhecidos | Resultado esperado |
| --- | --- | --- |
| Uma distância desconhecida | Leituras de 49.000 e 49.100 km. O projeto A tem 80 km. Falta apenas a distância de B. | Inferir 20 km para B. Em um abastecimento de R$ 200, atribuir R$ 160 a A e R$ 40 a B. |
| Duas distâncias desconhecidas | Mesmas leituras, sem quilometragem de nenhum dos dois projetos | Manter ambas as distâncias pendentes e bloquear a distribuição por quilometragem até o preenchimento. |
| Leitura decrescente | Leituras de 49.100 e 49.000 km, com 80 e 20 km já registrados por projeto | Emitir aviso. Manter a proporção 80/20 e permitir o avanço se os demais critérios forem atendidos. |
| Arquivos com registros em comum | Dois registros de R$ 200 com a mesma chave candidata e pesos de 80/20 | Se o Gestor Geral confirmar a duplicidade, contar R$ 200 uma única vez. Se forem distintos, contar R$ 400 e distribuir R$ 320 e R$ 80. |
| Distâncias completas iguais a zero | Viagens identificadas, com 0 km em todos os projetos | Exigir distribuição manual pelo Gestor Geral. Se faltar uma distância necessária, exigir o preenchimento ou inferência válida antes de tratar o zero. |

#### Prévia, períodos sobrepostos e controle de versões

| Formulário ou operação | Entrada | Comportamento obrigatório |
| --- | --- | --- |
| Selecionar período | `start:Date`, `end:Date` | Usar o mês civil por padrão. Permitir períodos personalizados com início ≤ fim para consulta, prévia e confirmação. |
| Preencher data final ausente | `request_id:Id`, `final_date:Date`, `revision:Revision`, `request_revision:Revision` | Somente o Gestor Geral. Conferir a viagem na prévia, validar data final a partir da ida e chamar a mesma operação de F01. Manter a previsão original vazia, registrar autor e instante e invalidar prévias afetadas. |
| Corrigir vínculo do abastecimento | `row_id:Id`, `vehicle_id:Id` | Selecionar veículo da mesma empresa, inclusive pelo histórico quando aplicável. Recalcular os projetos na data do abastecimento. Preservar placa de origem e ajustes manuais compatíveis. |
| Resolver possível duplicidade | `candidate_id:Id`, `resolution:same / distinct` e, quando aplicável, `canonical_id:Id` | Exibir as duas linhas. Se houver duplicidade confirmada, contabilizar um único abastecimento. Se forem distintos, contabilizar ambos. Preservar a decisão nos retries. |
| Distribuir | `source_id:Id`, `shares:[{project_id:Id,amount_cents:Money}]` e lançamentos opcionais de correção de km | Exigir vínculos válidos da empresa, conciliação exata e projetos sem repetição por fonte. Preservar as demais edições durante o recálculo. |
| Verificar sobreposição | Dados das versões confirmadas vigentes | Listar os dias em comum e comparar os valores por dia, categoria e projeto, inclusive linhas adicionadas e removidas. A sobreposição por si só não bloqueia. |
| Confirmar | `preview_id:Id`, `revision:Revision` | Rever os impedimentos e as versões das fontes na mesma transação consistente. Se a prévia estiver desatualizada, recalculá-la antes da confirmação. |
| Revisar | `report_id:Id`, `base_version_id:Id` | Partir da versão vigente, reaplicar fontes corrigidas, inclusões, remoções e retroativos elegíveis. Comparar as diferenças e exigir nova confirmação pelo Gestor Geral. |
| Exportar | `version_id:Id`, `format:pdf / xlsx` | Servir os arquivos gerados com os dados imutáveis da versão. Exibir os identificadores do relatório, período e versão. Nunca recalcular a partir dos registros operacionais atuais. |

| Condição | Efeito no fechamento |
| --- | --- |
| Viagem pendente ou devolvida com dias no intervalo | Bloquear cada intervalo que tiver ao menos um dia em comum com a viagem. Usar `departure_date ≤ end AND coalesce(return_date, departure_date) ≥ start`. Se a previsão estiver em branco, a pendência operacional bloqueia apenas o dia da ida. |
| Viagem aprovada sem previsão nem data final | No período que inclui a ida, exigir a data final para concluir a logística e para confirmar a prévia. Permitir informar em F01 ou F03. Nunca inferir o retorno pelo dia da ida. |
| Viagem aprovada ainda em andamento | Existindo previsão de retorno, dispensar segunda data. A viagem em curso, por si só, permite o fechamento. Prorrogar ou antecipar o retorno não muda a competência da verba. |
| Decisão financeira pendente | Bloquear apenas o intervalo que contém a data da ida até a decisão de cada beneficiário. Verba reprovada deixa de bloquear e não exige prestação. |
| Verba aprovada ou ajustada sem prestação válida | Bloquear o intervalo que contém a data da ida, inclusive para uso integral ou excedente sem complemento suficiente. Com o uso válido registrado, a devolução externa pendente não bloqueia. |
| Placa não identificada, suspeita de duplicidade, distância obrigatória ausente, falta de projeto ou distribuição com diferença de valor | Identificar a fonte com problema e a ação necessária. Bloquear até a resolução. |
| O conjunto de períodos confirmados cobre todos os dias civis de um mês | Considerar o mês fechado pela união dos dias cobertos. Nunca contar sobreposições duas vezes nem fechar o mês se faltar cobertura para algum dia. |
| Nova viagem retroativa criada diretamente após o fechamento | Preservar o relatório e avisar o Gestor Geral na prévia. A revisão dessa inclusão é opcional. Ao revisar, incluir uma única vez a verba elegível com uso registrado. A conciliação contábil com o Financeiro continua fora do SGI. |

#### Revisão e preservação de versões

| Mudança | Obrigação do SGI |
| --- | --- |
| Correção de valor utilizado em prestação já considerada | Exigir nova versão de todos os relatórios vigentes do SGI afetados, incluindo os sobrepostos. Preservar decisão original, prestação anterior e histórico. |
| Correção ou exclusão de manutenção com impacto financeiro | Permitir com a autorização correspondente. Comparar custo, data, projetos e parcelas antes e depois. Marcar os relatórios afetados nas datas de origem e destino, inclusive os que ganham ou perdem uma linha. |
| Novo serviço em dia confirmado de mês parcialmente aberto | Aplicar a mesma revisão obrigatória, mesmo que o relatório anterior ainda não referencie o novo ID. |
| Alteração cadastral sem impacto financeiro ou registro de devolução externa | Manter auditoria sem duplicar custos ou gerar revisão financeira apenas pela mudança de metadados. |
| Fechamento original do Bubble | Preservar o conteúdo e os valores importados em modo de leitura, sem recalcular nem redistribuir. |

1. Na transação da alteração, invalidar as prévias afetadas e registrar as pendências obrigatórias por relatório vigente (§ 4.5). Reunir os relatórios que continham a fonte e os que passam a incluí-la, sem contar o mesmo relatório duas vezes. Exibir **Revisão necessária** até a nova confirmação. Não sobrescrever a versão atualmente publicada.
2. O Gestor Geral gera a revisão de cada relatório, compara diferenças por dia, categoria e projeto e confirma. Revalidar fontes, revisões, sobreposições e pendências sob a mesma transação. Se houver concorrência, exigir nova prévia.
3. Gravar nova versão imutável, atualizar apenas a referência vigente do relatório confirmado, resolver somente as pendências incorporadas e registrar destinatários e jobs do PDF e XLSX. Não juntar referências de relatórios sobrepostos.
4. Distribuir o par da nova versão aos destinatários elegíveis do Financeiro após revalidação (§§ 11.2 e 12.3). Em falha de geração ou envio, manter a versão visível com o estado da entrega. Nunca recalcular a exportação com dados atuais.

**Critérios de aceitação**

- [ ] R$ 300 entre dois projetos resultam em R$ 150 para cada um. R$ 900 de manutenção entre três projetos resultam em R$ 300 para cada um. R$ 200 com 80 e 20 km resultam em R$ 160 e R$ 40. Ao distribuir R$ 100 em partes iguais entre três códigos, atribuir R$ 33,34 ao primeiro e R$ 33,33 a cada um dos demais.
- [ ] Corrigir uma placa desconhecida sem novo upload. A reimportação do mesmo arquivo não acrescenta abastecimentos e mantém todas as edições. Conciliar dois arquivos distintos, testando as duas decisões sobre duplicidade antes e depois da correção da placa.
- [ ] Uma viagem pendente de 30/01 a 02/02 bloqueia ambos os meses. Após aprovação, decisão ou prestação de verba pendente bloqueia somente janeiro. Reprovação ou prestação válida elimina o impedimento correspondente.
- [ ] Uma solicitação devolvida, com ida em 30 de janeiro e sem previsão de retorno, bloqueia somente 30 de janeiro. Após a aprovação, o Gestor Geral informa a data final na Logística ou no Rateio. Testar ambos os caminhos com 2 de fevereiro, manter a verba em janeiro e atualizar as prévias afetadas. Repetir com previsão original de retorno em 2 de fevereiro e verificar que o sistema dispensa uma segunda data.
- [ ] Confirmar os períodos de 1 a 15 e de 16 a 31 de janeiro e, depois, de 10 a 20 de janeiro. Mostrar dias em comum e diferenças. Manter três referências independentes às versões vigentes. Se um dia for removido da cobertura original antes da terceira confirmação, a lacuna deve permanecer caso nenhum outro período cubra esse dia.
- [ ] Uma nova viagem retroativa preserva o relatório anterior. Na revisão opcional, incluir o uso registrado uma única vez. Comparar cada parcela, total e versão na tela, no PDF e no XLSX, inclusive em retry.
- [ ] Com 01–15/01 e 10–20/01 confirmados e o mês ainda aberto, lançar manutenção de 12/01. Exigir duas revisões, preservar os dois originais e mostrar nova versão e distribuição de cada relatório.
- [ ] Corrigir uma prestação de R$ 100,00 para R$ 85,00. Com os R$ 15,00 de devolução ainda em aberto, permitir a revisão e conferir custo de R$ 85,00 em cada relatório atingido.
- [ ] Ao escolher março com despesas em janeiro e fevereiro, conferir contagem, total, confirmação e exclusão do cálculo, preservando o histórico. Alterar o conjunto antes do aceite e exigir nova conferência.
- [ ] Dividir R$ 100,01 em três pesos iguais. Atribuir R$ 33,34 aos dois primeiros e R$ 33,33 ao terceiro. Testar códigos iguais entre clientes, ordem das entradas invertida e peso zero.
- [ ] Distribuir R$ 100,02 entre A, B e C com pesos de 50%, 25% e 25%. Após truncar as parcelas para centavos, sobra R$ 0,01. O primeiro código com peso positivo recebe esse centavo. Conferir R$ 50,02, R$ 25,00 e R$ 25,00 nessa ordem.

<a name="sgi-8-4"></a>

### 8.4 — F04 · Grupos da empresa, escopo das permissões e controle da matriz

Verificar as permissões vigentes (§ 6) em cada operação. Manter separados o colaborador, a conta, os vínculos com grupos e os escopos das ações para preservar os limites individuais ao combinar grupos.

| Formulário de administração | Entrada | Validação e efeitos |
| --- | --- | --- |
| Unidade | `name:text`, `kind:headquarters / branch`, `city:MunicipalityCode` | Uma matriz e filiais distintas. Exigir município do catálogo local. |
| Setor | `name:text` na criação, `revision:Revision` na desativação | Somente Admin. Nome preenchido, escopo da própria empresa e proteção do Financeiro. Preservar vínculos de setores desativados e impedir novas atribuições a eles. |
| Vínculo da conta | `employee_id:Id`, `email:text`, `group_ids?:Id[]` | Validar a sintaxe do e-mail. Reutilizar a identidade de login verificada ao vinculá-la a outra empresa. Rejeitar identidade repetida na mesma empresa, segunda conta para um colaborador, vínculos entre dados de empresas distintas e correspondências de identidade ambíguas. Habilitar o primeiro acesso conforme § 7. |
| Administrador | `account_id:Id`, `revision:Revision` | Somente Admin ativo pode nomear outro Admin ou encerrar uma atribuição. Exigir conta elegível da empresa. Auditar as duas ações no commit. |
| Troca de e-mail de login | `email:text`, `revision:Revision` | Admin inicia verificação. Preservar a identidade compartilhada e os vínculos de outras empresas (§ 7.6). |
| Grupo | `name:text`, `grants:[{permission:code,scope:code,unit_id?:Id}]` | Exigir nome preenchido, códigos internos existentes e escopos compatíveis. Uma permissão por unidade deve apontar para uma unidade da empresa. Impedir delegação e atribuição de permissões globais. |
| Vínculo com grupo | `group_id:Id`, `account_id:Id` | Somente o administrador da empresa pode incluir ou remover membros. Grupo e conta devem pertencer à mesma empresa. |
| Titular do grupo reservado | `group_id:Id`, `expected_member_id:Id ou null`, `next_member_id:Id ou null`, `revision:Revision` | Exigir ambas as chaves. `null` representa a vacância. Sob lock, conferir titular esperado, conta ativa da matriz quando indicada e registrar mudança atômica. |
| Transferência | `vehicle_id:Id`, `unit_id:Id` | Acrescentar um evento ao histórico do veículo. Alterar imediatamente o escopo de gravação e preservar o acesso de leitura a toda a frota. |

- Remover uma permissão de um grupo sem remover seus membros. O usuário só mantém a ação se houver outro grant elegível. O administrador da empresa não pode alterar o catálogo de permissões.
- Manter o bloco protegido de Admin fora do catálogo de grupos. Uma empresa pode ter vários Admins. Impedir remoção, desativação ou mudança concorrente que deixe a empresa sem o último Admin ativo depois da ativação inicial. A suspensão global mantém as atribuições e bloqueia o acesso de todos.
- Permitir somente ao Admin desativar grupos personalizados. Preservar o histórico e encerrar imediatamente membros e grants desse grupo. Revalidar sessões e comandos pendentes. Conservar direitos recebidos por outros grupos. Rejeitar a desativação de grupos protegidos.
- Proteger a gestão dos setores no bloco do Admin. Conservar o identificador do Financeiro ativo e único na empresa, sem permitir sua desativação nem a transferência do marcador. Não inferir setor por nome ou grupo. A mudança de setor de uma pessoa exige reavaliação das entregas pendentes e autorizações individuais (§ 11.2).
- O grupo reservado mantém no máximo um Gestor Geral ativo da matriz. O Admin pode remover o titular sem substituto, inclusive com módulos em operação, e assume o risco da vacância. Mostrar as ações exclusivas indisponíveis e os avisos pendentes. Impedir atribuição automática ao Admin ou a outro grupo. Na designação, reavaliar as entregas da § 11.2.
- Gerir a titularidade exclusivamente pelo comando de designação. Negar entradas pelo endpoint genérico de membros, inclusive ao editar `group_ids`. Reavaliar a condição de matriz e o estado ativo da conta nas operações que afetam o titular. Uma perda de elegibilidade encerra o vínculo exclusivo e registra a vacância.

**Critérios de aceitação**

- [ ] Um gerente local da filial A que entra no Financeiro pode decidir sobre uma verba, mas não atualizar serviços da filial B. A remoção da última permissão financeira retira essa ação e preserva o acesso à manutenção local.
- [ ] O administrador da empresa mantém um grupo de consulta para colaboradores do Financeiro com conta. Sinalizar cada colaborador vinculado sem acesso de leitura aos relatórios confirmados, sem conceder permissão automaticamente. Verificar de novo após mudanças de setor, conta, permissão ou vínculo.
- [ ] A remoção de uma permissão mantém o vínculo com o grupo. Somente administradores podem gerenciar vínculos. O sistema rejeita a criação direta de permissões, a elevação de privilégios ao nível global e as atribuições entre empresas.
- [ ] Executar duas substituições simultâneas do mesmo titular. Uma é concluída, outra gera conflito e a aprovação baseada no vínculo antigo falha. Remover deliberadamente o titular sem substituto e verificar zero titulares ativos até a nova designação.
- [ ] Tentar desativar o último Admin, alterar o bloco protegido por grupo e atribuir a função por grant comum. Recusar as três operações. Nomear outro Admin pela ação auditada e exigir OTP no acesso administrativo.
- [ ] Desativar um grupo personalizado. Encerrar os vínculos atuais, preservar história e manter a permissão também concedida por outro grupo. Impedir a desativação do grupo reservado.
- [ ] A condição de passageiro, por si só, não dá acesso à solicitação. O sistema aceita o cadastro de colaborador sem login e rejeita o vínculo de uma segunda conta.

<a name="sgi-8-5"></a>

### 8.5 — F05 · Migração de registros e arquivos

**Execução futura.** Até a preparação da migração, trabalhar apenas com dados sintéticos. Na fase de migração, obter acessos privados e exportações de leitura com manifesto e mapa de unidades. Migrar 100% do histórico da AGF em escopo no Bubble para **uma única empresa**, sem data de corte. Mapear matriz e filiais separadamente. Conferir o pacote `agf-files/agf-codex`, o inventário de option sets e o checklist no recebimento dos insumos. O schema exposto não comprova contagens em produção nem permissões. Formalizar a sequência reproduzível em `SGI-Bubble-Migration-Guide.md` antes do primeiro ensaio integral futuro (§ 17). O guia e a exportação real não fazem parte da revisão documental atual.

#### Inventário de referência da origem

| Arquivo local | Referência do levantamento a reconferir | Interpretação |
| --- | --- | --- |
| `field-catalog.csv` | 71 tipos expostos e 823 campos de primeiro nível | As contagens se referem ao schema. Conciliar separadamente os IDs reais de produção. |
| `relationship-map.csv` | 207 campos de referência, inclusive referências do sistema | Verificar os vínculos de negócio independentemente dos metadados de criação. |
| `option-set-values.csv` | 183 valores registrados | Conferir os vínculos de origem antes de converter os valores em códigos de destino. |
| `bubble-schema.json` | O digest registrado para a origem coincide com o snapshot do Swagger no mesmo diretório | Confirma a procedência do inventário. A integridade da exportação completa exige verificação própria. |

#### Conciliação entre origem e destino

| Evidência na origem | Conceitos no destino | Verificação obrigatória |
| --- | --- | --- |
| `user`, `colaboradores` e referências ao solicitante | Colaborador, mapeamento de contas e solicitante original | Revisar mapeamentos ambíguos antes de vincular registros. Nunca inferir titularidade por `Created By`, e-mail ou matrícula. Excluir senhas e tokens. Conciliar setores e identificar o Financeiro protegido pela referência da empresa. Não confirmar endereços corporativos por inferência a partir do cadastro do Bubble. |
| Referências às unidades e `projetos` | Mapa aprovado de unidades e catálogo de projetos | Contemplar cada unidade de origem e todas as referências necessárias aos registros do escopo. Distinguir dados ausentes no legado de falhas no mapeamento. Relacionar separadamente tipos de veículo e modalidades de propriedade ao catálogo da empresa. Registrar opções sem correspondência para conciliação. |
| `logisticas`, `logisticas_dias`, `logisticas_colaboradores`, `logisticas_projetos` | Solicitações, períodos, participantes, projetos e decisões | Comparar listas inline com registros de associação. Preservar separadamente as referências a registros pai, filhos e temporários até a conciliação. Incluir solicitações devolvidas e pendentes. |
| `materiais`, `logisticas_materiais`, `materiais_documentos`, `materiais_arquivos` | Envio, envolvidos, itens, recebimentos, documentos e arquivos | Conferir os envolvidos, o estado de recebimento e a abertura do documento. Preservar a evidência original dos protocolos históricos. |
| `verbasolicitacoes`, `logisticas_verbascolaboradores` | Verbas por beneficiário e eventos de revisão | Distinguir valores solicitados, revisados pela Logística, decididos pelo Financeiro e temporários. Conciliar autorizações e uso registrado por beneficiário. Sem comprovação de uso de verba em aberto, aplicar a regra de prestação pendente. |
| `veiculos`, `veiculos_projetos`, `documentacaoveiculos`, `atualizacaokm` | Frota, projetos, histórico de unidades, documentos e leituras anteriores | Conciliar representações em listas e joins, mudanças de placa, leituras do hodômetro e acesso aos arquivos originais. |
| `manutencoes`, `manutencoes_projetos`, `manutencoes_fornecedores`, `manutencoes_arquivos` | Serviços executados, planos, vínculos de serviços, custos e notas fiscais | Conciliar datas e distâncias reais separadamente das previsões. Rastrear os componentes dos custos e as referências aos fornecedores. |
| `rateio`, `rateio_info`, `rateiologistica`, `rateiomanutencoes` | Relatórios históricos imutáveis e linhas indexadas por período | Conciliar totais originais e valores por projeto. Preservar o histórico confirmado em modo de leitura. Nunca recalculá-lo pela nova fórmula de rateio. |
| Listas relacionadas, option sets, tipos temporários ou de exportação e arquivos | Tratamento previsto no manifesto, correspondência com a origem e vínculos de anexos | Revisar todas as representações aplicáveis. Nomes por si só não justificam exclusões. Registrar e resolver cada divergência. |

#### Regras de transformação da v1

| Origem | Transformação e validação para o release |
| --- | --- |
| Projetos e clientes | Conciliar cada projeto antes da produção, incluindo os sem cliente identificado. Exigir classificação explícita como interno ou associação ao cliente correto. Ausência no Bubble não comprova uso interno. Reconciliar códigos e IDs por empresa e cliente. Uma logística legada sem projeto mantém o tratamento próprio da RN09. |
| Localidades e veículos | Cruzar os nomes e UF usados pelo Maps no legado com o catálogo do IBGE. Manter o valor de origem. Resolver homônimos, lacunas e conflitos de vigência de placa e projeto antes da liberação. |
| Ciclos preventivos ativos | Usar a última execução real válida do plano ou a referência inicial manual conciliada. Recalcular com 30 dias por mês e km do próprio serviço. Preservar a previsão original, a nova previsão e a divergência no manifesto. Resolver falta de base sem inventar leitura nem alterar o hodômetro. |
| Verbas em aberto | Migrar aprovadas ou ajustadas sem informação de uso como prestação pendente por beneficiário. Exigir regularização pelo Financeiro antes de novo fechamento da competência. Não presumir uso integral. Reprovadas não exigem prestação. |
| Fechamentos e documentos | Preservar cada relatório original e seus valores, mesmo quando diferirem da fórmula atual. Conservar e verificar arquivos históricos independentemente do limite de novos uploads. Não enviar avisos históricos nem criar revisões retroativas do legado. |

#### Plano de transição reproduzível (QA08)

| Etapa | Artefato obrigatório | Critério de conclusão |
| --- | --- | --- |
| 1. Inventário | Ambiente de origem, instante da captura, manifesto por tipo e ID legado, associações esperadas e referências a arquivos | Conciliar o inventário exposto com o editor do Bubble e a exportação real. Aprovar as regras de inclusão e a empresa de destino. |
| 2. Extração | Lotes privados e imutáveis da origem e conteúdo dos arquivos com digests | Confirmar a paginação completa, as contagens, o acesso a arquivos protegidos e a estabilidade dos identificadores de origem. Registrar todas as falhas. |
| 3. Transformação | Mapeamento versionado de tipos, IDs, unidades, opções, valores vazios, datas, fusos, decimais, relacionamentos e arquivos | Preservar os IDs brutos como texto. Resolver identidades e conversões de códigos. Registrar cada divisão ou fusão na tabela de correspondência. |
| 4. Carga | Execução de importação restrita à empresa | Carregar referências e identidades antes dos registros dependentes. Resolver ciclos, listas e anexos nas passagens seguintes. Nunca disparar notificações reais a partir do histórico. |
| 5. Dois ensaios completos | Em homologação isolada, produzir um relatório por execução com tempos, exceções, replay e testes de abertura. Cronometrar ao menos uma reversão. | Cobrir 100% do manifesto aprovado. A repetição não cria registros, vínculos, decisões, versões, custos ou arquivos adicionais. Registrar os tempos para calcular a janela da § 14.3. |
| 6. Cutover | Janela fora do horário comercial dimensionada pelos ensaios, delta final ou exportação congelada e conciliação | Repetir verificações após a última alteração na origem. Manter destino fechado até Marconi Vital validar e autorizar a entrada em produção (§ 14.3). |
| 7. Release | Verificação de acessos, testes operacionais e plano de reversão | Testar o primeiro acesso, uma solicitação original devolvida, um relatório legado e arquivos protegidos. Conciliar as novas gravações no destino antes de uma reversão. |

Para cada tipo de origem, dividir a quantidade de IDs distintos do escopo integralmente conciliados pela quantidade de IDs distintos esperados. Informar separadamente os tipos sem registros. Contar em separado as referências a anexos, os binários acessíveis e os relacionamentos conciliados. Acompanhar os totais da origem em centavos por categoria, projeto e período. Após a transformação, a contagem de linhas no destino, sozinha, não comprova a cobertura.

**Critérios de aceitação**

- [ ] Uma solicitação legada sem projetos exibe `Registro migrado sem projeto`. Desde o primeiro dia, o solicitante original pode adicionar um projeto e reenviar a mesma solicitação devolvida, com todo o histórico preservado.
- [ ] Cada ID de origem, vínculo e arquivo no escopo tem destino identificado e teste de abertura autorizada quando aplicável. Outra empresa não consegue acessá-lo. O replay do manifesto não gera duplicidades.
- [ ] Uma conta autorizada com `report.read` abre por período os relatórios do legado e vê a distribuição e os valores originais. O replay não copia credenciais, duplica dados nem envia e-mails.
- [ ] Comparar previsões antigas e recalculadas para planos com e sem execução. Resolver projetos ambíguos antes da produção. Distinguir prestação pendente de fechamento original preservado.

<a name="sgi-8-6"></a>

### 8.6 — F06 · Administração global de empresas

Disponibilizar ao Superadmin uma linha por empresa. Ampliar F06 exclusivamente para configuração dos módulos contratados, provisionamento único da matriz e do primeiro Admin e monitoramento do consumo agregado de armazenamento. Restringir toda operação de plataforma a sessão global verificada por senha e OTP.

| Operação | Entrada aceita | Resultado no servidor |
| --- | --- | --- |
| Listar | Paginação e filtro opcional por status | Somente identificador da empresa, código curto, nome, CNPJ, status de uso e ações de configuração permitidas |
| Cadastrar | `name:text`, `cnpj:text`, `company_code:text` | Atribuir um código curto globalmente exclusivo. O código é imutável após o cadastro. Propõem-se 3 a 12 letras ASCII ou dígitos e normalização em maiúsculas para a busca. Preservar o CNPJ como string, exigir nome preenchido e validar o identificador canônico. Rejeitar duplicidades conforme a regra de unicidade proposta. |
| Módulos contratados | `capability_codes:code[]`, `revision:Revision` | Mostrar dependências efetivas. Recusar remoção com dependência ou operação pendente (§ 8.0). Não alterar grants. |
| Primeiro administrador | `headquarters:{name,city:MunicipalityCode}`, `employee:{full_name,email}` | A UI global envia os dados mínimos iniciais uma única vez. Vincular a matriz, o primeiro colaborador, a conta e o papel protegido de administrador da empresa. Enviar a ativação por e-mail ao colaborador. Não listar colaboradores nem emitir sessão operacional para o superadministrador. |
| Editar | `name?:text`, `cnpj?:text` | Exigir pelo menos um campo permitido. Rejeitar código da empresa, status e campos de acesso, unidade ou usuário interno. |
| Suspender | Empresa identificada explicitamente e confirmação | Preservar todos os registros e arquivos. Revogar as sessões e bloquear novos acessos internos de imediato, conforme § 7. |
| Reativar | Empresa identificada explicitamente e confirmação | Voltar a permitir o acesso conforme os grants existentes. Exigir novas sessões. |
| Armazenamento | Empresa e período da medição | Exibir apenas totais de bytes e quantidade de arquivos por categoria, instante da medição e alertas de consumo. Sem acesso a arquivos ou outras informações internas. Aplicar 70%, 85% e 95% conforme a capacidade técnica do recurso (§ 12.1). |

#### Provisionamento inicial

1. Cadastrar a empresa e habilitar as funcionalidades contratadas. Determinar os pré-requisitos na mesma operação atômica. Registrar o responsável pela ação na plataforma e o histórico de alterações.
2. Aceitar dados iniciais somente de empresas cujo provisionamento ainda não foi concluído. Reservar um registro de provisionamento único, validar a primeira conta e gravar os vínculos da empresa antes de liberar o acesso. Vincular os retries no provedor a essa reserva. Carregar de forma idempotente os sete setores e os dois catálogos da § 8.0 antes do primeiro cadastro comum, mesmo com RH inativo. O Superadmin não escolhe nem modifica os dados de referência internos.
3. Enviar instruções de primeiro acesso. Se o envio falhar, tentar novamente para a mesma conta. Retornar ao superadministrador apenas o status da configuração. O primeiro administrador ativa a conta por e-mail conforme § 7 e assume a administração interna.
4. Para a empresa de destino do Bubble, conciliar a matriz e o primeiro colaborador com a tabela de correspondência da migração antes de criar outro registro. Impedir que o superadministrador provisione acesso para si mesmo.

**Critérios de aceitação**

- [ ] Provisionar uma empresa vazia, repetir o comando e conferir a existência de uma única matriz, um primeiro colaborador e um administrador inicial. Uma segunda operação independente de bootstrap falha. O superadministrador não pode consultar dados internos nem administrar usuários posteriores. Conferir sete setores, nove tipos e sete modalidades, sem duplicação nem alteração em outra empresa.
- [ ] A alteração de módulos contratados em A segue as regras de ativação (§ 8.0) e mantém inalteradas todas as permissões de usuários e a empresa B.
- [ ] Abrir o indicador agregado de uma empresa sem obter nome, link ou identificador de documento. Negar tentativa de consulta direta ao arquivo pelo papel global. Validar painel a 70% e painel com e-mail nos níveis de 85% e 95%.
- [ ] Uma empresa com matriz e duas filiais aparece uma vez. O superadministrador pode editar nome e CNPJ, mas não consultar veículos, atribuir permissões, acessar arquivos ou excluir empresas.
- [ ] Suspender A com duas sessões enquanto B tem uma. As duas sessões de A perdem acesso de leitura e gravação, B continua operando e novos logins em A falham. Após a reativação, as duas sessões antigas de A continuam inválidas e uma nova sessão de A acessa os dados preservados.

---

*Confidencial — SGI*

## § 9 — Third-Party Integrations

→ Cross-reference: Business PRD § 5 — Operações de aplicação e integrações / § 4 — Modelo de dados / § 8 — Stack tecnológica <a name="sgi-9"></a>

<a name="sgi-9-1"></a>

### 9.1 — Contratos de integração

| Integração | Finalidade | Versão do SDK ou da API | Método de autenticação | Webhooks | Tratamento de falhas |
| --- | --- | --- | --- | --- | --- |
| Exportação do Bubble da AGF | Migração para uma empresa e preservação de evidências | Exportação versionada da futura captura e manifesto da AGF (§ 8.5) | Acesso privado de leitura restrito, a obter durante a migração | Dispensa eventos de entrada | Retomar a partir do manifesto, preservar exceções e bloquear o release se faltarem evidências |
| Fornecedor de combustível | Upload de CSV pelo Gestor Geral | Layout físico a identificar com a amostra real (§ 8.3) | Importação autorizada no SGI | N/A — arquivo | Isolar linhas inválidas, preservar a fonte bruta conforme § 4.8 e corrigir a prévia |
| IBGE | Carga inicial e atualização periódica do catálogo local de municípios | [Tabela de códigos](https://www.ibge.gov.br/explica/codigos-dos-municipios.php), versão registrada a cada carga | Fonte pública, importador restrito | N/A — carga em lote | Manter a última versão íntegra até validar a substituta |
| Brevo | Supabase Auth por SMTP. Códigos próprios do SGI, e-mails operacionais e distribuição do par pela API HTTPS | [API transacional](https://developers.brevo.com/reference/send-transac-email) | Credencial SMTP no Auth e chave de API nas Edge Functions | Dispensável | Persistir estados e tentativas. Conciliar aceite incerto antes de repetir dentro da validade. |
| Supabase Auth | Ativação de conta, autenticação e recuperação | Versões dos clientes em § 3 | Autenticação server-side | Dispensável | Negar acesso quando a verificação falhar e permitir nova tentativa |
| Supabase Storage | Arquivos históricos, documentos operacionais e exportações confirmadas | Versões dos clientes em § 3 | RLS por usuário e worker de background com acesso restrito | Dispensável | Bloquear a entrega do conteúdo indisponível e manter referências verificadas para reparo |
| Sentry e Better Stack | Erros e disponibilidade externa (§ 14.2) | Fixar SDK e configuração na integração | Chaves e sondas de escopo mínimo por ambiente | Sem dependência de webhook de entrada | Alertar falhas de monitoramento e validar a cobertura antes do serviço real |
| Inspeção antivírus | Analisar anexos em quarentena antes da liberação | Selecionar o mecanismo na integração conforme § 12.1 | Leitura restrita ao objeto a inspecionar | Dispensável | Reter em quarentena, repetir na validade e impedir acesso sem resultado limpo |

<a name="sgi-9-2"></a>

### 9.2 — Dados trocados

| Integração | Dados enviados | Dados recebidos | Dados pessoais | Armazenamento local |
| --- | --- | --- | --- | --- |
| Bubble | Seleção controlada de exportação ou requisição autorizada de leitura | Linhas, vínculos e bytes de arquivos do escopo | Dados de colaboradores, solicitantes, partes envolvidas e documentos | Sim, registros mapeados e evidências de migração com acesso restrito |
| Fornecedor de combustível | Dispensa chamadas de saída | Placa, horário, valor e leitura informada pelo motorista | Dados do veículo com potencial de identificação | Sim, bruto por 90 dias após conciliação e evidências conforme § 4.8 |
| IBGE | Solicitação do lote público. Nenhuma pesquisa de usuário enviada ao provedor | Códigos nacionais, nome e UF | Nenhum dado pessoal do SGI | Sim, referência única compartilhada com histórico de vigência |
| Brevo · API HTTPS e SMTP do Auth | Destinatário necessário, conteúdo específico da finalidade e anexos vinculados à versão quando aplicável | Aceitação ou falha e referência de entrega disponível | E-mail do destinatário, conteúdo operacional e dados do relatório quando aplicável | Status e referências de entrega. Excluir dos logs os códigos de segurança em claro e as credenciais de e-mail. |
| Supabase Auth | Dados de login ou verificação exigidos pelo método escolhido | Subject verificado e resultado da sessão | E-mail de login e dados de autenticação | Mapeamento do subject e estado de revogação. Não copiar senhas do Bubble. |
| Supabase Storage | Bytes, chave opaca do objeto e metadados mínimos | Referência do objeto armazenado e conteúdo autorizado | Notas fiscais, documentos de pessoal e dados operacionais quando presentes | Metadados, digest e vínculos de titularidade |
| Monitoramento | Somente dados técnicos minimizados, correlação opaca e sondas controladas | Incidentes, tempos e alertas | Excluir conteúdo pessoal, cabeçalhos sensíveis, tokens, corpos e URLs com parâmetros | Eventos técnicos sujeitos à § 4.8 |
| Inspeção de anexos | Bytes privados estritamente necessários à verificação | Veredito, instante e digest | Potencial conteúdo pessoal no próprio documento | Controlar acesso, local e descarte. Vedada cópia para telemetria. |

Usar a mesma conexão SMTP da Brevo no Supabase Auth para o primeiro acesso, a confirmação de outro vínculo, a recuperação e o código após a senha de Admin e Superadmin. A função solicita o envio ao Auth e o broker conserva a finalidade e o escopo de cada tentativa. A confirmação independente do destino corporativo tem regras próprias (§ 7.6). Isolar ambientes e restringir os destinatários dos ensaios. [SMTP do Supabase Auth](https://supabase.com/docs/guides/auth/auth-smtp)

| Fase | Remetentes e operação no Brevo |
| --- | --- |
| Desenvolvimento gratuito | Um remetente comum verificado para todas as categorias. Manter modelos separados por evento. Usar somente destinos controlados. |
| Após contratação do Brevo pago, ao iniciar testes com usuários reais | Usar três remetentes verificados por finalidade, `acesso@` para ativação, verificação, OTP e recuperação, `notificacoes@` para avisos operacionais e `relatorios@` para o par de relatórios ou seu link. Em homologação, usar identidades de envio autorizadas para teste, sem exigir DNS do domínio final. |
| Entrada em produção | Completar os endereços com o domínio de envio definido por Marconi Vital, autenticar o domínio, conferir DNS e verificar identidade, retorno e entrega de cada remetente. |

Os prefixos acima indicam a finalidade. Os endereços efetivos e IDs dos modelos são específicos do ambiente. Manter um modelo versionado por evento e testar OTP, anexos e link. Dimensionar a cota com folga sobre o pico medido, incluindo códigos, avisos, resumos e novas tentativas. Verificar limites, contrato e locais de processamento antes do uso com dados reais. Em entrega incerta, conferir os registros transacionais do Brevo pela referência da mensagem e pela chave de entrega antes de repetir. Manter o resultado em conciliação se inconclusivo. O SGI registra o identificador da mensagem aceita pela API. O webhook é dispensável.

Para a v1, a seleção de cidades usa somente o catálogo local do IBGE. Integração em tempo de uso com Google Maps, pesquisa de endereços, mapas e rotas [Out of Scope — deferred to V1/V2]. Checkout, cobrança de assinaturas e sincronização contínua com o Bubble [Out of Scope — deferred to V1/V2].

---

*Confidencial — SGI*

## § 10 — Performance, Scalability & Reliability

→ Cross-reference: Business PRD § 7 — Requisitos não funcionais e aceitação / § 10 — Definições encaminhadas ao TRD / § 1 — Visão geral <a name="sgi-10"></a>

<a name="sgi-10-1"></a>

### 10.1 — Metas de serviço e carga de referência (QA08)

A previsão inicial é de até 80 usuários em produção. Preservar o ensaio com 100 simultâneos. Os valores aprovados para a v1 são critérios de aceitação. Registrar os resultados medidos em staging e em produção separadamente. As propostas complementares precisam de validação de engenharia. Nenhum valor nesta tabela comprova desempenho já medido ou garantia contratual dos provedores.

| Métrica | Situação na v1 | Meta | Método de medição |
| --- | --- | --- | --- |
| Leituras comuns da API | Aprovada | p95 ≤ 400 ms | Medir a duração por rota de leitura até a resposta, incluindo autorização e acesso ao banco |
| Gravações comuns da API | Aprovada | p95 ≤ 800 ms | Medir por rota até a resposta após o commit. Medir a execução de jobs separadamente |
| Carregamento da página | Aprovada | LCP p75 ≤ 2,5 s | Medir o Largest Contentful Paint no login, na lista de solicitações e no wizard de solicitação por dispositivo |
| Importação de CSV | Aprovada | p95 ≤ 60 s para 10.000 linhas de abastecimento | Medir da aceitação da importação até a prévia disponível para edição, incluindo fila e validação |
| Geração de relatório | Aprovada | p95 ≤ 120 s para 10.000 linhas | Medir da confirmação até a disponibilidade conjunta do PDF e do XLSX da versão, incluindo fila e gravação dos dois arquivos |
| Disponibilidade | Aprovada | ≥ 99,5% por mês civil | Verificar em produção o domínio próprio e uma leitura autenticada. No piloto, usar o endereço isolado da homologação e relatar separadamente. Dividir o tempo disponível pelo tempo total do mês em `America/Sao_Paulo`. Contar uma única vez intervalos de indisponibilidade que coincidam |
| Carga de referência | Aprovada | 100 usuários ativos simultâneos em pelo menos 2 empresas, com 100.000 solicitações e 10.000 veículos no total | Distribuir dados e tráfego entre as empresas. Medir as metas sob carga e conferir o isolamento. Os volumes são de ensaio e não impõem cotas comerciais |
| Tempo até a interação | Proposta | p95 ≤ 3,5 s | Medir até o primeiro campo obrigatório do formulário aceitar dados |
| Taxa de erro do servidor | Proposta | < 0,5% em 30 minutos | Dividir as respostas 5xx pelo total de requisições na janela |
| Tempo de execução das queries | Proposta | p95 ≤ 100 ms para queries interativas | Medir por padrão de query e escopo, inclusive em consultas de fila e período |
| Entrega de e-mail | Proposta | p95 ≤ 5 minutos até a aceitação pela Brevo de mensagens operacionais e ≤ 60 s para códigos | Medir separadamente o tempo em fila, a aceitação pela Brevo e as falhas |

**Protocolo proposto para o ensaio.** Após cinco minutos de aquecimento, executar 30 minutos de tráfego misto, com 80% de leituras e 20% de gravações, na carga de referência. Incluir diferentes perfis e executar jobs de importação e geração de relatórios. Repetir as duas operações com 10.000 linhas em amostras independentes e registrar quantidade, distribuição e p95 de cada operação. Em mobile, executar 30 navegações com cache frio por fluxo principal em 390 × 844, com download de 4 Mbps, upload de 1 Mbps e latência de ida e volta de 150 ms. Testar em desktop a 1360 × 900. Separar falhas das latências bem-sucedidas e registrar o volume de erros e timeouts.

Em um mês de 30 dias, a meta de 99,5% de disponibilidade admite até 3 h 36 min de indisponibilidade acumulada. Uma recuperação do banco em 4 h pode cumprir o RTO e ainda violar a meta mensal. Apurar e reportar os dois indicadores separadamente.

| Requisito invariável | Critério de aceitação | Verificação |
| --- | --- | --- |
| Cobertura da migração | 100% do escopo aprovado na origem, sem corte de data | Conferir manifesto, vínculos, leitura efetiva dos arquivos, valores e replay |
| Duplicação de efeitos de negócio no replay | Zero | Repetir o lote de migração, a importação do arquivo de abastecimentos e o comando de confirmação |
| Suspensão de empresa | Nenhuma ação protegida bem-sucedida após o commit da revogação | Duas sessões de A e uma de B, com leituras, gravações, renovação e acesso a arquivos simultâneos |
| Conciliação financeira | Diferença de zero centavos por fonte e versão | Comparar a origem com as parcelas e, em seguida, a UI, o PDF e o XLSX com o mesmo snapshot |

<a name="sgi-10-2"></a>

### 10.2 — Capacidade e isolamento

| Área | Restrição ou proposta de implementação |
| --- | --- |
| Horizontal scaling | Compartilhar entre as instâncias os estados de acesso, idempotência e versionamento. Quantidade de instâncias e gatilhos de escala [TBD — pending engineering input]. |
| Índices | Nos dados de empresa, iniciar os índices pelo tenant. Cobrir solicitante e data, estado de avaliação e período da viagem, decisão e prestação por competência, veículo e dia, unidade, vínculo e ação, intervalo de relatório, digest e avisos pendentes. Indexar a auditoria por veículo e instante. Aplicar a unicidade condicional dos códigos por cliente ou projeto interno e das placas ativas (§ 4). Verificar os planos de execução com a carga de referência. |
| Caching | Revalidar a autorização para leituras privadas. Nunca conceder acesso com base em dados desatualizados de vínculos com grupos ou unidades, módulos ou suspensão. Invalidar o cache quando as permissões mudarem. Propõe-se TTL zero em cache compartilhado para conteúdo protegido e um ano apenas para assets imutáveis com hash. |
| Processamento em background | Persistir identificadores, tentativas e resultados das tarefas. Retomar a renderização, as importações e os avisos independentemente das requisições do usuário. Rever versão e destinatários a cada retry. Propõe-se começar com quatro slots de jobs, no máximo dois por empresa. Ver § 11 para retries de entrega. |
| Confirmações simultâneas | Serializar a confirmação em relação às alterações relevantes nas fontes. Comparar a revisão da prévia e o conjunto de fontes, inclusive novas viagens pendentes. Rejeitar tentativas desatualizadas antes de criar a versão. |

<a name="sgi-10-3"></a>

### 10.3 — Requisitos de recuperação

Medir o RTO desde a indisponibilidade até a retomada validada e o RPO pela distância entre o incidente e o último ponto consistente recuperável. Validar os objetivos do banco e dos arquivos e a cópia independente dos objetos antes do release. Os tempos identificados como proposta são parâmetros de ensaio.

| Cenário | RTO | RPO | Procedimento de recuperação |
| --- | --- | --- | --- |
| Perda de instância em operação · proposta | 15 min | 0 transações perdidas após o commit | Recuperar a capacidade de atendimento, verificar a revogação de sessões e repetir comandos registrados sem duplicar alterações |
| Perda, corrupção ou interrupção do banco · aprovado | ≤ 4 h | ≤ 15 min | Interromper gravações inseguras, restaurar o ponto consistente escolhido e validar escopo, permissões, vínculos, saldos e versões |
| Perda ou corrupção de arquivos · aprovado | ≤ 8 h | ≤ 24 h entre pontos consistentes recuperáveis | Restaurar bytes e manifesto, comparar IDs, versões, tamanhos e digests antes da liberação (§ 10.4). |
| Indisponibilidade regional | Aplicar o RTO de cada componente | Aplicar o RPO de cada componente | Validar previamente região alternativa, autorização de transferência, cópias independentes e restauração isolada. Registrar o local efetivo e testar antes da liberação. |
| Importação ou cálculo incorreto · proposta | 4 h | 15 min | Isolar o lote, conciliar os vínculos afetados, reprocessar as entradas corrigidas e preservar as versões confirmadas |
| Interrupção da Brevo · proposta | 4 h após a recuperação do provedor | 0 entregas perdidas entre as já registradas para envio | Preservar as entregas pendentes. Rever a elegibilidade, ignorar códigos expirados e reenviar o mesmo par de arquivos da versão. |

<a name="sgi-10-4"></a>

### 10.4 — Backup e testes de recuperação

- **Banco de dados.** Na contratação do Supabase Pro para testes com usuários reais, incluir [recuperação pontual (PITR)](https://supabase.com/docs/guides/platform/backups). Medir a janela contratada e demonstrar RPO ≤ 15 min e RTO ≤ 4 h na carga de referência. Uma cópia diária isolada não cobre o objetivo. Durante o desenvolvimento gratuito, testar a lógica com dados sintéticos sem alegar atendimento das metas do plano pago.
- **Arquivos.** O backup do banco preserva os metadados dos objetos do Storage. Para preservar também o conteúdo, a cada 24 horas fazer backup independente e criptografado dos bytes dos objetos privados e do manifesto de IDs, versões, tamanhos e digests. Manter janela móvel inicial de 30 dias com acesso separado. Monitorar falhas e idade da última cópia válida. Tratar idade superior a 24 h como incidente. Restaurar arquivos em até 8 h e limitar a exposição a 24 h. Aplicar a política central da § 4.8 e validar os locais de armazenamento, com prioridade para São Paulo.
- **Restauração conjunta.** Comparar as referências do banco restaurado com o manifesto de arquivos. Se o banco estiver mais recente, registrar os objetos faltantes, preservar os vínculos, bloquear o acesso a conteúdo ausente ou com digest divergente e informar as lacunas a Marconi Vital. Recuperar a partir de uma fonte válida e verificar o digest antes de liberar. Isolar também objetos sem referência.
- **Ensaio.** Antes do release e a cada trimestre, restaurar em projeto isolado. Medir tempo e perda real de dados, executar A22, A26 e A29–A30, validar acessos, digests, totais e versões. Invalidar sessões anteriores, verificar revogações e conciliar comprovantes de entrega antes de reativar jobs e e-mails. Registrar evidências e desvios por componente.

---

*Confidencial — SGI*

## § 11 — Notifications & Communication

→ Cross-reference: Business PRD § 2 — Funcionalidades centrais / § 3 — Regras de negócio / § 6 — Requisitos de interface e experiência <a name="sgi-11"></a>

<a name="sgi-11-1"></a>

### 11.1 — Tipos de notificação

| Tipo | Evento | Destinatário | Canal | Provedor | Modelo lógico do e-mail |
| --- | --- | --- | --- | --- | --- |
| Código de primeiro acesso | Ativação elegível ou reenvio | Conta vinculada | E-mail | Brevo SMTP | `acesso.ativar` |
| Código de recuperação | Redefinição de senha elegível ou reenvio | Conta vinculada | E-mail | Brevo SMTP | `acesso.recuperar` |
| Verificação da troca de login | Admin solicita a mudança de e-mail de um vínculo local | Novo endereço em verificação | E-mail | Brevo API HTTPS | `acesso.trocar` |
| OTP de login administrativo | Senha válida para a empresa ou plataforma | Admin ou Superadmin da tentativa | E-mail de login | Supabase Auth e Brevo SMTP | `acesso.administrativo` |
| Confirmação de destino corporativo | Pedido ou reenvio pelo titular autenticado e elegível (§ 7.6) | E-mail corporativo atual da própria conta no Financeiro | E-mail com código, sem relatório | Brevo API HTTPS | `acesso.destino` |
| Aprovação operacional | Solicitação aprovada na avaliação | Solicitante | E-mail | Brevo API HTTPS | `aviso.aprovar` |
| Correção necessária | Solicitação devolvida | Solicitante | E-mail e notificação no aplicativo, com acesso à correção | Brevo API HTTPS e SGI | `aviso.corrigir` |
| Reprovação operacional | Solicitação reprovada | Solicitante | E-mail | Brevo API HTTPS | `aviso.reprovar` |
| Criação direta com materiais | Gestor Geral cria o envio já aprovado | Remetente e destinatário, exceto o próprio autor. Identificar quem criou a logística como Gestor Geral | E-mail e notificação no aplicativo | Brevo API HTTPS e SGI | `aviso.material` |
| Decisão financeira individual | Aprovação, ajuste ou reprovação de uma verba | Solicitante | E-mail e notificação no aplicativo, separados do status da viagem | Brevo API HTTPS e SGI | `aviso.verba` |
| Alteração local na frota | Toda alteração local concluída no registro, documentos, manutenção ou intervalo de serviço | Gestor Geral vigente | E-mail e notificação no aplicativo | Brevo API HTTPS e SGI | `aviso.frota` |
| Exclusão de veículo ou manutenção | Exclusão lógica concluída na matriz ou em filial | Gestor Geral, salvo quando ele próprio excluiu. Registrar o log em ambos os casos | E-mail e notificação no aplicativo | Brevo API HTTPS e SGI | `aviso.excluir` |
| Alerta de preventiva | A data ou a quilometragem atinge a antecedência configurada ou o vencimento | Somente o Gestor Geral | Somente no aplicativo | SGI | Somente SGI |
| Lembrete de verba em atraso | Diariamente às 08h em `America/Sao_Paulo`, após o fim do mês civil de competência, enquanto houver decisões individuais pendentes | Avaliadores ativos do Financeiro dessa empresa com acesso vigente e `allowance.decide` | E-mail | Brevo API HTTPS | `aviso.resumo` |
| Rateio confirmado | Primeira confirmação ou revisão, após a conclusão dos dois arquivos | Somente colaboradores do Financeiro com acesso vigente ao SGI na empresa do relatório (§ 11.2) | E-mail corporativo com PDF e XLSX ou, por excesso de tamanho, link autenticado para o mesmo par (§ 12.3) | Brevo API HTTPS | `relatorio.versao` |
| Lançamento retroativo | Viagem elegível registrada após o fechamento do período | Gestor Geral | Aviso na prévia | SGI | Somente SGI |
| Consumo de armazenamento | Uso da capacidade técnica alcança 70%, 85% ou 95% (§ 12.1) | Superadmin, somente dados agregados | Painel a partir de 70%. Painel e e-mail a partir de 85% e no nível crítico de 95%. | SGI e Brevo API HTTPS | `aviso.capacidade` |

As chaves lógicas são uma proposta de identificação interna. Vincular cada uma ao modelo de seu ambiente na integração (§ 9.2). Não representam IDs já criados no Brevo. No plano gratuito, todos os e-mails usam o mesmo remetente verificado.

<a name="sgi-11-2"></a>

### 11.2 — Modelo de entrega e preferências

- Registrar a entrega pendente no commit do evento de negócio. Em toda notificação operacional interna, exigir acesso vigente do destinatário ao SGI na empresa do evento. Avisos agregados da plataforma seguem § 8.6. Os códigos de ativação, troca de login, recuperação, acesso administrativo e verificação do destino corporativo seguem as finalidades e a elegibilidade da § 7. Uma ação negada ou desfeita por rollback não gera notificação de alteração. Nos retries, evitar duplicidades por evento, canal, destinatário e versão, quando aplicável.
- Para cada versão confirmada, verificar na própria empresa se `employees.department_id` aponta para um setor com `departments.is_finance = true`. Exigir também conta interna ativa, verificada e habilitada para login nessa empresa (§ 7.1). Dispensar sessão aberta. Excluir o colaborador sem conta, mesmo que tenha e-mail corporativo, e quem só tem conta em outra empresa. A distribuição independe de `report.read` e `allowance.decide`. Conceder essas permissões a outro setor não o inclui na lista.
- Registrar uma obrigação por colaborador elegível e versão. Antes de cada envio ou retry, revalidar empresa, setor, vínculo, conta e endereço corporativo verificado. Excluir quem perdeu a elegibilidade. Não usar o e-mail de login como alternativa automática. Agrupar por endereço corporativo, empresa e versão, preservando os vínculos individuais para conciliação e autorização de downloads. Sinalizar endereços ausentes ou sem verificação e versões sem destinatário elegível.
- Para endereços pendentes ou alterados, manter a obrigação individual em espera por verificação, sem anexos, link ou consumo de tentativas. Ao confirmar a revisão do endereço, reavaliar apenas as entregas ainda devidas. Encerrar a obrigação se a conta perder o acesso ou o vínculo com o Financeiro. Ao reagrupar o envio, deduplicar por empresa, versão e destino verificado. Nunca redirecionar automaticamente uma entrega concluída. Em caixas compartilhadas, aplicar a restrição de acesso e as confirmações pessoais da § 7.6.
- Às **08h em `America/Sao_Paulo`**, todos os dias, inclusive sábados, domingos e feriados, enviar um resumo por empresa, competência cujo mês civil já terminou, data civil e avaliador do Financeiro com acesso ativo e `allowance.decide`. Começar no dia seguinte ao fim do mês da saída. Revalidar antes de cada tentativa. Encerrar ao resolver a última decisão. Prestação ou devolução pendente sem decisão em aberto não gera lembrete. A repetição da tarefa no mesmo dia não duplica o resumo.
- Registrar as tentativas e o estado de falha sanitizado separadamente do status de negócio. A aceitação pela Brevo não comprova a entrega na caixa de entrada. Em caso de resultado incerto, conciliar antes de qualquer reenvio automático.
- As mensagens operacionais obrigatórias não admitem opt-out. Na criação direta de materiais, deduplicar por pessoa e canal, omitir o autor e identificar o Gestor Geral que criou a logística. Não simular uma aprovação posterior. Aplicar os avisos de decisão do Financeiro normalmente quando houver verba.
- Se a exclusão também constituir uma alteração local, registrar apenas um evento de aviso por canal. Em qualquer exclusão, manter o log mesmo quando o Gestor Geral for o autor e não houver aviso.
- Se não houver Gestor Geral, preservar cada aviso devido ao cargo nos dois canais como `waiting_for_lead`. Não consumir tentativas nem redirecionar ao Admin. Na designação, resolver o titular ativo, revalidar o acesso antes de entregar e aplicar a exceção de autoria. Se houver troca antes da entrega, reavaliar o titular. Para alertas de preventiva, recalcular o estado atual na nomeação, sem enviar e-mail ou repetir alertas superados.

<a name="sgi-11-3"></a>

### 11.3 — Agendamento de entregas

| Tarefa | Prazo e resultado |
| --- | --- |
| Notificações de negócio | Tentar após o commit. Em falhas transitórias, propõe-se repetir após 1, 5, 15, 60 e 240 minutos. Parar quando houver recusa permanente, perda de elegibilidade ou sexta tentativa sem sucesso. Manter um registro para retry manual. |
| Códigos de segurança | Aplicar § 7.5. Não reenviar automaticamente um código expirado, consumido, bloqueado ou substituído. O reenvio autorizado emite novo código e invalida o anterior. |
| Lembrete de decisões | Todos os dias às 08h de São Paulo conforme § 11.2. Não enviar se a pendência já tiver sido resolvida. |
| Distribuição de versão | Enviar uma mensagem por endereço elegível (§ 11.2) com os dois arquivos da versão ou, exclusivamente na exceção da § 12.3, acesso ao par. Guardar o modo e os dois digests. Registrar falhas de entrega. |
| Status | Distinguir espera por titular, espera por verificação de destino, pendente, em processamento, entregue no aplicativo, aceito pela Brevo, inelegível, falha e resultado desconhecido. O aceite da Brevo comprova apenas a submissão ao provedor. Mostrar ao Gestor Geral os estados agregados da versão em acompanhamento. O resultado incerto exige conciliação antes de nova tentativa. |

<a name="sgi-11-4"></a>

### 11.4 — Menu de notificações

Listar os eventos do destinatário atual do mais recente ao mais antigo. Indicar os itens não lidos, exibir um estado vazio, permitir a confirmação de leitura e oferecer um destino autorizado. Conferir o acesso vigente antes de exibir detalhes ou seguir um link. Recalcular os alertas preventivos com o plano atual do veículo. Evitar duplicidade quando os dois critérios de alerta forem atendidos. Invalidar o menu após novo evento autorizado ou alteração de permissões e revalidá-lo quando a tela recuperar o foco.

---

*Confidencial — SGI*

## § 12 — File Handling & Media

→ Cross-reference: Business PRD § 2 — Funcionalidades centrais / § 4 — Modelo de dados / § 5 — Operações de aplicação e integrações / § 7 — Requisitos não funcionais e aceitação <a name="sgi-12"></a>

<a name="sgi-12-1"></a>

### 12.1 — Contratos de arquivos

| Finalidade | Conteúdo identificado | Responsável pela gravação | Escopo de leitura ou entrega |
| --- | --- | --- | --- |
| Anexo de envio de materiais | Comprovante ou imagem opcional | Solicitante autorizado ou Gestor Geral na criação direta | Acesso pela solicitação conforme permissão. No protocolo, liberar os anexos específicos do envio ao remetente e ao destinatário. |
| Protocolo | Documento do envio aprovado e arquivos históricos preservados | Sistema na aprovação, na criação direta ou na migração | Remetente e destinatário com acesso a protocolos, mesmo sem acesso à solicitação. Só o destinatário confirma. O vínculo não abre a logística completa, outros anexos ou dados financeiros. |
| Registro Veicular | Certificado de registro e demais documentos do veículo | Usuário autorizado a editar a frota | Consulta à frota da empresa, inclusive por gerentes locais autorizados de outras filiais |
| Manutenção | Arquivo de nota fiscal opcional e evidências históricas. Referência da nota fiscal e custo obrigatórios no registro do serviço | Usuário autorizado a editar o serviço | Escopo vigente de consulta ao histórico do registro de origem |
| Importação de abastecimentos | CSV | Gestor Geral | Somente o Gestor Geral, para conciliação |
| Relatório confirmado | PDF e XLSX da mesma versão | Sistema a partir do snapshot | Somente o Gestor Geral exporta no módulo. `report.read` permite consulta. Entrega restrita à lista da § 11.2, inclusive no caso excepcional da § 12.3. |
| Fechamento histórico | Conteúdo e arquivos originais do histórico | Migração controlada | Usuários com `report.read` consultam o histórico em modo de leitura. A migração não dispara e-mails. |
| Evidências da migração | Manifesto, mapeamento e exceções privadas | Processo de migração | Apenas no contexto restrito da migração |

| Atributo | Especificação |
| --- | --- |
| Tipos aceitos | Para novos anexos de materiais, documentos de veículos e comprovantes de manutenção, aceitar somente PDF, JPG, JPEG e PNG. `.jpg` e `.jpeg` identificam `image/jpeg`. Validar extensão, tipo declarado, assinatura e conteúdo real. CSV é exclusivo da importação de abastecimentos. O sistema gera PDF e XLSX dos relatórios. |
| Tamanho máximo por arquivo | 10 MB por novo anexo operacional, inclusive o limite. Para o contrato em bytes, usar a convenção decimal de 10.000.000 bytes. Rejeitar 10.000.001 bytes com `FILE_TOO_LARGE`. Validar no servidor. |
| CSV e arquivos históricos | Proposta para o CSV de abastecimentos de até 25 MiB e 50.000 linhas de dados, apenas para ensaios sintéticos. Não fixar limites do leitor real antes da amostra e dos testes da § 8.3. Conciliar os arquivos históricos independentemente dos limites e formatos de novos uploads. Preservar a evidência em armazenamento privado. O CSV bruto segue a retenção da § 4.8. O acervo migrado conserva os originais. |
| Consumo por empresa | Sem cota comercial agregada de armazenamento na v1. Medir e apresentar ao Superadmin o total de bytes, quantidade de arquivos, categoria, empresa, instante da medição e alertas. Omitir nomes, URLs, IDs de objetos e dados pessoais. Medir o uso em relação ao limite técnico real do recurso no plano vigente, no escopo correspondente. Sem limite conhecido, indicar medição indisponível em vez de inventar uma cota. |
| Patamares de consumo | Aplicar a maior faixa alcançada, sem arredondar antes da comparação. Abaixo de 70%, sem alerta. A partir de 70%, informação no painel. A partir de 85%, atenção no painel e por e-mail. A partir de 95%, crítico nos dois canais. Avisar o Superadmin ao entrar na faixa e deduplicar a mesma ocorrência. Não criar bloqueio automático por empresa. |
| Provedor de armazenamento | Supabase Storage com [buckets privados](https://supabase.com/docs/guides/storage/buckets/fundamentals) separados para staging, documentos operacionais validados, relatórios e evidências de importação restritas. |
| Método de entrega | Verificar cada abertura privada no servidor. Enviar os dois anexos no e-mail de rateio. Somente a exceção de tamanho da § 12.3 autoriza um link temporário com autenticação. Proibir URL pública e entrega parcial. |
| Malware scanning | Exigir análise antivírus e validação de conteúdo real, assinatura, MIME e extensão em quarentena privada. Selecionar o mecanismo compatível com a § 4.8. Recusar conteúdo malicioso. Se a inspeção ficar indisponível, manter pendente, inacessível e apto a nova tentativa dentro da validade. |
| Processamento de imagens | Preservar bytes, digest e original. Gerar prévia otimizada somente quando necessário, após validação, em objeto privado derivado com o mesmo controle de acesso. Não recomprimir o original nem substituir o documento por sua prévia. |
| Política de backup | Cópia diária independente e criptografada dos bytes e do manifesto por 30 dias em janela móvel inicial. Restaurar antes da liberação e trimestralmente (§ 10.4). |

<a name="sgi-12-2"></a>

### 12.2 — Upload, acesso e replay

1. Exigir conta no SGI para qualquer upload ou envio iniciado por usuário. Quem não tem acesso ao SGI não pode iniciar upload nem acessar URL protegida. Verificar sessão, módulo, ação e titularidade do registro pai antes de reservar um objeto privado. Em formulários ainda não salvos, usar um handle de rascunho vinculado ao autor e à empresa. Gerar os nomes internos dos objetos no servidor. Em rascunho, autorizar apenas a finalidade e a ação de criação. No comando de gravação, revalidar autor, empresa, acesso, estado, validade e compatibilidade com o novo pai e associar o objeto atomicamente. Uma reserva expirada ou abandonada não entra em consultas ou relatórios.
2. Reservar um único path aleatório de staging. Fazer upload diretamente para uma quarentena privada com autorização exclusiva de escrita e restrita ao path. Antes de aceitar qualquer objeto no SGI, exigir novo comando autorizado de conclusão. Expirar em 24 horas da reserva os temporários sem vínculo definitivo, inclusive inspeção pendente, respeitando a guarda da § 4.8. Uma solicitação expirada exige nova reserva. Um usuário suspenso não pode concluir uma reserva.
3. Rejeitar paths inseguros. Conferir tamanho real, extensão, assinatura, MIME declarado e conteúdo do objeto imutável. Reprovar divergência de tipo com `FILE_TYPE_REJECTED` ou malware com `FILE_UNSAFE`, sem vínculo nem download. Manter indisponível e retornar `202` na espera pelo antivírus. Repetir a inspeção sobre o mesmo digest dentro da validade. Uma resposta tardia não pode liberar reserva expirada, conteúdo diferente ou vínculo não autorizado.
4. Associar cada arquivo ao registro pai tipado e à empresa. Rever o acesso na entrega, inclusive após transferências, mudanças de grupo e suspensões. Nunca usar o nome do arquivo para autorizar o acesso.
5. Para arquivos históricos, obter o conteúdo real, verificar bytes e digest, preservar a procedência, testar a abertura autorizada e confirmar o bloqueio de acesso por outra empresa. Manter as referências com falha no relatório de exceções.
6. Fixar a mesma versão do relatório para os dois renderers. Gravar como dados o conteúdo de células fornecido pelo usuário. Conferir totais, elegibilidade dos destinatários e tamanho dos anexos antes de enviar. Em caso de falha de geração de qualquer arquivo, registrar a falha e retomar o processamento da mesma versão. Bloquear o envio de anexos ou links até ter o par íntegro.

<a name="sgi-12-3"></a>

### 12.3 — Limites de transporte e entrega

| Operação | Comportamento e parâmetros de transporte |
| --- | --- |
| Upload | Transmitir os bytes fora da rota de metadados para respeitar os [limites de tamanho do request body na Vercel](https://vercel.com/docs/errors/function_payload_too_large). Usar [resumable uploads do Supabase](https://supabase.com/docs/guides/storage/uploads/resumable-uploads) acima de 6 MB. Permitir criação somente no path reservado, sem sobrescrita. |
| Download | Rever a autorização das requisições de conteúdo pelo servidor. Para arquivos grandes, usar byte ranges autenticados de até 2 MiB e verificar o registro pai e a sessão em cada requisição. Definir controles de cache privado. Testar a suspensão durante o download, entre dois ranges. |
| E-mail ao Financeiro | As [orientações da Brevo para anexos transacionais](https://help.brevo.com/hc/en-us/articles/4402811730962-Add-an-attachment-to-a-transactional-email) incluem PDF e XLSX. Verificar a API HTTPS da Brevo em homologação. Medir separadamente o corpo JSON com os anexos em Base64 e o MIME entregue. Aplicar os limites conservadores de ensaio de **3.500.000 bytes (3,5 MB) por anexo**, PDF e XLSX separadamente, e **18.000.000 bytes (18 MB) na mensagem MIME completa**, incluindo conteúdo, cabeçalhos, separadores e anexos já codificados. Aceitar igualdade nos limites se a rota comportar. Homologar os limites efetivos com a mensagem real, respeitando a restrição mais baixa em cada dimensão. |
| Par de arquivos acima do limite | Tentar representação mais compacta do mesmo snapshot, sem perder linhas, totais ou precisão. Se pelo menos um arquivo ou a mensagem inteira continuar acima do respectivo limite efetivo, enviar um link temporário autenticado para o PDF e o XLSX da versão. Registrar a causa e o modo `secure_link`. Não usar o link para contornar outra falha. |

#### Acesso excepcional aos dois arquivos

- Fixar o par final e seus digests antes da distribuição. Vincular o acesso à empresa, entrega, versão e contas destinatárias elegíveis. Um endereço corporativo compartilhado conserva autorizações individuais. Conhecer o link não concede acesso. A tela de entrega solicita os dois formatos da mesma versão pela § 5.6. Antes de abrir ou transferir cada formato, validar a integridade e disponibilidade de ambos. Se uma transferência for interrompida, permitir retomar somente enquanto a autorização for válida e registrar o resultado por arquivo.
- Exigir sessão válida do destinatário e revalidar os critérios da § 11.2 ao abrir o link e em cada download. Permitir somente os dois formatos daquela versão, inclusive a quem não possui `report.read`. O link não concede consulta geral ao Rateio nem a exportação de outros relatórios.
- Recusar link expirado ou revogado, revisão de destino alterada, conta diferente ou perda de vínculo, setor ou acesso. Registrar abertura, download e recusas com instante, conta quando identificada, versão e resultado, sem armazenar o segredo em claro. A validade aprovada é de **7 dias (168 horas) desde a emissão**, sem renovação por abertura, retransmissão ou download. Aplicar `expires_at = issued_at + 168 h` e negar a partir do instante de expiração, inclusive no próximo intervalo de bytes de uma transferência iniciada. A expiração encerra o acesso excepcional e preserva o relatório original.

---

*Confidencial — SGI*

## § 13 — Testing Strategy

→ Cross-reference: Business PRD § 7 — Requisitos não funcionais e aceitação / § 1 — Visão geral / § 10 — Definições encaminhadas ao TRD <a name="sgi-13"></a>

<a name="sgi-13-1"></a>

### 13.1 — Requisitos de cobertura

| Tipo de teste | Meta de cobertura | Ferramentas | Quando ou onde executar |
| --- | --- | --- | --- |
| Testes unitários | Toda nova função, rota e componente, inclusive casos de limite e acesso negado. Exigir pelo menos 85% de branch coverage para as regras de domínio e cobertura integral dos casos listados a seguir. | `npm run test` com Vitest como proposta | A cada alteração de funcionalidade |
| Integração | Leituras restritas ao escopo, joins, eventos após commit, replay, acesso a anexos e comandos simultâneos | Propõe-se Vitest com PostgreSQL isolado e fixtures de RLS | Antes de aceitar as alterações que afetem esses fluxos |
| End-to-end | Automatizar os fluxos das dez suítes em mobile e desktop. Complementar a automação com ensaios operacionais e evidências de release. | Propõe-se Playwright | Ambiente isolado de pré-release |
| Migração | 100% do manifesto, repetibilidade e abertura autorizada de arquivos | Artefatos de conciliação (§ 8.5) | No ensaio e na importação final |
| Carga | Fila de solicitações, histórico de veículos, fechamento, importações, entrega e suspensão sob carga | Propõe-se usar k6 nos cenários de carga (§ 10) | Antes da promoção para produção |
| Segurança | Matriz de acessos negados, uso direto de IDs, arquivos sem autorização, sessões desatualizadas e replay de challenges | Fixtures de RLS e testes de integração da API | Antes de releases que afetem o controle de acesso |
| Acessibilidade | Navegação por teclado, registros com rótulos em mobile, foco, erros e pares de cores (§ 18) | Combinar axe-core, teclado, toque e leitor de tela. Conferir [contraste de texto](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) e [contraste de controles](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) | A cada mudança de UI |

<a name="sgi-13-2"></a>

### 13.2 — Dez suítes críticas e verificações de release

| Suíte | Fluxo | Casos | Especificação |
| --- | --- | --- | --- |
| 1 | Solicitações, transporte e materiais | A01–A03, A40–A42 | §§ 8.1, 11, 12 |
| 2 | Escopo por unidade, auditoria e exclusões | A04, A09, A47–A49 | §§ 6, 8.2, 11 |
| 3 | Contas, grupos, vacância e catálogos | A05–A08, A35–A39 | §§ 6, 8.0, 8.4 |
| 4 | Ciclos preventivos, corretivas e hodômetro | A10–A11, A45–A46 | § 8.2 |
| 5 | Abastecimentos, duplicidades e distribuição | A12–A15, A52 | § 8.3 |
| 6 | Prestação, fechamento e revisões | A16–A20, A43–A44, A50–A51 | §§ 8.1, 8.3 |
| 7 | Migração, vínculo original e transição | A21–A23, A57, A59 | §§ 8.5, 14 |
| 8 | Isolamento, arquivos e comunicação | A24–A27, A53–A54 | §§ 6, 11, 12 |
| 9 | Empresa, autenticação, capacidade e recuperação | A28–A30, A55–A56, A58 | §§ 7, 8.6, 10 |
| 10 | Independência, ativação e desativação dos módulos | A31–A34, A60 | § 8.0 |

<a name="sgi-13-3"></a>

### 13.3 — Índice dos cenários de aceitação

Os identificadores seguem as quatro tabelas de cenários do PRD (§ 7). A01–A23 cobrem os fluxos funcionais, A24–A30 tratam do isolamento e da administração global, A31–A34 verificam as dependências e A35–A60 detalham os cenários complementares. Cada linha é um teste planejado. Ao executá-lo, registrar ambiente, versão, dados de entrada, resultado observado e evidência. A revisão documental e a navegação no Figma não comprovam a execução desses testes.

| Caso | Funcionalidade | Resultado observável |
| --- | --- | --- |
| A01 | <a name="a01"></a>F01 | Aprovar uma viagem com uma verba em aberto. O Financeiro decide de forma independente e gera um aviso separado. |
| A02 | <a name="a02"></a>F01 | Aprovar os dois tipos de solicitação com materiais, tanto na revisão quanto na criação direta. Emitir um único protocolo no momento da aprovação. |
| A03 | <a name="a03"></a>F01 | Comparar solicitante, passageiro, remetente e destinatário. Somente o destinatário pode confirmar o recebimento. |
| A04 | <a name="a04"></a>F02, F04 | Transferir um veículo de B para A. Ambas as filiais mantêm acesso de leitura. Somente a filial atual pode fazer edições locais. |
| A05 | <a name="a05"></a>F04 | Incluir na viagem um colaborador sem login, fazer o Admin criar a conta e rejeitar uma segunda conta do mesmo colaborador. |
| A06 | <a name="a06"></a>F04 | Combinar gestão local de frota e Financeiro. O usuário consegue decidir sobre uma verba, mas não editar serviços de outra filial. |
| A07 | <a name="a07"></a>F04 | Adicionar e remover o vínculo com o grupo Financeiro. Verificar a revogação da última permissão e a exclusividade do administrador. |
| A08 | <a name="a08"></a>F04 | Alterar uma permissão do grupo sem alterar os vínculos. Rejeitar criação de permissões, delegação e concessões diretas. |
| A09 | <a name="a09"></a>F02 | Salvar um intervalo local e editar um serviço. Cada alteração gera um log, um e-mail e uma notificação no aplicativo ao Gestor Geral. Uma operação negada não gera aviso de alteração. |
| A10 | <a name="a10"></a>F02 | Reiniciar o ciclo de óleo em 10/06/2026 aos 49.000 km. Com 6 meses e 10.000 km, vencer em 07/12/2026 (180 dias) ou aos 59.000 km. Alertar em 07/11/2026 ou aos 58.000 km e manter o ciclo dos freios. |
| A11 | <a name="a11"></a>F02 | Testar a queda de 1.200 para 850 km restantes, o alerta por data antes da quilometragem e os limites personalizados. Somente o Gestor Geral vê os alertas. |
| A12 | <a name="a12"></a>F03 | Esgotar as opções de correspondência por dia e por projetos do veículo. Exigir atribuição manual antes de confirmar. |
| A13 | <a name="a13"></a>F03 | Associar uma placa desconhecida a um veículo cadastrado e recalcular a mesma prévia. |
| A14 | <a name="a14"></a>F03 | Reimportar bytes idênticos. Manter o vínculo manual, os ajustes, um único lançamento e a mesma quantidade de linhas. |
| A15 | <a name="a15"></a>F03 | Tratar um par em comum nos arquivos semanal e mensal como duplicidade e, em outro teste, como abastecimentos distintos. Contar um e dois lançamentos, respectivamente. |
| A16 | <a name="a16"></a>F03 | Para uma viagem de dois meses, lançar o uso efetivo declarado pelo Financeiro no dia da partida. Conferir os ajustes na UI, no PDF e no XLSX e preservar a versão anterior. |
| A17 | <a name="a17"></a>F03 | Uma viagem devolvida de 30/01 a 02/02 bloqueia janeiro e fevereiro. Após aprovação, bloquear somente janeiro por decisão pendente ou falta de prestação obrigatória. Liberar após reprovação da verba ou registro do uso válido. |
| A18 | <a name="a18"></a>F03 | Combinar intervalos parciais, identificar dias sem cobertura, comparar sobreposições e preservar referências independentes às versões vigentes. |
| A19 | <a name="a19"></a>F03 | Criar viagem direta retroativa em período fechado. Preservar o relatório e sinalizar a revisão opcional. Ao revisar, incluir uma vez o uso registrado de cada verba elegível. |
| A20 | <a name="a20"></a>F03 | Conferir divisões iguais, ponderação por km e centavos residuais por código normalizado e ID imutável. O total das parcelas de cada fonte deve coincidir com seu custo. |
| A21 | <a name="a21"></a>F05 | Retomar no primeiro dia a mesma solicitação devolvida do legado, com aviso de projeto ausente, histórico e inclusão de novo projeto. |
| A22 | <a name="a22"></a>F05 | Conciliar todos os IDs, unidades, vínculos e arquivos do escopo. Verificar o acesso e o replay sem duplicidades. |
| A23 | <a name="a23"></a>F05 | Consultar por período um fechamento original do Bubble, conferir a distribuição por projeto e os valores originais, negar recálculo e impedir avisos retroativos. |
| A24 | <a name="a24"></a>F06 | Cadastrar uma empresa com três unidades internas. O cadastro global deve exibir uma única linha. |
| A25 | <a name="a25"></a>F04 | Rejeitar vínculos de usuários, colaboradores e grupos entre empresas. Permitir operações administrativas válidas dentro de A. |
| A26 | <a name="a26"></a>F04 | Mesmo com papéis equivalentes, negar IDs, anexos, alterações e referências a outra empresa na criação. |
| A27 | <a name="a27"></a>F03 | Confirmar em A e revisar. Exigir custos, destinatários e projetos da mesma empresa. Enviar as duas versões, cada uma com seu par de arquivos, só ao destino corporativo verificado do Financeiro com conta ativa, verificada e habilitada para login em A. Excluir pessoas sem conta ou com acesso apenas em B. Revalidar em cada tentativa. Testar confirmação individual por OTP, troca de revisão e ausência de redistribuição histórica. |
| A28 | <a name="a28"></a>F06 | Limitar a edição cadastral global a nome e CNPJ. Permitir módulos, suspensão, provisionamento inicial único e consumo agregado. Recusar consulta operacional, acesso a arquivos, autoatribuição de privilégios, delegação global e exclusão de empresas. |
| A29 | <a name="a29"></a>F06 | Revogar imediatamente as duas sessões de A enquanto B continua operando. Recusar novo login, leituras de telas desatualizadas e gravações pendentes em A. |
| A30 | <a name="a30"></a>F06 | Reativar A e exigir novo login. Conferir a preservação dos dados, arquivos e permissões. B continua sem alterações. |
| A31 | <a name="a31"></a>Módulos | Executar Registro Veicular, RH e Financeiro isoladamente. O Financeiro não precisa ativar a seção de controle de gastos. |
| A32 | <a name="a32"></a>Módulos | Adicionar Manutenção Veicular a uma empresa vazia. O Registro Veicular é ativado e a Logística é dispensável. |
| A33 | <a name="a33"></a>Módulos | Adicionar Logística. Conferir cada dependência e rejeitar a desativação de uma seção obrigatória sem afetar B. |
| A34 | <a name="a34"></a>Módulos | Incluir um colaborador sem conta, atribuir transporte da frota e exigir permissão específica do Financeiro para decidir sobre a verba. |

#### Cenários adicionais das decisões consolidadas

| Caso | Funcionalidade | Resultado observável |
| --- | --- | --- |
| A35 | <a name="a35"></a>F04 | O RH autorizado e o Admin cadastram e editam o mesmo colaborador sem criar login. Negar ao RH a criação de usuário. Desativar o RH quando independente e repetir o cadastro e a criação de conta pelo Admin. Verificar a carga dos sete setores e a proteção do Financeiro na gestão exclusiva do Admin. |
| A36 | <a name="a36"></a>F04 | Rejeitar remoção do último Admin, concessão da função por grupo e edição do bloco protegido. Nomear outro Admin com auditoria. Desativar um grupo personalizado, revogar seus vínculos e manter histórico e direitos provenientes de outro grupo. |
| A37 | <a name="a37"></a>F04, F02 | Deixar o cargo de Gestor Geral vago. Negar decisão exclusiva pelo Admin e indicação de titular de filial. Fazer alteração local. Preservar os dois avisos sem tentativas e entregá-los uma vez ao novo titular elegível da matriz. Recalcular preventivas. |
| A38 | <a name="a38"></a>F04 | Criar dois clientes e um projeto interno com o mesmo código de projeto em cada contexto. Rejeitar duplicidade no mesmo cliente e entre internos. Exibir código, nome e cliente ou “Interno” nos seletores. Recusar cliente com a checkbox marcada e mudança da classificação ou do cliente após uso. |
| A39 | <a name="a39"></a>F02, F04 | Selecionar município pelo nome e UF no catálogo local do IBGE. Alterar a sugestão da unidade no veículo sem editar a unidade. Validar origem e destino e negar edição da base comum. Personalizar tipos e propriedades apenas na própria empresa. Testar as 63 combinações iniciais e opções novas sem filtro cruzado. |
| A40 | <a name="a40"></a>F01 | Na criação direta, indicar outro remetente. Exibir o Gestor Geral como autor na logística e no protocolo. Avisar remetente e destinatário por e-mail e no aplicativo, exceto o autor. Liberar só o documento e os anexos desse envio pelo protocolo. Testar também quando o autor for remetente. |
| A41 | <a name="a41"></a>F01, F03 | Atribuir veículos distintos por etapa. Substituir antes da saída e durante a viagem. Recusar troca sem justificativa. Conservar 30 km em A e 80 km em B no mesmo dia e projeto, sem duplicar o protocolo nem alterar o hodômetro. |
| A42 | <a name="a42"></a>F01, F03 | Encerrar no fim da data prevista, testar prorrogação e antecipação e liberar apenas veículos sem outra atribuição. Sem previsão, informar a data pela Logística ou pela prévia e verificar que os dois fluxos atualizam a mesma viagem. |
| A43 | <a name="a43"></a>F01, F03 | Aprovar sem motivo, exigir motivo em ajuste e reprovação e dispensar prestação na reprovação. Exigir prestação inclusive para uso integral. Aceitar uso zero explícito. Com R$ 100 autorizados e R$ 85 utilizados, ratear R$ 85 mesmo antes de o Financeiro registrar a devolução externa de R$ 15. |
| A44 | <a name="a44"></a>F01, F03 | Separar consulta, prestação e decisão. Recusar R$ 110 de uso para R$ 100 autorizados. Autorizar R$ 10 adicionais com `allowance.decide` e registrar o uso com `settlement.write`. Corrigir a prestação e exigir nova versão de cada relatório afetado, sem duplicar complemento. |
| A45 | <a name="a45"></a>F02 | Sem execução anterior, exigir base manual de data e km. Somar 30 dias a 31/01/2026 e 31/01/2028 e obter 02/03/2026 e 01/03/2028. Só o Gestor Geral altera a antecedência e reduz uma leitura por correção vinculada, justificada, confirmada e auditada. |
| A46 | <a name="a46"></a>F02 | Recusar preventiva sem km e qualquer serviço sem custo ou identificação da nota. Aceitar a falta do arquivo da nota. Na corretiva sem km, exibir o risco para outras manutenções e gravar valor nulo apenas com justificativa e aceite explícito auditável. |
| A47 | <a name="a47"></a>F02, F04 | Criar, editar e excluir registro veicular e manutenção. Conferir usuário, instante, ação, alvo, alterações e motivo de exclusão. Negar a auditoria a quem só lê o histórico. Permitir consulta ao Admin e a grupo com `audit.read`. |
| A48 | <a name="a48"></a>F02 | Sem permissão de exclusão, negar mesmo com edição. Delegar os direitos separadamente e testar escopo de unidade. Na exclusão por terceiro, inclusive na matriz, enviar ambos os avisos ao Gestor Geral uma vez. Na exclusão pelo titular, manter log sem autoaviso. Preservar o histórico. |
| A49 | <a name="a49"></a>F02, F03 | Recusar a exclusão de veículo com viagem futura aprovada ou vigente até substituição ou encerramento. Rejeitar placa ativa duplicada na empresa. Reutilizar a placa liberada e conciliar abastecimento antigo com a vigência correta. |
| A50 | <a name="a50"></a>F02, F03 | Antes da configuração ou com Rateio desligado, salvar serviço em data passada válida. Exigir mês inicial antes da primeira prévia. Ao escolher mês posterior a despesas, conferir quantidade, valor, aceite e auditoria. Após configuração, respeitar o primeiro mês ainda aberto. |
| A51 | <a name="a51"></a>F02, F03 | Com 01–15/01 e 10–20/01 confirmados, lançar serviço em 12/01 ainda em mês aberto. Exigir duas revisões. Repetir com edição financeira e exclusão do serviço. Cada confirmação mantém as versões anteriores, gera o par correto e reavalia os destinatários. |
| A52 | <a name="a52"></a>F03 | Usar os projetos vigentes na data do serviço ou abastecimento. Distinguir distância ausente de soma conhecida igual a zero. Neste último caso, exigir distribuição manual. Para três pesos iguais, dividir R$ 100,01 em R$ 33,34, R$ 33,34 e R$ 33,33. Desempatar códigos iguais pelo ID e excluir projetos com peso zero da distribuição residual. |
| A53 | <a name="a53"></a>F03 | Forçar excesso de tamanho após compactação. Permitir ao destinatário elegível baixar somente o par daquela versão, mesmo sem `report.read`. Negar a terceiro, após expiração, suspensão ou mudança de setor. Conferir log de abertura e downloads. Em falha de geração, não enviar. Revalidar o par e a autorização em cada intervalo de bytes, negar exatamente em 168 h e manter os originais. |
| A54 | <a name="a54"></a>F01, F02, F06 | Aceitar PDF, JPG, JPEG e PNG válidos até 10.000.000 bytes, recusar conteúdo divergente e um byte excedente. Verificar medição e alerta agregados sem cota comercial por empresa ou acesso do Superadmin ao conteúdo. Testar quarentena, antivírus, original intacto e os canais de 70%, 85% e 95%. |
| A55 | <a name="a55"></a>Auth | Aceitar 8 caracteres com letra e número e recusar 7 ou composição incompleta. Exigir OTP após senha de Admin e Superadmin. Testar zero inicial, bloqueio após 5 erros, expiração aos 10 min, reenvio negado aos 59 s e permitido aos 60 s, invalidação do anterior e uso único. Conferir a política da opção B (§ 7.5) nos planos gratuito e pago. |
| A56 | <a name="a56"></a>Auth, F04 | Expirar por 30 min sem atividade humana ou 12 h absolutas. Com uma identidade em A e B, redefinir a senha e invalidar ambas as sessões. Em novo teste, trocar o login de A com verificação e preservar B, histórico e grupos. |
| A57 | <a name="a57"></a>F05 | Reconciliar projetos sem classificação, localidades e placa. Preservar previsão original de preventiva e recalcular somente ciclos ativos com 30 dias por mês. Migrar verbas aprovadas ou ajustadas em aberto sem uso conhecido como prestação pendente. |
| A58 | <a name="a58"></a>QA08 | Aplicar a carga da § 10.1 e registrar os seis indicadores separadamente. Restaurar banco e objetos de pontos distintos, medir RTO e RPO, detectar ausências e negar arquivos divergentes. Verificar disponibilidade mensal em operação. Demonstrar 4 h e 15 min no banco, 8 h e 24 h nos arquivos. Exercitar os incidentes da § 14.2. |
| A59 | <a name="a59"></a>F05, QA08 | Na migração futura, cronometrar dois ensaios integrais e uma reversão, com e-mails externos bloqueados. Ensaiar o replay, calcular a margem de 30%, testar o congelamento e registrar a autorização de Marconi Vital após conciliar 100% do acervo. Comprovar ausência de escritas simultâneas e Bubble somente para leitura após a virada. |
| A60 | <a name="a60"></a>Módulos | Ativar apenas Rateio e seus pré-requisitos. Negar a desativação com pendência operacional, financeira ou de revisão obrigatória. Encerrar a pendência, repetir sem dependente ativo e preservar o histórico. |

<a name="sgi-13-4"></a>

### 13.4 — Testes adicionais de contrato

Executar também os casos de concorrência, autorização e recuperação abaixo nas suítes relacionadas. Na validação de F06, distinguir as operações globais expressamente permitidas em A28 da administração interna de usuários.

- [ ] Ativar o Rateio de forma independente e verificar os dois pré-requisitos, uma prévia apenas com combustível e a ausência de módulos sem relação com o fluxo. Tentar uma ativação incompleta em outra empresa e verificar o isolamento entre empresas.
- [ ] Para uma viagem pendente sem previsão de retorno, bloquear apenas o dia da ida. Após aprovação, concluir com a mesma data final informada pelo Gestor Geral na Logística ou na prévia. Com previsão, dispensar a segunda data.
- [ ] Verificar que a Logística pode ajustar a verba. Recusar qualquer reprovação definitiva nessa etapa. Cada decisão individual do Financeiro envia ao solicitante um e-mail e uma notificação no aplicativo.
- [ ] Provisionar o primeiro administrador uma única vez. Impedir um segundo bootstrap e o acesso do superadministrador ao cadastro interno. Executar duas substituições simultâneas do Gestor Geral e verificar que resta um único titular.
- [ ] Usar o mesmo e-mail de login em duas empresas. Conferir a independência das permissões e a revogação global na redefinição da senha. Verificar que suspender A não afeta B.
- [ ] Confirmar um rateio e uma revisão. Verificar o envio do par de anexos ao colaborador do Financeiro com conta ativa, mesmo sem sessão aberta. Excluir colaboradores sem conta, com ativação pendente ou com acesso desativado. Recusar upload de quem não tem acesso.
- [ ] Conceder apenas `report.read` por grupo a um usuário de outro setor. Permitir a consulta sem incluir esse usuário na distribuição nem liberar a exportação. Sinalizar uma conta ativa do Financeiro sem `report.read`, manter a entrega por e-mail e negar a consulta pelo aplicativo.
- [ ] Confirmar um segundo vínculo por código de e-mail, impedir a criação de senha nesse fluxo e autenticar com a senha existente. Recusar o replay do código em outra empresa.

- [ ] Testar primeiro acesso, recuperação, código de outra finalidade, zero à esquerda, código expirado, reenvio, login bem-sucedido, logout e falha ao salvar nas duas larguras de referência.
- [ ] Executar simultaneamente duas tentativas de confirmação e a inclusão tardia de uma fonte. Para cada revisão da prévia, no máximo uma versão pode chegar ao commit. Nunca lançar o mesmo custo duas vezes.
- [ ] Repetir a tentativa após falha no segundo anexo. Preservar os identificadores de versão dos dois arquivos e evitar a repetição de um envio já confirmado. Entre a confirmação e o envio ou retry, retirar o colaborador do Financeiro ou desativar sua conta. Verificar que nenhum anexo é enviado a ele.
- [ ] Comparar inferências válidas e inválidas de distância quando faltar um valor, faltarem dois, o intervalo for incompleto ou a leitura diminuir com a quilometragem de todos os projetos já informada.
- [ ] Tentar abrir um arquivo em uma aba desatualizada após a suspensão. Negar a leitura protegida mesmo se a aba não tiver recebido o sinal de revogação.
- [ ] No dia seguinte ao fim da competência, inclusive em fim de semana, simular decisão pendente e prestação pendente em casos separados. Enviar às 08h de São Paulo um único resumo diário por empresa, competência e avaliador, só aos avaliadores habilitados e apenas no primeiro caso. Parar após a decisão. Impedir opt-out das mensagens operacionais.
- [ ] Tentar consumir o mesmo OTP em paralelo, no limite exato da validade e para outra finalidade. Impedir a emissão de sessão administrativa antes da confirmação, mesmo com credencial válida do provedor.
- [ ] Simular uma exclusão local simultânea à transferência de unidade e uma exclusão de veículo simultânea à aprovação da viagem. Somente uma sequência que respeite as permissões e as atribuições vigentes pode ser confirmada.
- [ ] Para A27 e A53, simular dois titulares elegíveis com endereço corporativo compartilhado e um terceiro sem conta. Exigir uma mensagem por versão e endereço, duas autorizações pessoais na exceção de tamanho e nenhuma autorização para o terceiro. Trocar o endereço de uma pessoa e comprovar que a autorização de outra pessoa não muda.
- [ ] Para S5, testar emissões sem sessão, por outra conta, fora do setor e com finalidade de login. Recusar os quatro casos. Trocar o endereço durante a verificação, inclusive de A para B e de volta a A. Nenhum código anterior deve funcionar. Revalidar a entrega devida sem conceder consulta ou emitir sessão.
- [ ] Repetir a prestação com R$ 150,00 autorizados, R$ 120,00 usados e R$ 30,00 devolvidos externamente. Verificar saldo zero, custo de R$ 120,00 e nenhuma revisão financeira só pelo registro da devolução. Testar a repetição da mesma chave e um conflito de revisão.
- [ ] Em caso de upload antes da criação do registro pai, impedir abertura antecipada, troca de empresa ou autor, uso de reserva expirada e segunda associação a outro registro. Conferir o digest ao liberar o objeto.
- [ ] Na carga de setores D2, concluir o primeiro cadastro comum pelo Admin sem RH. Bloquear referências de setor de outra empresa e a alteração do indicador `is_finance` pelo formulário de colaborador. Uma mudança de setor deve rever os envios pendentes e as autorizações de download.
- [ ] Executar os cenários da § 18 nas duas larguras de referência, imediatamente antes e depois das duas transições de layout, com teclado, toque e movimento reduzido. Nas telas móveis, testar o retorno ao campo com erro e o acesso à última ação sem perda de preenchimento.

#### Verificações das 19 decisões da revisão 0.4

- [ ] Com dados sintéticos, testar reimportação e sobreposição. Quando o CSV real estiver disponível, repetir com a amostra anonimizada e registrar o mapeamento. Após 90 dias da conciliação, expurgar o bruto sem duplicar um evento na reimportação.
- [ ] Simular vencimentos dos prazos da § 4.8, exceção de guarda, liberação do bloqueio e restauração. Não antecipar descarte por suspensão nem reintroduzir dados já descartados.
- [ ] Separar testes gratuitos, piloto pago e produção. Registrar elegibilidade, regiões, extensões, limites e versões. Verificar o controle de sessão no servidor sem depender de recurso pago. Impedir uso de listas reais nos ensaios.
- [ ] Repetir o provisionamento, testar a gestão dos setores com e sem RH e recusar outra empresa. Cruzar os nove tipos e as sete modalidades, depois incluir opções, desativá-las e conferir referências antigas.
- [ ] Simular antivírus indisponível, detecção de malware e retorno tardio após 24 h. Negar leitura e vínculo até aprovação, preservar digest na geração de prévia e comprovar que limpar rascunhos não apaga originais.
- [ ] Medir por anexo e por mensagem MIME após codificação. Ensaiar cada teto e um byte além, inclusive em teste isolado do tamanho MIME. Forçar falha sem excesso de tamanho e recusar o uso do link. Verificar autorização antes, no instante e depois de 168 h, incluindo revogação antecipada.
- [ ] Verificar os três remetentes somente no plano pago e o comum antes da contratação. Simular resultado incerto da API e conciliar antes de repetir. Validar quota de pico e isolamento por ambiente.
- [ ] Medir logo abaixo, no limite e acima de 70%, 85% e 95% do recurso. Contar canais e destinatários por faixa, sem repetição indevida, sem bloqueio de empresa e sem dados de documentos.
- [ ] No ensaio de restauração isolada, medir os quatro objetivos da § 10.3 e conferir a janela móvel de 30 dias. Simular alertas da § 14.2 com dados fictícios e verificar ausência de credenciais e dados pessoais.
- [ ] Quando chegar a fase correspondente, validar o domínio de produção e, na migração, registrar tempos, conciliação, ausência de duplicatas, limite de reversão e autorização conforme § 14.3.

---

*Confidencial — SGI*

## § 14 — DevOps, CI/CD & Release Strategy

→ Cross-reference: Business PRD § 7 — Requisitos não funcionais e aceitação / § 8 — Stack tecnológica / § 10 — Definições encaminhadas ao TRD <a name="sgi-14"></a>

<a name="sgi-14-1"></a>

### 14.1 — Critérios de aprovação do release

Marconi Vital é o único responsável pelas decisões de desenvolvimento, infraestrutura, migração, deploy, promoção e rollback. Registrar a decisão, a versão, a data, os resultados dos testes e as exceções em cada transição de ambiente. Os perfis de Admin e Superadmin do SGI não conferem autorização de deploy.

| Etapa | Quando executar | Ações | Critério de aprovação |
| --- | --- | --- | --- |
| Lint e type check | A cada alteração de funcionalidade | `npm run lint` e `npx tsc --noEmit` | Nenhum erro |
| Testes unitários | A cada alteração de funcionalidade | `npm run test` com os novos testes | Todos os testes passam |
| Build | A cada pull request e atualização da branch principal | Instalação limpa pelo lockfile e build de produção do Next.js na versão proposta do Node.js 24.x | Build concluído com as versões de dependências fixadas |
| Integração | Alteração candidata | Testar isolamento, regras financeiras invariáveis, titularidade dos arquivos e idempotência | Todos os cenários afetados passam |
| Testes internos e ensaios | Durante o desenvolvimento e nas simulações de carga ou migração | Isolar credenciais e dados, usar destinos controlados, bloquear mensagens externas dos ensaios | Confirmar limites da fase gratuita e ausência de envios indevidos. Os ensaios futuros de migração usarão homologação isolada. |
| Piloto | Somente ao iniciar testes com usuários reais | Contratar Vercel Pro, Supabase Pro com PITR e Brevo pago. Verificar remetentes, destinatários autorizados, isolamento, capacidade e § 4.8 antes do acesso. | Homologação com URL do provedor e configurações de teste. Sem ativar domínio de produção. |
| Aceitação | Release em staging | Executar as suítes de teste (§ 13) e iniciar pelo celular as verificações do fluxo do solicitante | Nenhuma falha nos cenários obrigatórios |
| Capacidade e recuperação | Antes da promoção | Executar o protocolo de carga e restauração da § 10 e conferir monitoramento e alertas | Metas da carga atendidas, RTO e RPO de banco e arquivos comprovados, cópia recuperável e medição de disponibilidade e incidentes validada. |
| Configuração do domínio | Somente na preparação para entrada em produção | Marconi Vital escolhe o domínio, controla o DNS e valida HTTPS, certificados, cookies, remetentes, retornos de autenticação e links privados. | Verificar login, ativação, recuperação, OTP e links em produção. Usar `app.<domínio>` como referência para produção. A partir desse marco, considerar `staging.<domínio>` para homologação e reservar `www` para o site futuro. Nenhum nome está registrado por esta decisão. |
| Prontidão para migração | Futuramente, após disponibilização do acervo | Cronometrar dois ensaios completos, repetir lotes, resolver exceções e testar reversão (§§ 8.5 e 14.3). | Comprovar conciliação de 100% do escopo, integridade dos arquivos e ausência de duplicações. Marconi Vital define a janela após as medições. |
| Produção | Janela fora do horário comercial definida após os ensaios | Reconciliar as últimas mudanças da origem, conferir backups, redirecionar o tráfego e testar acessos protegidos | Marconi Vital autoriza a promoção após validação dos dados e do isolamento. Manter o Bubble em modo de leitura após a transição. |

O GitHub Actions verifica PRs para `develop` e `main` e atualizações das duas branches. Cada branch curta nasce da `develop` e passa pelos testes locais. Após o merge, validar o SHA integrado em nuvem, na Vercel Preview com `sgi-dev`, inclusive os fluxos afetados. Caso o preview não esteja disponível, aguardar a validação em nuvem antes de promover. Somente a `develop` validada pode abrir o PR de produção. Exigir nova validação após mudanças e autorização expressa para a publicação.

<a name="sgi-14-2"></a>

### 14.2 — Controles operacionais

| Controle | Procedimento obrigatório | Parâmetro ou verificação |
| --- | --- | --- |
| Feature flags | Manter os controles de release independentes das ativações da empresa e das permissões dos grupos. Uma flag não pode conceder permissão. | Propõe-se configuração server-side, desativada até a aprovação nos testes de aceitação |
| Rollback | Interromper gravações se houver dúvida sobre a integridade. Preservar versões confirmadas, restaurar aplicação e schema compatíveis, verificar revogações e conciliar gravações posteriores à transição antes de reabrir um sistema. Marconi Vital decide a reversão. | Propõe-se concluir novo deploy do build anterior compatível em até 15 minutos. Para recuperar dados, seguir § 10. |
| Secrets | Usar `.env.local` para secrets locais e configurações protegidas distintas para cada ambiente hospedado. Nunca incluir secrets em arquivos do repositório, logs, artefatos de build ou respostas ao cliente. | Propõem-se os secrets de ambiente da Vercel e o Supabase Vault para jobs agendados. Rotacionar as credenciais de serviço a cada 90 dias e em caso de exposição. |
| Observabilidade | Sentry para erros, Better Stack para disponibilidade externa, Vercel para execução, desempenho e falhas, Supabase para PostgreSQL, consultas, Auth e Storage e Brevo para falhas de entrega. Correlacionar por IDs técnicos e restringir acesso. Filtrar dados pessoais, conteúdo, credenciais e parâmetros sensíveis na origem. | Acionar Marconi Vital por indisponibilidade, qualquer divergência financeira, idade da última cópia válida superior a 24 h, entrega elegível aguardando mais de 15 min ou taxa HTTP 5xx acima de 1% por 5 minutos. Excluir da espera de envio a vacância e a falta de verificação do destino. Registrar início, resposta, recuperação e evidência sanitizada. Manter as métricas de capacidade, acesso, filas e revisões. Os limiares de incidente são independentes das metas complementares de ensaio da § 10.1. |

<a name="sgi-14-3"></a>

### 14.3 — Transição do Bubble e cronograma de referência (QA08)

**Migração futura, sem data definida.** Cronometrar em homologação dois ensaios completos com dados representativos, desde a extração até a validação final, incluindo transformação, transferência dos arquivos, carga e conciliação. Demonstrar repetição sem duplicação e medir pelo menos uma reversão completa até a origem voltar a operar com integridade. Repetir medições inválidas após correções.

Calcular a janela mínima em minutos por `arredondar_para_cima((máximo(ensaio_1, ensaio_2) + reversão) × 1,30)`. Com ensaios de 80 e 100 minutos e reversão de 20 minutos, reservar pelo menos **156 minutos**. O exemplo não agenda a migração. Marconi Vital define a data, o início e o limite para decidir a reversão após os ensaios. Reservar tempo suficiente para reverter antes do fim da janela, sem ultrapassar `fim da janela − duração medida da reversão` para iniciar o retorno.

Usar uma janela **fora do horário comercial**. Considerar T o início do bloqueio de gravações em `America/Sao_Paulo`. Manter o destino fechado para gravações de usuários até a autorização expressa de Marconi Vital. Se a validação não terminar no limite de decisão, interromper a virada e executar a reversão autorizada ou reagendar. Os marcos abaixo indicam a sequência, sem compromisso de calendário.

| Momento relativo | Ação e evidência | Critério de aprovação |
| --- | --- | --- |
| Primeiro ensaio integral | Executar o ciclo completo em homologação, incluindo captura, mapeamento, carga, arquivos privados, reconciliação e teste de acessos. | Registrar duração de ponta a ponta e exceções por unidade e identidade. |
| Segundo ensaio integral e reversão | Repetir o ciclo completo e medir o tempo. Reprocessar também o mesmo lote e simular inclusões, alterações, exclusões e substituição de arquivos. Cronometrar a reversão separadamente. | Sem duplicidade. Repetir se necessário. Só fixar a janela após evidenciar os tempos e a conciliação integral. |
| T−24 horas | Fixar as versões do mapeamento e do build. Preservar os backups, preparar previamente os arquivos imutáveis e comparar a janela de transição com a duração medida. | Confirmar acesso administrativo, fallback para a origem e isolamento dos e-mails |
| T | Bloquear as gravações e as alterações agendadas no Bubble. Capturar o manifesto final estável, identificar por ID e digest cada mudança desde a preparação e conciliar o destino. | Se não for possível comprovar que o delta está completo, usar uma exportação integral com a origem congelada. Ampliar ou reagendar a janela. |
| Antes das gravações no destino | Marconi Vital valida registros, referências, arquivos, papéis, valores em centavos, verbas sem prestação, classificação de projetos e ciclos preventivos. Testar o primeiro acesso do solicitante original e um relatório histórico. | Exigir cobertura integral e nenhuma diferença sem explicação. Em caso de falha, manter o destino fechado e seguir a decisão de reversão antes de restabelecer a origem. |
| Após a autorização de Marconi Vital | Redirecionar o domínio, exigir primeiro acesso, liberar novas gravações no SGI e habilitar mensagens das operações atuais. | Manter o Bubble em modo somente leitura. Impedir gravação simultânea nos dois sistemas e envio de notificações do histórico migrado. |
| T+24 horas e T+7 dias | Conciliar as novas gravações, monitorar falhas de acesso e de e-mail e conferir solicitações em aberto, alertas de serviços e relatórios. | Após gravações no destino, qualquer reversão exige registro das alterações, conciliação e autorização explícita de Marconi Vital. |

---

*Confidencial — SGI*

## § 15 — Technical Risks & Mitigation

→ Cross-reference: Business PRD § 7 — Requisitos não funcionais e aceitação / § 3 — Regras de negócio / § 10 — Definições encaminhadas ao TRD <a name="sgi-15"></a>

O PRD define os cenários de aceitação (§ 7). Os riscos a seguir derivam desses cenários e dos contratos propostos. A fonte não atribui níveis de probabilidade nem de impacto. Os marcadores dessas colunas preservam a ausência de classificação quantitativa. Os critérios de bloqueio da entrega seguem as §§ 13 e 14.

| # | Categoria | Risco | Referência | Probabilidade | Impacto | Mitigação |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Autorização | Uma permissão do Financeiro válida para toda a empresa amplia indevidamente os direitos de manutenção local. | § 6.4 | [TBD — pending engineering input] | [TBD — pending engineering input] | Verificar em conjunto cada ação e seu escopo. Automatizar A06. |
| 2 | Concorrência | Um veículo muda de filial após o carregamento do formulário de edição. | RN05 | [TBD — pending engineering input] | [TBD — pending engineering input] | Rever a unidade atual e a revisão no commit. Executar A04. |
| 3 | Revogação | Uma via de acesso ou um arquivo permanece disponível após a suspensão. | RN12 | [TBD — pending engineering input] | [TBD — pending engineering input] | Validar a geração da sessão ativa a cada acesso. Testar A29–A30. |
| 4 | Workflow | O valor autorizado substitui indevidamente o uso real ou um complemento vira despesa duplicada. | RN04 | [TBD — pending engineering input] | [TBD — pending engineering input] | Separar aprovação, complemento e prestação por beneficiário. Conciliar A01, A16, A43 e A44. |
| 5 | Programação da manutenção | A execução de um serviço reinicia outros planos ou altera o hodômetro manual. | RN06–RN07 | [TBD — pending engineering input] | [TBD — pending engineering input] | Identificar os planos por veículo e serviço. Testar a independência dos ciclos e o uso exclusivo de leituras manuais. |
| 6 | Cálculo | Quilometragem ambígua ou linhas repetidas no CSV aumentam indevidamente o custo de combustível. | F03 | [TBD — pending engineering input] | [TBD — pending engineering input] | Manter as linhas brutas pelo prazo da § 4.8, os dados usados nas inferências e as decisões explícitas. Executar A12–A15. |
| 7 | Registros financeiros | Um período sobreposto ou uma verba tardia altera um relatório já confirmado. | RN08 | [TBD — pending engineering input] | [TBD — pending engineering input] | Manter snapshots independentes por versão. Comparar os dias em comum e repetir A16–A20. |
| 8 | Conciliação | Há divergências entre listas do legado e linhas de associação ou ambiguidade nos vínculos de contas. | RN01, RN09 | [TBD — pending engineering input] | [TBD — pending engineering input] | Conciliar fontes, revisar exceções de identidade e bloquear o cutover quando faltarem vínculos. |
| 9 | Arquivos | URLs copiadas do legado não abrem ou contornam as verificações de empresa. | F05, RN11 | [TBD — pending engineering input] | [TBD — pending engineering input] | Conferir os digests dos binários e testar acessos autorizados e negados para cada associação migrada. Para anexos novos, manter em quarentena até inspeção aprovada e vínculo válido (§ 12.2). |
| 10 | Entrega | Um relatório chega a conta sem acesso, de outro setor ou empresa, ou contém arquivos de versões diferentes. | F03, RN11 | [TBD — pending engineering input] | [TBD — pending engineering input] | Revalidar empresa, setor e acesso por tentativa e download. Conferir versão e digests em A27 e A53. |
| 11 | Disponibilidade | Uma interrupção da Brevo paralisa a entrega ou provoca tentativas duplicadas. | § 11 | [TBD — pending engineering input] | [TBD — pending engineering input] | Registrar a entrega a realizar separadamente e conciliar aceitações incertas antes do retry. Usar o remetente da fase e acionar o responsável quando a entrega elegível esperar mais de 15 min. |
| 12 | Performance | Queries por período e renderização disputam recursos com requisições interativas. | QA08 | [TBD — pending engineering input] | [TBD — pending engineering input] | Medir o desempenho dos índices por escopo e o tempo de espera na fila sob a carga aprovada. Isolar o processamento de documentos. |
| 13 | Integridade dos módulos | Uma dependência é removida enquanto a Logística continua ativa. | RN13 | [TBD — pending engineering input] | [TBD — pending engineering input] | Validar todo o conjunto ativo em uma única transação. Testar A31–A34. |
| 14 | Autenticação | O mínimo de 8 caracteres para login comum difere da referência da § 7.5. Uma caixa de e-mail comprometida também expõe códigos. | §§ 5.1, 7 | [TBD — pending engineering input] | [TBD — pending engineering input] | Limitar tentativas, proteger o verificador, impedir acesso administrativo apenas com senha, validar revogações e registrar o risco residual da opção B, sem bloqueio adicional por lista de senhas vazadas na v1. Executar A55–A56. |
| 15 | Vacância | Sem titular, decisões exclusivas e avisos ao Gestor Geral ficam pendentes. | RN10, F04 | [TBD — pending engineering input] | [TBD — pending engineering input] | Mostrar ao Admin a vacância e suas consequências. Preservar a fila e reavaliar na designação, sem transferir atribuições. Executar A37. |
| 16 | Histórico | Exclusão ou correção oculta informação de auditoria ou invalida distribuição anterior. | RN08, RN14 | [TBD — pending engineering input] | [TBD — pending engineering input] | Excluir logicamente, exigir motivo, preservar eventos e revisar todas as versões vigentes afetadas. Executar A47–A51. |
| 17 | Migração | Uma aprovação do Bubble vira gasto presumido ou uma referência antiga substitui uma execução real. | F05 | [TBD — pending engineering input] | [TBD — pending engineering input] | Registrar prestação pendente, conciliar referência e execução, comparar previsões e preservar fechamentos originais. Executar A57. |
| 18 | Recuperação | O ponto recuperado do banco referencia objetos posteriores à última cópia de arquivos. Uma recuperação dentro do RTO pode exceder a indisponibilidade mensal. | § 10 | [TBD — pending engineering input] | [TBD — pending engineering input] | Conciliar por digest, isolar ausências, comunicar lacunas e medir RTO, RPO e disponibilidade separadamente. Executar A58. Testar recuperação independente de arquivos em até 8 h, com exposição máxima de 24 h, antes da liberação e trimestralmente. |
| 19 | Capacidade | O consumo agregado alcança um limite técnico do plano mesmo sem cota comercial por empresa. | §§ 8.6, 12 | [TBD — pending engineering input] | [TBD — pending engineering input] | Monitorar a capacidade efetiva e alertar o Superadmin apenas com dados agregados nos limiares de 70%, 85% e 95% (§ 12.1). Verificar a medição em A54. |

---

*Confidencial — SGI*

## § 16 — General Business Rules

→ Cross-reference: Business PRD § 3 — Regras de negócio / § 6 — Requisitos de interface e experiência / § 7 — Requisitos não funcionais e aceitação <a name="sgi-16"></a>

<a name="sgi-16-1"></a>

### 16.1 — Regras transversais

RN01–RN14 preservam os identificadores do PRD (§ 3). A tabela relaciona cada regra aos controles técnicos e aos casos da § 13.3. A regra RN14 cobre a auditoria de veículos e manutenções.

| Regra | Comportamento obrigatório | Onde aplicar | Cobertura de testes |
| --- | --- | --- | --- |
| RN01 | <a name="rn01"></a>Uma conta por colaborador e empresa, com login opcional. Passageiro não ganha acesso. RH e Admin mantêm colaboradores. Somente o Admin cadastra usuários da empresa após o provisionamento inicial. | §§ 4.2, 6, 8.4 | A03, A05, A25, A35–A36, A56 |
| RN02 | <a name="rn02"></a>O solicitante consulta seus pedidos. Remetente e destinatário consultam o protocolo e anexos do envio. Apenas o destinatário confirma. A criação direta preserva a autoria do Gestor Geral. | §§ 5.4, 8.1, 12 | A02–A03, A40 |
| RN03 | <a name="rn03"></a>A matriz revisa a solicitação. Preservar histórico, correção, reenvio e e-mails de decisão. Na criação direta, a aprovação operacional é imediata. | §§ 8.1, 11 | A01–A02, A21, A40–A42 |
| RN04 | <a name="rn04"></a>Separar logística, decisão da verba e prestação. O Financeiro registra o valor efetivamente utilizado. O Rateio considera esse uso na data da partida. Complemento precisa de autorização. A devolução externa não bloqueia o fechamento. | §§ 4.4, 8.1, 8.3 | A01, A16–A17, A19, A43–A44 |
| RN05 | <a name="rn05"></a>Gerente local consulta a empresa e grava serviços e intervalos na filial atual do veículo. Reservar decisão logística, hodômetro e antecedência dos alertas ao Gestor Geral. | §§ 6, 8.2 | A04, A06, A45–A49 |
| RN06 | <a name="rn06"></a>O ciclo do serviço parte da execução real ou da base inicial manual. Usar 30 dias por mês e verificar data e km independentemente. Alertar ou vencer no primeiro limite aplicável. | § 8.2 | A10–A11, A45–A46, A57 |
| RN07 | <a name="rn07"></a>O hodômetro é exclusivamente manual. Preservar o registro corrigido. Manter leituras de serviços, abastecimentos e uso por projeto independentes. | §§ 8.1–8.3 | A11, A41, A45–A46 |
| RN08 | <a name="rn08"></a>Verificar pendências do intervalo e preservar versões confirmadas. Revisar todos os relatórios vigentes atingidos por alterações financeiras obrigatórias. Distinguir a inclusão opcional de viagem retroativa criada diretamente. | § 8.3 | A12–A20, A44, A50–A53 |
| RN09 | <a name="rn09"></a>Conciliar origem e destino por ID, vínculo, valor e arquivo. Preservar fechamentos originais e recalcular ciclos ativos. | §§ 8.5, 14.3 | A21–A23, A57, A59 |
| RN10 | <a name="rn10"></a>Notificar o Gestor Geral no aplicativo e por e-mail após cada alteração local e exclusão por terceiro. Preservar avisos na vacância. O alerta de vencimento preventivo é exclusivo do aplicativo. | §§ 8.2, 11 | A09–A11, A37, A48 |
| RN11 | <a name="rn11"></a>Isolar registros, grupos, relatórios, arquivos e notificações por empresa. Restringir cada entrega ao Financeiro com acesso vigente na empresa. | §§ 3.3, 6, 11, 12 | A24–A27, A38–A39, A53–A54 |
| RN12 | <a name="rn12"></a>Limitar a plataforma às operações de F06. A suspensão invalida as sessões da empresa. A reativação exige novo login. | §§ 7, 8.6 | A28–A30, A54–A56 |
| RN13 | <a name="rn13"></a>Verificar dependências e pendências no commit. Ativação própria do Rateio com Registro Veicular e Financeiro. A ativação não concede direitos aos usuários. | § 8.0 | A31–A34, A60 |
| RN14 | <a name="rn14"></a>Auditar criação, edição e exclusão de dados de veículos e manutenção. Preservar autor, ação, instante, alvo e alterações. Exigir permissão própria e motivo na exclusão lógica e separar a consulta do log do histórico comum. | §§ 4.6, 6.2, 8.2, 11 | A09, A45–A49, A51 |

<a name="sgi-16-2"></a>

### 16.2 — Requisitos comuns de interação

- Exibir a interface em português brasileiro. Usar datas explícitas, formatação monetária em BRL e distâncias em quilômetros. Separar os rótulos formatados dos modelos de entrada numérica. Aplicar `America/Sao_Paulo` a todas as viradas de dia das operações da v1.
- Mostrar separadamente estado operacional, decisão individual do Financeiro, prestação e devolução. Distinguir valor autorizado, complemento, uso e saldo. Indicar informações ausentes. Nunca tratar uma leitura ausente como zero ou uma verba pendente como reprovada.
- Nos seletores de projeto, mostrar código, nome e cliente ou “Interno”. Na criação direta, identificar o Gestor Geral que criou a logística, inclusive no protocolo com remetente diferente.
- Exibir os efeitos da vacância, dos custos anteriores ao primeiro mês, de cada relatório que exige revisão e da ausência do km na corretiva. Coletar os aceites da § 8 sem pré-seleção e associá-los à revisão confirmada.
- Prever estados de carregamento, lista vazia, erro, nova tentativa, acesso negado e gravação concluída. Preservar os dados preenchidos em erros recuperáveis. Identificar o campo afetado e indicar a próxima ação. Comunicar resultados assíncronos sem depender apenas da cor.
- Confirmar ações com consequências relevantes, inclusive nomeação de Admin, suspensão, reativação, exclusão lógica e confirmação de relatório. Exigir motivo de exclusão e resumo dos registros afetados. Impedir o reenvio durante o processamento e aplicar idempotência no servidor.
- Manter todas as funções utilizáveis no celular. Priorizar solicitação, correção, acompanhamento e recebimento. Reorganizar tabelas largas como registros com rótulos e usar um menu para os destinos autorizados. Testar navegação por teclado, restauração do foco e exibição de erros em telas estreitas.
- Mostrar ações inativas somente quando for preciso explicar a indisponibilidade. Não revelar módulos, registros, contagens ou arquivos sem autorização. Limpar as telas protegidas quando a sessão terminar. Restringir atalhos de demonstração e contas de teste à navegação no protótipo.

<a name="sgi-16-3"></a>

### 16.3 — Índice de fluxos do Figma

As 54 seções de cada formato abrangem 40 seções de origem e 14 de revisão. A leitura do arquivo em 13/12/2026 registrou 377 telas e sobreposições no desktop e 386 no celular. Para percorrer os fluxos, abrir a revisão 0.3 em [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13037) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19569). A biblioteca local, o mapa de permissões e as duas páginas de operação fazem parte da mesma versão do Figma (`2432533695920578196`).

| Percurso de revisão | Conteúdo | Abrir |
| --- | --- | --- |
| Acesso e empresa | Primeiro Admin, identidade, cadastros, grupos e designações | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13111) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19642) |
| Logística e recebimento | Revisão, autoria, transporte, prazo e protocolo | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13205) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19735) |
| Financeiro | Decisão, complemento, prestação e devolução | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13287) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19816) |
| Frota e manutenção | Leitura, risco sem km, exclusão, alertas e auditoria | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13357) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19885) |
| Rateio e relatórios | Mês inicial, critério, revisão de sobreposições e entrega | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13439) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19966) |

A verificação estrutural alcançou todos os destinos a partir do índice e comparou 511 interações criadas ou alteradas em cada formato. As 140 telas novas por formato têm caminho de retorno. Em **Estados de interface**, atalhos permitem conferir exemplos de respostas condicionais. O conector não expõe a lógica interna de algumas ações preexistentes, inclusive em **Enviar para revisão**, em filtros e na edição de veículos. Essas ações foram preservadas. São exemplos com valores simulados, sem prova de autorização, aritmética, envio real ou persistência. A validação da aplicação segue as §§ 6–8 e 13.

| Seção de origem | Interação | Referência técnica | Figma |
| --- | --- | --- | --- |
| 01.01 | Entrada do protótipo e estados alternativos | §§ 7, 16 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15025) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15065) |
| 01.02 | Login e restrições de acesso | § 7 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15026) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15066) |
| 01.03 | Ativação por e-mail | § 7 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15027) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15067) |
| 01.04 | Recuperação de senha | § 7 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15028) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15068) |
| 02.01 | Dashboard do solicitante e acompanhamento | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15029) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15069) |
| 02.02 | Wizard de nova solicitação | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15030) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15070) |
| 02.03 | Correção e reenvio | §§ 8.1, 8.5 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15031) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15071) |
| 02.04 | Protocolos de materiais | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15032) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15072) |
| 03.01 | Fila, criação e decisões da matriz | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15033) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15073) |
| 03.02 | Uso por projeto | §§ 8.1, 8.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15034) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15074) |
| 03.03 | Devolução e reprovação | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15035) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15025) |
| 04.01 | Cadastro e detalhes da frota | § 8.0 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15036) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15026) |
| 04.02 | Alterações e arquivos do veículo | §§ 8.0, 12 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15037) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15027) |
| 04.03 | Serviços, ciclos e alertas | § 8.2 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15038) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15028) |
| 04.04 | Leituras manuais e correções | § 8.2 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15039) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15029) |
| 05.01 | Dashboard da filial e solicitações da empresa | § 6 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15040) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15030) |
| 05.02 | Detalhes da frota de todas as unidades | § 8.4 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15041) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15031) |
| 05.03 | Serviços da filial | § 8.2 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15042) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15032) |
| 06.01 | Dashboard do Financeiro e fila de verbas individuais | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15043) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15033) |
| 06.02 | Decisões do avaliador do Financeiro, primeiro caso | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15044) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15034) |
| 06.03 | Decisões do avaliador do Financeiro, segundo caso | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15045) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15035) |
| 06.04 | Relatórios vigentes e históricos | §§ 8.3, 8.5 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15046) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15036) |
| 06.05 | Acesso do Financeiro em modo de leitura | § 6 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15047) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15037) |
| 07.01 | Período, importação e prévia | § 8.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15048) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15038) |
| 07.02 | Resolução da placa antes da duplicidade | § 8.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15049) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15039) |
| 07.03 | Resolução da duplicidade antes da placa | § 8.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15050) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15040) |
| 07.04 | Distribuição, fechamento e revisão | § 8.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15051) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15041) |
| 08.01 | Consulta e cadastro de colaboradores | § 8.0 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15052) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15042) |
| 09.01 | Dashboard da empresa e unidades | § 8.4 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15053) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15043) |
| 09.02 | Usuários e vínculos com colaboradores | § 8.4 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15054) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15044) |
| 09.03 | Grupos, permissões e vínculos | § 8.4 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15055) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15045) |
| 10.01 | Consulta e cadastro global de empresas | § 8.6 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15056) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15046) |
| 10.02 | Suspensão e reativação | §§ 7, 8.6 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15057) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15047) |
| 11.01 | Dashboard e solicitações com perfis combinados | § 6 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15058) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15048) |
| 11.02 | Visibilidade da frota com perfis combinados | § 6 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15059) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15049) |
| 11.03 | Acesso a serviços locais com perfis combinados | § 8.2 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15060) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15050) |
| 12.01 | Fila do Financeiro com perfis combinados | § 6 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15061) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15051) |
| 12.02 | Decisão financeira com perfis combinados, primeiro caso | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15062) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15052) |
| 12.03 | Decisão financeira com perfis combinados, segundo caso | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15063) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15053) |
| 12.04 | Relatórios com perfis combinados | § 8.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15064) · [Mobile](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15054) |
| 13.01 | Acesso · Administração e identidade | §§ 5.2 e 7 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=96-10350) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=96-14212) |
| 13.02 | Plataforma · Módulos e primeiro Admin | §§ 8.0 e 8.6 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-10502) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-14563) |
| 13.03 | Empresa · Pessoas, acessos e designações | §§ 6 e 8.4 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=98-10678) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=98-15094) |
| 13.04 | Cadastros · Clientes, projetos e catálogos | §§ 4.3 e 8.0 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-15639) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-14907) |
| 14.01 | Logística · Autoria, protocolo e transportes | § 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-16409) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-17066) |
| 14.02 | Logística · Retorno e competência | §§ 8.1 e 8.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=100-11456) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=100-16476) |
| 15.01 | Financeiro · Decisão e uso por beneficiário | §§ 6.2 e 8.1 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=101-11639) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=101-16941) |
| 15.02 | Financeiro · Complemento e devolução | §§ 8.1 e 8.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=101-17559) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=101-18023) |
| 16.01 | Manutenção · Leituras e prevenção | § 8.2 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=102-17081) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=102-17484) |
| 16.02 | Frota · Exclusões e auditoria | §§ 8.2 e 11 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-12180) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-17991) |
| 17.01 | Rateio · Primeiro mês, km e conciliação | § 8.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-18613) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-19383) |
| 17.02 | Rateio · Revisões e entrega protegida | §§ 8.3 e 12.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-20121) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-20818) |
| 18.01 | Identidade · Login e destino corporativo | §§ 7.6 e 11.2 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21493) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21836) |
| 19.01 | Revisão · Decisões do SGI v1 | §§ 13 e 16.3 | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13036) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19568) |

---

*Confidencial — SGI*

## § 17 — Open Technical Questions & Decisions Needed

→ Cross-reference: Business PRD § 10 — Definições encaminhadas ao TRD / § 8 — Stack tecnológica / § 9 — Fora de escopo ou adiado na v1 <a name="sgi-17"></a>

<a name="sgi-17-1"></a>

### 17.1 — Resolução das questões técnicas

Marconi Vital respondeu às [19 questões complementares](./SPEC_INDEX.md#decisoes) em 13/12/2026. Todas foram incorporadas. A opção B da questão 5 preserva a política de autenticação anterior e a opção D da questão 14 fixa o link em sete dias. As demais 17 respostas seguem A com as ressalvas registradas. O [registro de arquitetura](./architecture-decisions.md#sgi-04) consolida os efeitos técnicos.

Os marcos indicam quando obter insumos externos ou produzir evidências. Marconi Vital responde pelas decisões de desenvolvimento, infraestrutura, migração, deploy e reversão. Os identificadores A1–A4 desta seção são distintos dos casos A01–A60 do PRD e da § 13.

#### Arquitetura e infraestrutura

| ID | Decisão consolidada | Verificação ou insumo restante | Marco |
| --- | --- | --- | --- |
| A1 | <a name="pend-a1"></a>**4 · A.** Planos gratuitos no desenvolvimento. Somente ao iniciar testes com usuários reais, Vercel Pro, Supabase Pro com PITR e Brevo transacional pago. Priorizar São Paulo (§§ 2.3 e 3). | Registrar elegibilidade, versões compatíveis, região efetiva, extensões, limites de jobs, cotas e medições. Ampliar conforme necessidade demonstrada. | Desenvolvimento e início do piloto |
| A2 | <a name="pend-a2"></a>Aplicar as seis metas e a carga aprovadas na § 10.1. Distribuir 100 usuários simultâneos, 100.000 solicitações e 10.000 veículos por pelo menos duas empresas. | Registrar os resultados do ensaio e configurar o monitoramento mensal da disponibilidade. | Antes da promoção e em operação |
| A3 | <a name="pend-a3"></a>**18 · A.** Domínio próprio somente ao preparar produção. Desenvolvimento e piloto sem DNS próprio. | Marconi Vital escolhe o nome e controla os acessos no marco de produção. Validar TLS, cookies, DNS, remetentes e retornos (§ 14.1). | Preparação para produção |
| A4 | <a name="pend-a4"></a>**19 · A.** Migração futura fora do horário comercial. Dois ensaios integrais e uma reversão cronometrada. Acrescentar 30% à soma da maior duração com a reversão. Bubble somente leitura após a virada. | Após medir, Marconi Vital define data, duração, início e limite de reversão. Só autoriza após conciliação integral (§ 14.3). | Na futura migração, após os ensaios |

#### Dados e API

| ID | Decisão consolidada | Verificação ou insumo restante | Marco |
| --- | --- | --- | --- |
| D1 | <a name="pend-d1"></a>**1 · A.** Usar o formato real do fornecedor da AGF quando existir. Até lá, testar a lógica com dados sintéticos (§ 8.3). | Obter cabeçalho e pelo menos duas linhas anonimizadas. Conferir codificação, delimitadores, datas, fuso, precisão, decimais e possível ID. Verificar arquivos sobrepostos antes de fixar a comparação. | Quando a amostra estiver disponível |
| D2 | <a name="pend-d2"></a>**6 e 7 · A.** Sete setores, incluindo Almoxarifado e sem Comercial por padrão. Financeiro protegido. Nove tipos e sete modalidades de propriedade independentes, com todas as combinações válidas (§ 8.0). | Verificar 63 combinações e novas opções do Admin. Conferir carga sem RH e, na migração, conciliar AGF, clientes, projetos internos, vigências de placas e versão do IBGE. | Provisionamento e futura conciliação |
| D3 | <a name="pend-d3"></a>Permitir transporte por etapa, veículos distintos, substituições com histórico e km diários por projeto. Na criação direta, permitir outro remetente e preservar a autoria do Gestor Geral. | Validar A40–A42, inclusive o acesso limitado aos anexos do envio. | Aceitação de F01 |
| D4 | <a name="pend-d4"></a>Base inicial manual, 30 dias por mês, alertas configurados pelo Gestor Geral, exceção explícita para corretiva sem km e primeiro mês aberto definido em F03. | Validar A10–A11, A45–A46, A50 e A57. | Aceitação de F02 e F03 |
| D5 | <a name="pend-d5"></a>Ratear o uso efetivo. Aplicar complementos, devolução externa, motivos de decisão, vigência de projetos, distribuição manual para km totais iguais a zero, resíduos e revisão por relatório (§§ 8.1 e 8.3). | Conciliar por fonte e versão em A16–A20, A43–A44 e A50–A52. | Aceitação de F03 |
| D6 | <a name="pend-d6"></a>**2 · A.** Migrar no futuro 100% do escopo da AGF para uma empresa, com matriz, filiais, arquivos, histórico imutável e rastreabilidade (§ 8.5). | Na preparação, revisar `agf-files/agf-codex`, obter acessos e exportações, conferir manifesto e elaborar `SGI-Bubble-Migration-Guide.md`. Validar dados, bytes, mapa de unidades e repetição sem duplicação. | Na migração, antes do primeiro ensaio integral |
| D7 | <a name="pend-d7"></a>Código da empresa imutável, Admin protegido, grupos personalizados desativáveis, troca verificada do login local e correção manual do hodômetro vinculada e auditada (§§ 6–8). | Verificar proteção do último Admin, vacância do Gestor Geral e revogações concorrentes. | Aceitação de F04 e F06 |

#### Segurança e compliance

| ID | Decisão consolidada | Verificação ou insumo restante | Marco |
| --- | --- | --- | --- |
| S1 | <a name="pend-s1"></a>**3 · A.** Retenção central por categoria (§ 4.8). Erros por 90 dias, acessos por 6 meses conforme incidência, temporários por 24 h, CSV bruto por 90 dias após conciliação e cópias independentes por 30 dias. | Aplicar prazos contratuais, legais e fiscais. Vincular auditoria ao registro. Validar exceções, demais prazos, regiões e descarte antes do uso real. | Antes de tratar dados reais |
| S2 | <a name="pend-s2"></a>**5 · B.** Preservar 8 caracteres no mínimo, letra e número, sem bloqueio adicional por lista de senhas vazadas. OTP por e-mail para Admin e Superadmin e sessões de 30 min de inatividade ou 12 h absolutas. | Aplicar no servidor os controles da § 7.5, inclusive OTP de 6 dígitos, 10 min, 5 tentativas, reenvio após 60 s e uso único. Testar A55–A56 nos dois planos. | Integração com Auth e homologação |
| S3 | <a name="pend-s3"></a>**8, 11 e 15 · A. 14 · D.** Quarentena e antivírus nos novos anexos de até 10 MB. Ensaiar 3,5 MB por anexo de relatório e 18 MB por mensagem MIME. Link excepcional por 7 dias (168 h). Alertas em 70%, 85% e 95% (§ 12). | Medir a rota da API da Brevo e o limite técnico do recurso. Conferir falha de inspeção, integridade, dois formatos, expiração, revogação e canais do Superadmin. | Integração e homologação |
| S4 | <a name="pend-s4"></a>**12 e 16 · A.** Um remetente verificado no gratuito. Três remetentes somente com Brevo pago. Resumo diário às 08h de São Paulo, inclusive fins de semana, enquanto houver decisão pendente após o mês civil. | Testar modelos, destinatários, cotas e conciliação SMTP antes de repetir (§§ 9.2 e 11). Preservar canais, autoria, espera por titular e elegibilidade. | Conforme o plano e antes da entrega real |
| S5 | <a name="pend-s5"></a>**10 · A.** O titular autenticado do Financeiro verifica o próprio destino corporativo por OTP isolado. Manter login e entrega independentes. | Verificar titular, conta e revisão do endereço, inclusive em caixa restrita compartilhada. Reavaliar somente entregas ainda devidas e não redistribuir o histórico (§§ 7.6 e 11.2). | Integração e aceitação de A27 e A53 |

#### Design e operações

| ID | Decisão consolidada | Verificação ou insumo restante | Marco |
| --- | --- | --- | --- |
| U1 | <a name="pend-u1"></a>**9 · A.** Biblioteca SGI 0.3 aprovada como referência web da v1, com Tailwind CSS, shadcn/ui, DM Sans e IBM Plex Mono locais (§ 18). | Conferir fidelidade, acessibilidade, carregamento, foco, teclado, leitor de tela, toque, contraste e larguras no navegador. | Ao desenvolver os componentes e antes da liberação |
| U2 | <a name="pend-u2"></a>**13 e 17 · A.** Banco em até 4 h com perda máxima de 15 min. Arquivos em até 8 h com exposição máxima de 24 h. Monitorar com Sentry, Better Stack, Vercel, Supabase e Brevo. | Validar locais, contingência regional, cópias independentes e restauração antes da liberação e trimestralmente. Conferir acionamento de Marconi Vital (§§ 10 e 14.2). | Homologação e operação |

<a name="sgi-17-2"></a>

### 17.2 — Rastreabilidade das decisões

| Questão encaminhada pelo PRD | Definição no TRD | Evidência de aceitação |
| --- | --- | --- |
| QA06 | Catálogo inicial, funções protegidas e delegáveis, grupos e escopos nas §§ 6 e 8.4 | A04–A09, A25–A26, A35–A37, A47–A48 |
| QA08 | Carga, metas e recuperação na § 10. Migração e decisão de release nas §§ 8.5 e 14 | A21–A23, A57–A59 |
| Revisão 0.4 | [19 decisões e fluxos afetados](./SPEC_INDEX.md#decisoes), além das 13 rodadas originais | Cenários da § 13.3 e testes de contrato da § 13.4 |

#### Índice das 13 rodadas de revisão

| Rodadas | Assuntos consolidados | Regras e contratos | Cenários de referência |
| --- | --- | --- | --- |
| 1–3 | Colaboradores e contas, proteção administrativa, vacância, escopo do Financeiro, transportes, autoria, uso real e autenticação administrativa | §§ 5–7, 8.0–8.4, 11 | A01–A08, A27, A35–A37, A40–A44, A55 |
| 4–5 | Prestação obrigatória, complementos e devoluções, revisão, verbas migradas, nota fiscal, distância zero, auditoria e alertas | §§ 4.3–4.6, 8.1–8.3, 8.5, 11 | A09–A11, A16–A19, A37, A43–A48, A52, A57 |
| 6 | Exclusões lógicas, escopo das permissões, justificativas, avisos, recálculo e corretiva sem km | §§ 6, 8.2–8.3, 11 | A46–A49, A51 |
| 7–8 | Veículos em uso, placas e projetos por vigência, primeiro mês, troca de login, grupos, substituição de veículo, conclusão da viagem, clientes, protocolos e entrega excepcional | §§ 4.3, 7.6, 8.0–8.4, 12 | A36, A38, A40–A42, A49–A53, A56 |
| 9 | Aceite da exclusão de custos anteriores, projeto interno, motivos financeiros, redefinição da senha e avisos na criação direta | §§ 7, 8.0–8.3, 11 | A38, A40, A43, A50, A56 |
| 10 | Projetos usados, códigos por cliente, municípios do IBGE, catálogos veiculares, redução do hodômetro e retenção | §§ 4.3, 4.8, 8.0, 8.2, 8.5 | A38–A39, A45, A57 |
| 11 | Seletores, desempate por ID, município sugerido, sessão, formatos, conversão de meses em dias e obrigatoriedade dos avisos | §§ 7.5, 8.0, 8.2–8.3, 11–13 | A10–A11, A38–A39, A45, A52, A54, A56, § 13.4 |
| 12 | Recálculo na migração, limites dos códigos e anexos, consumo, carga de referência, ensaios e autoridade de release | §§ 7.5, 8.5–8.6, 10, 12, 14 | A54–A55, A57–A59 |
| 13 | Região prioritária, senha, seis metas de serviço, recuperação do banco, cópia diária independente dos arquivos e escolha posterior do domínio | §§ 3.2, 7.5, 10, 14 | A55, A58–A59 |

<a name="sgi-17-3"></a>

### 17.3 — Itens técnicos confirmados fora do escopo

| Exclusão da v1 do SGI | Status |
| --- | --- |
| Solicitação antecipada ou fluxo de aprovação de manutenção corretiva | [Out of Scope — deferred to V1/V2] |
| Checklists obrigatórios de retirada e devolução de veículos | [Out of Scope — deferred to V1/V2] |
| Preenchimento de checklists por terceiros ou links compartilháveis para checklists | [Out of Scope — deferred to V1/V2] |
| Atualização automática do hodômetro a partir de importações de abastecimentos ou do uso em logística | [Out of Scope — deferred to V1/V2] |
| Seções adicionais de RH e Financeiro, novas funcionalidades financeiras e fluxos completos de outros setores | [Out of Scope — deferred to V1/V2] |
| Consulta online ao Google Maps, mapas e roteirização | [Out of Scope — deferred to V1/V2] |
| Checkout, cobrança de assinaturas e sincronização contínua com o Bubble | [Out of Scope — deferred to V1/V2] |

Excluir esses itens da estimativa do release. As extensões de checklist não têm escopo aprovado para a v1.

---

*Confidencial — SGI*

## § 18 — Design System & UI Tokens

→ Cross-reference: Business PRD § 6 — Requisitos de interface e experiência <a name="sgi-18"></a>

<a name="sgi-18-0"></a>

### 18.0 — Overview

A [Biblioteca SGI](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-59) orienta o produto em português brasileiro. A leitura de 13/12/2026 inclui as alterações da revisão 0.3. Marconi Vital aprovou a Biblioteca SGI 0.3 e seu mapeamento web como referência da v1 na revisão documental 0.4. Usar Tailwind CSS, shadcn/ui e entrega local de DM Sans e IBM Plex Mono. A decisão aprova a referência visual e admite ajustes técnicos de acessibilidade verificados. A implementação do tema e os testes em navegador ainda serão feitos.

| Referência | Conteúdo conferido |
| --- | --- |
| Identidade | [SGI · Sistema visual](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-233) · [Paleta](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-36718) · [Tipografia e escalas](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-36771) |
| Comportamento | [Estados e acessibilidade](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=92-10276) · [Interação e layout](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=92-10377) · [Referência web](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=92-10371) |
| Tema | `SGI · Primitivos` no modo `Base` com 44 variáveis e `SGI · Interface` no modo `Claro` com 23 aliases. Todas as 67 variáveis têm sintaxe WEB. Há oito estilos de texto locais. |
| Biblioteca local | Sete conjuntos com 28 variantes e 38 componentes avulsos, incluindo ícones e avatares. Aplicar as variantes e propriedades de texto da § 18.11. |
| Percursos | [Revisão em desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13037) · [Revisão em celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19569) · [Índice de fluxos](#sgi-16). A exposição dos atalhos de demonstração limita-se ao protótipo. |
| Dados de exemplo | Excluir do tema e da inicialização da aplicação as quatro coleções de interação, com 72, 136, 139 e 113 variáveis de demonstração. |
| Controle de mudanças | Reconciliar cada nome, unidade, alias, valor resolvido e contraste com a biblioteca e a § 18.10 antes de liberar uma mudança. Revisar os testes de componente e de regressão visual afetados. |

<a name="sgi-18-1"></a>

### 18.1 — Typography

#### Famílias e carregamento

| Família | Pilha definida no guia | Entrega | Variável de família na fonte |
| --- | --- | --- | --- |
| DM Sans | `DM Sans, Arial, sans-serif` | Hospedagem local, `font-display: swap` | [TBD — not defined in design system source] |
| IBM Plex Mono | `IBM Plex Mono, ui-monospace, monospace` | Hospedagem local, `font-display: swap` | [TBD — not defined in design system source] |

#### Títulos e responsividade

| Estilo no Figma | Família | Peso da fonte | Tamanho / entrelinha | Espaçamento | Uso |
| --- | --- | --- | --- | --- | --- |
| `SGI / Display` | DM Sans | 700 | 42 / 48 px | 0% | Apresentação |
| `SGI / Título` | DM Sans | 700 | 30 / 38 px | 0% | Título da página |
| `SGI / Seção` | DM Sans | 700 | 19 / 26 px | 0% | Seção ou cartão |

#### Corpo, controles e dados

| Estilo no Figma | Família | Peso da fonte | Tamanho / entrelinha | Espaçamento | Uso |
| --- | --- | --- | --- | --- | --- |
| `SGI / Corpo` | DM Sans | 400 | 15 / 22 px | 0% | Texto corrido |
| `SGI / Controle` | DM Sans | 600 | 14 / 20 px | 0% | Controles e ações |
| `SGI / Legenda` | DM Sans | 500 | 12 / 18 px | 0% | Rótulos e legendas |
| `SGI / Dado` | IBM Plex Mono | Medium | 30 / 36 px | 0% | Indicadores numéricos |
| `SGI / Código` | IBM Plex Mono | Medium | 12 / 18 px | 0% | Identificadores e códigos |

#### Pesos e variações

| Família ou variação | Contrato de origem |
| --- | --- |
| DM Sans | Regular 400, Medium 500, SemiBold 600, Bold 700 |
| IBM Plex Mono | Medium. A leitura do estilo não informa peso numérico separado. |
| Escala de celular independente | [TBD — not defined in design system source]. Usar os estilos compartilhados, permitir quebra de linha e manter os rótulos visíveis. |
| Propriedades CSS dos estilos locais | [TBD — not defined in design system source]. Preservar a correspondência pelos nomes dos estilos no tema. |

<a name="sgi-18-2"></a>

### 18.2 — Colour — System Tokens

Aplicar os aliases da interface aos componentes. Os primitivos alimentam a camada de tema. Conferir a cor renderizada e o vínculo do alias, inclusive nas substituições de instâncias.

| Alias no Figma | Propriedade CSS | Primitivo CSS | Valor resolvido | Aplicação |
| --- | --- | --- | --- | --- |
| `Cor/petrol` | `--sgi-cor-petrol` | `--sgi-petroleo-800` | `#104D52` | Ação principal, link e texto sobre realce |
| `Cor/deep` | `--sgi-cor-deep` | `--sgi-petroleo-950` | `#0B393E` | Identidade e cabeçalhos escuros |
| `Cor/tint` | `--sgi-cor-tint` | `--sgi-petroleo-50` | `#E5F2EF` | Área selecionada, informação e leitura |
| `Cor/aqua` | `--sgi-cor-aqua` | `--sgi-menta-300` | `#9DDDC4` | Detalhe de marca com texto escuro |
| `Cor/ink` | `--sgi-cor-ink` | `--sgi-grafite-950` | `#162C30` | Texto principal |
| `Cor/muted` | `--sgi-cor-muted` | `--sgi-grafite-600` | `#52686A` | Legenda e texto auxiliar |
| `Cor/canvas` | `--sgi-cor-canvas` | `--sgi-cinza-25` | `#F3F6F5` | Fundo da área de trabalho |
| `Cor/white` | `--sgi-cor-white` | `--sgi-base-branco` | `#FFFFFF` | Cartões e texto sobre ação escura |
| `Cor/line` | `--sgi-cor-line` | `--sgi-cinza-200` | `#D9E3E0` | Separadores de apoio |
| `Cor/soft` | `--sgi-cor-soft` | `--sgi-petroleo-200` | `#BDDEDA` | Contorno de leitura |
| `Cor/focus` | `--sgi-cor-focus` | `--sgi-petroleo-800` | `#104D52` | Contorno de foco |
| `Cor/control` | `--sgi-cor-control` | `--sgi-grafite-600` | `#52686A` | Limite de controle editável |
| `Cor/skeleton` | `--sgi-cor-skeleton` | `--sgi-cinza-200` | `#D9E3E0` | Reserva visual de carregamento |
| `Cor/overlay` | `--sgi-cor-overlay` | `--sgi-petroleo-950` | `#0B393E` | Fundo de confirmação |
| `Cor/hover` | `--sgi-cor-hover` | `--sgi-petroleo-950` | `#0B393E` | Ação sob o ponteiro |
| `Cor/pressed` | `--sgi-cor-pressed` | `--sgi-grafite-950` | `#162C30` | Ação pressionada |
| `Cor/disabledBg` | `--sgi-cor-disabled-bg` | `--sgi-cinza-25` | `#F3F6F5` | Fundo de campo desabilitado |

Os seis aliases de estado completam a coleção de interface na § 18.5.

<a name="sgi-18-3"></a>

### 18.3 — Colour — Neutrals

| Primitivo do Figma | Propriedade CSS | Valor | Aplicação |
| --- | --- | --- | --- |
| `Grafite/950` | `--sgi-grafite-950` | `#162C30` | Texto principal e estado pressionado |
| `Grafite/600` | `--sgi-grafite-600` | `#52686A` | Legendas e contorno editável |
| `Base/Branco` | `--sgi-base-branco` | `#FFFFFF` | Superfície de cartões |
| `Cinza/25` | `--sgi-cinza-25` | `#F3F6F5` | Área de trabalho e campo inativo |
| `Cinza/200` | `--sgi-cinza-200` | `#D9E3E0` | Divisória e reserva de espaço |

<a name="sgi-18-4"></a>

### 18.4 — Colour — Brand

| Primitivo do Figma | Propriedade CSS | Valor | Aplicação |
| --- | --- | --- | --- |
| `Petroleo/950` | `--sgi-petroleo-950` | `#0B393E` | Identidade e realce sob o ponteiro |
| `Petroleo/800` | `--sgi-petroleo-800` | `#104D52` | Ação principal e foco |
| `Petroleo/200` | `--sgi-petroleo-200` | `#BDDEDA` | Contorno auxiliar |
| `Petroleo/50` | `--sgi-petroleo-50` | `#E5F2EF` | Destaque de seleção e informação |
| `Menta/300` | `--sgi-menta-300` | `#9DDDC4` | Símbolo e destaque da marca |

<a name="sgi-18-5"></a>

### 18.5 — Colour — Semantic

#### Success

| Primitivo do Figma | Propriedade CSS | Valor | Aplicação |
| --- | --- | --- | --- |
| `Verde/800` | `--sgi-verde-800` | `#1F6248` | Confirmação de gravação |
| `Verde/50` | `--sgi-verde-50` | `#DFF1E7` | Sucesso ou aprovação |

| Alias no Figma | Propriedade CSS | Primitivo CSS | Valor resolvido | Aplicação |
| --- | --- | --- | --- | --- |
| `Cor/ok` | `--sgi-cor-ok` | `--sgi-verde-800` | `#1F6248` | Texto e ícone |
| `Cor/okBg` | `--sgi-cor-ok-bg` | `--sgi-verde-50` | `#DFF1E7` | Superfície da mensagem |

#### Warning

| Primitivo do Figma | Propriedade CSS | Valor | Aplicação |
| --- | --- | --- | --- |
| `Ocre/800` | `--sgi-ocre-800` | `#80500B` | Atenção e pendência |
| `Ocre/50` | `--sgi-ocre-50` | `#FFF1D2` | Aviso de risco |

| Alias no Figma | Propriedade CSS | Primitivo CSS | Valor resolvido | Aplicação |
| --- | --- | --- | --- | --- |
| `Cor/warn` | `--sgi-cor-warn` | `--sgi-ocre-800` | `#80500B` | Texto e ícone |
| `Cor/warnBg` | `--sgi-cor-warn-bg` | `--sgi-ocre-50` | `#FFF1D2` | Superfície da mensagem |

#### Danger

| Primitivo do Figma | Propriedade CSS | Valor | Aplicação |
| --- | --- | --- | --- |
| `Vermelho/800` | `--sgi-vermelho-800` | `#963D35` | Erro ou ação destrutiva |
| `Vermelho/50` | `--sgi-vermelho-50` | `#FBEAE7` | Falha ou bloqueio |

| Alias no Figma | Propriedade CSS | Primitivo CSS | Valor resolvido | Aplicação |
| --- | --- | --- | --- | --- |
| `Cor/error` | `--sgi-cor-error` | `--sgi-vermelho-800` | `#963D35` | Texto e ícone |
| `Cor/errorBg` | `--sgi-cor-error-bg` | `--sgi-vermelho-50` | `#FBEAE7` | Superfície da mensagem |

Dar nome ao estado e informar a ação cabível. Em uma mesma viagem, manter distintos aprovação operacional, decisão financeira, prestação e devolução.

<a name="sgi-18-6"></a>

### 18.6 — Colour — Specialised Surfaces

| Superfície | Contrato |
| --- | --- |
| Faixa de identificação | Texto `--sgi-cor-white` sobre `--sgi-cor-deep`. Usar a mesma semântica de ações nos portais da empresa e da plataforma. |
| Confirmação modal | Usar `--sgi-cor-overlay` com `--sgi-opacidade-fundo` somente no fundo. Manter o conteúdo e o foco legíveis. |
| Tema escuro ou paletas próprias por portal | [TBD — not defined in design system source]. Fora da entrega visual atual. |

<a name="sgi-18-7"></a>

### 18.7 — Spacing Scale

| Primitivo do Figma | Propriedade CSS | Valor | Aplicação |
| --- | --- | --- | --- |
| `Espaco/4` | `--sgi-espaco-4` | `4px` | Rótulo e campo, título e corpo de aviso |
| `Espaco/8` | `--sgi-espaco-8` | `8px` | Separação de ações, linhas de carregamento |
| `Espaco/12` | `--sgi-espaco-12` | `12px` | Ícone e item de navegação, opção de seleção |
| `Espaco/16` | `--sgi-espaco-16` | `16px` | Interior de aviso ou indicador e margem de botão |
| `Espaco/20` | `--sgi-espaco-20` | `20px` | Blocos de dados da ficha de veículo |
| `Espaco/24` | `--sgi-espaco-24` | `24px` | Interior dos painéis de operação em desktop |
| `Espaco/32` | `--sgi-espaco-32` | `32px` | Escala disponível para áreas amplas |
| `Espaco/40` | `--sgi-espaco-40` | `40px` | Escala disponível para separação de blocos |
| `Espaco/48` | `--sgi-espaco-48` | `48px` | Escala disponível para seções maiores |

<a name="sgi-18-8"></a>

### 18.8 — Border Radius Scale

| Primitivo do Figma | Propriedade CSS | Valor | Aplicação |
| --- | --- | --- | --- |
| `Raio/4` | `--sgi-raio-4` | `4px` | Situação, marcação e reserva de carregamento |
| `Raio/8` | `--sgi-raio-8` | `8px` | Botão, entrada, aviso, navegação e seleção |
| `Raio/12` | `--sgi-raio-12` | `12px` | Indicador e cartão de conteúdo |
| `Raio/16` | `--sgi-raio-16` | `16px` | Escala adicional para superfícies |
| `Raio/24` | `--sgi-raio-24` | `24px` | Avatar com iniciais |

<a name="sgi-18-9"></a>

### 18.9 — Breakpoints

| Faixa | Referência CSS | Composição e teste |
| --- | --- | --- |
| Até 767 px | Abaixo de `--sgi-tela-tablet` | [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-58) · 390 × 844 px. Uma coluna, navegação compacta, ações empilhadas e registros com rótulos. |
| 768 a 1.199 px | `Tela/tablet` · `--sgi-tela-tablet` = `768px` | Tablet com navegação recolhida. Permitir duas colunas quando os rótulos couberem. Testar os dois limites. |
| A partir de 1.200 px | `Tela/desktop` · `--sgi-tela-desktop` = `1200px` | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=0-1) · 1.360 × 900 px. No ambiente operacional completo, lateral de 236 px e topo de 72 px. |

Usar os valores da escala na configuração responsiva do tema. Verificar as larguras imediatamente antes e depois de cada transição. Preservar filtros, foco, dados digitados, seleção e acesso às ações ao mudar de largura. Os atalhos compactos de revisão não definem a estrutura do menu de produção.

#### Interação e tempo

| Figma | Propriedade CSS | Valor | Uso |
| --- | --- | --- | --- |
| `Controle/toque` | `--sgi-controle-toque` | `44px` | Mínimo em cada dimensão do alvo de toque. Ampliar a área ativa quando a peça visual for menor. |
| `Controle/foco` | `--sgi-controle-foco` | `2px` | Contorno contínuo de foco visível. Separação de 2 px no guia. |
| `Movimento/controle` | `--sgi-movimento-controle` | `120ms` | Transição de cor, contorno ou seleção com `ease-out`. |
| `Movimento/painel` | `--sgi-movimento-painel` | `180ms` | Entrada e saída de painel, menu ou diálogo com `ease-out`. |
| `Movimento/reduzido` | `--sgi-movimento-reduzido` | `0ms` | Remover a transição quando a preferência de movimento reduzido estiver ativa. |

#### Sobreposição

| Figma | Propriedade CSS | Valor | Uso |
| --- | --- | --- | --- |
| `Camada/fixa` | `--sgi-camada-fixa` | `10` | Cabeçalho fixo acima do conteúdo de base 0. |
| `Camada/menu` | `--sgi-camada-menu` | `20` | Menu aberto sobre o conteúdo. |
| `Camada/fundo` | `--sgi-camada-fundo` | `30` | Bloqueio do conteúdo subjacente. |
| `Camada/dialogo` | `--sgi-camada-dialogo` | `40` | Confirmação ou painel modal. |
| `Camada/popover` | `--sgi-camada-popover` | `50` | Lista flutuante pertencente ao controle ativo. |
| `Camada/aviso` | `--sgi-camada-aviso` | `60` | Mensagem transitória sem captura de foco. |
| `Opacidade/fundo` | `--sgi-opacidade-fundo` | `0.48` | Opacidade do fundo do diálogo. |

| Comportamento do guia | Valor | Contrato de uso |
| --- | --- | --- |
| Reserva estática | 300 ms | Se a espera persistir, reservar as dimensões do conteúdo e comunicar o carregamento. |
| Sucesso transitório | 5 s | Pausar ao receber foco. Manter falhas, bloqueios e avisos operacionais consultáveis. |
| Camada base | 0 | Conteúdo corrente. Fechar listas externas antes de abrir uma confirmação. |

<a name="sgi-18-10"></a>

### 18.10 — CSS Custom Properties Reference

Transcrição literal de [Tokens CSS](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=92-10376). O bloco é a referência para as propriedades web desta revisão. Se a tabela divergir, conferir o valor no Figma e atualizar a tabela antes de liberar a alteração.

```css
:root {
  --sgi-petroleo-800: #104D52;
  --sgi-petroleo-950: #0B393E;
  --sgi-petroleo-50: #E5F2EF;
  --sgi-menta-300: #9DDDC4;
  --sgi-grafite-950: #162C30;
  --sgi-grafite-600: #52686A;
  --sgi-cinza-25: #F3F6F5;
  --sgi-base-branco: #FFFFFF;
  --sgi-cinza-200: #D9E3E0;
  --sgi-vermelho-800: #963D35;
  --sgi-vermelho-50: #FBEAE7;
  --sgi-ocre-800: #80500B;
  --sgi-ocre-50: #FFF1D2;
  --sgi-verde-800: #1F6248;
  --sgi-verde-50: #DFF1E7;
  --sgi-petroleo-200: #BDDEDA;
  --sgi-espaco-4: 4px;
  --sgi-espaco-8: 8px;
  --sgi-espaco-12: 12px;
  --sgi-espaco-16: 16px;
  --sgi-espaco-20: 20px;
  --sgi-espaco-24: 24px;
  --sgi-espaco-32: 32px;
  --sgi-espaco-40: 40px;
  --sgi-espaco-48: 48px;
  --sgi-raio-4: 4px;
  --sgi-raio-8: 8px;
  --sgi-raio-12: 12px;
  --sgi-raio-16: 16px;
  --sgi-raio-24: 24px;
  --sgi-cor-petrol: var(--sgi-petroleo-800);
  --sgi-cor-deep: var(--sgi-petroleo-950);
  --sgi-cor-tint: var(--sgi-petroleo-50);
  --sgi-cor-aqua: var(--sgi-menta-300);
  --sgi-cor-ink: var(--sgi-grafite-950);
  --sgi-cor-muted: var(--sgi-grafite-600);
  --sgi-cor-canvas: var(--sgi-cinza-25);
  --sgi-cor-white: var(--sgi-base-branco);
  --sgi-cor-line: var(--sgi-cinza-200);
  --sgi-cor-error: var(--sgi-vermelho-800);
  --sgi-cor-error-bg: var(--sgi-vermelho-50);
  --sgi-cor-warn: var(--sgi-ocre-800);
  --sgi-cor-warn-bg: var(--sgi-ocre-50);
  --sgi-cor-ok: var(--sgi-verde-800);
  --sgi-cor-ok-bg: var(--sgi-verde-50);
  --sgi-cor-soft: var(--sgi-petroleo-200);
  --sgi-controle-toque: 44px;
  --sgi-controle-foco: 2px;
  --sgi-tela-tablet: 768px;
  --sgi-tela-desktop: 1200px;
  --sgi-movimento-reduzido: 0ms;
  --sgi-movimento-controle: 120ms;
  --sgi-movimento-painel: 180ms;
  --sgi-camada-fixa: 10;
  --sgi-camada-menu: 20;
  --sgi-camada-fundo: 30;
  --sgi-camada-dialogo: 40;
  --sgi-camada-popover: 50;
  --sgi-camada-aviso: 60;
  --sgi-opacidade-fundo: 0.48;
  --sgi-cor-focus: var(--sgi-petroleo-800);
  --sgi-cor-control: var(--sgi-grafite-600);
  --sgi-cor-skeleton: var(--sgi-cinza-200);
  --sgi-cor-overlay: var(--sgi-petroleo-950);
  --sgi-cor-hover: var(--sgi-petroleo-950);
  --sgi-cor-pressed: var(--sgi-grafite-950);
  --sgi-cor-disabled-bg: var(--sgi-cinza-25);
}
```

<a name="sgi-18-11"></a>

### 18.11 — Component Token Usage Rules

#### Componentes da biblioteca

| Conjunto local | Variantes | Estados do componente |
| --- | --- | --- |
| [Botão](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-163) | 9 | Primário, Secundário, Discreto, Destrutivo, Desabilitado, Hover, Pressionado, Foco, Processando |
| [Situação](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-174) | 4 | Neutra, Aprovada, Pendente, Erro |
| [Campo](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-183) | 5 | Padrão, Foco, Erro, Somente leitura, Desabilitado |
| [Navegação](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-196) | 2 | Inativa, Ativa |
| [Aviso](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=4-25) | 4 | Informação, Sucesso, Atenção, Erro |
| [Modal / Decisão logística](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=36-11871) | 2 | Devolver para correção, Reprovar |
| [Seleção / Confirmação](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=91-10277) | 2 | Livre, Marcada |

| Componente ou grupo | Contrato de uso |
| --- | --- |
| [Linha / Atividade](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=4-17) e [Tabela / Célula](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=4-23) | Título identificável, dado e destino visível. Manter os mesmos rótulos na conversão de tabelas em registros. |
| [Resumo / Dado](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=91-10284) e [Indicador](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-211) | Mostrar unidade, período e estado. Distinguir zero de dado ausente. Preservar os centavos da fonte. |
| [Código / E-mail](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=91-10293) | Um único campo rotulado. Colar, digitar e corrigir os seis dígitos, inclusive zero inicial. Informar validade, tentativas e reenvio conforme o fluxo da § 7. |
| [Carregamento / Registro](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=91-10287) | Reservar o espaço do registro sem pulsação. Remover na resposta, no erro ou no encerramento da sessão. |
| [Avatar / Iniciais](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=91-10291) | Na ausência ou falha da imagem, mostrar iniciais do nome disponível. Sem nome permitido, usar ícone neutro com descrição acessível. |
| [Marca / SGI](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=4-10) e ícones | Preservar a marca e seu contraste. Atribuir nome acessível à ação só com ícone. Tratar decoração como tal. |

#### Cores e medidas por estado

| Controle | Fundo | Texto do valor ou rótulo da ação | Contorno |
| --- | --- | --- | --- |
| Botão · Primário | `--sgi-cor-petrol` | `--sgi-cor-white` | Sem traço |
| Botão · Secundário | `--sgi-cor-white` | `--sgi-cor-petrol` | `--sgi-cor-control` · 1 px |
| Botão · Discreto | `--sgi-cor-tint` | `--sgi-cor-petrol` | Sem traço |
| Botão · Destrutivo | `--sgi-cor-error` | `--sgi-cor-white` | Sem traço |
| Botão · Desabilitado | `--sgi-cor-canvas` | `--sgi-cor-muted` | Sem traço |
| Botão · Hover | `--sgi-cor-hover` | `--sgi-cor-white` | Sem traço |
| Botão · Pressionado | `--sgi-cor-pressed` | `--sgi-cor-white` | Sem traço |
| Botão · Foco | `--sgi-cor-white` | `--sgi-cor-petrol` | `--sgi-cor-focus` · 2 px |
| Botão · Processando | `--sgi-cor-tint` | `--sgi-cor-petrol` | Sem traço |
| Campo · Padrão | `--sgi-cor-white` | `--sgi-cor-ink` | `--sgi-cor-control` · 1 px |
| Campo · Foco | `--sgi-cor-white` | `--sgi-cor-ink` | `--sgi-cor-focus` · 2 px |
| Campo · Erro | `--sgi-cor-white` | `--sgi-cor-ink` | `--sgi-cor-error` · 2 px |
| Campo · Somente leitura | `--sgi-cor-tint` | `--sgi-cor-ink` | `--sgi-cor-soft` · 1 px |
| Campo · Desabilitado | `--sgi-cor-disabled-bg` | `--sgi-cor-muted` | `--sgi-cor-line` · 1 px |

| Elemento | Dimensão e uso |
| --- | --- |
| Botão | Altura visual de referência de 40 px, `--sgi-raio-8` e `--sgi-espaco-16` lateral. Respeitar `--sgi-controle-toque` em alvos de toque. |
| Campo | Rótulo com `--sgi-cor-muted` e `--sgi-espaco-4` até a entrada, `--sgi-raio-8`. Erro textual vinculado ao campo. Em leitura, permitir seleção do texto. |
| Situação | Usar os pares da § 18.5. Para a variante neutra, `--sgi-cor-muted` sobre `--sgi-cor-canvas`. Usar `--sgi-raio-4`. |
| Navegação | Ativa com `--sgi-cor-petrol` sobre `--sgi-cor-tint`. Inativa com `--sgi-cor-muted`. Usar `--sgi-espaco-12` entre ícone e título. |
| Confirmação | Usar `--sgi-raio-12` e `--sgi-espaco-20` no diálogo. Seleção com `--sgi-raio-8` e `--sgi-espaco-12`. A escolha marcada muda o sinal e a cor. |
| Foco e seleção | Aplicar `--sgi-cor-focus` em fundo claro com `--sgi-controle-foco`. Em faixa escura, usar `--sgi-cor-white` com o mesmo afastamento. Testar a visibilidade também em botões preenchidos. |

#### Contrato de interação

As decisões de comportamento a seguir completam os exemplos da biblioteca para desenvolvimento. A [§ 8](#sgi-8) determina quem pode agir e os efeitos das operações. A [§ 16](#sgi-16) rege os rótulos e os estados comuns.

| Contexto | Resposta observável e regra para desenvolvimento |
| --- | --- |
| Carregamento, vazio e erro | Evitar sinais de carregamento em operações breves. Ao carregar listas, preservar a estrutura e anunciar a espera uma vez. Distinguir lista vazia, filtro sem resultados e falha. Oferecer criação quando permitida, limpeza de filtros ou nova tentativa, respectivamente. |
| Mensagens | Anunciar sucesso sem mover o foco. Permitir dispensar a mensagem transitória. Pausar a retirada enquanto houver foco ou ponteiro no aviso. Erros de campo, impedimentos e operações pendentes persistem em contexto. Uma mensagem passageira não substitui o aviso obrigatório no aplicativo ou o e-mail da § 11. |
| Diálogo e confirmação | Nomear operação, alvo e consequência. Exigir motivo quando previsto e iniciar aceites desmarcados. Dar foco à opção segura em ação destrutiva. Conter o foco no diálogo. Esc ou Cancelar fecha sem gravar e devolve o foco à origem. Durante o envio, impedir duplicação e comunicar o resultado da tentativa. |
| Formulário | Rótulo visível, formato esperado e erro associado. Ao enviar com erro, focar o primeiro campo inválido. Preservar dados recuperáveis. Descartar segredos e conteúdo protegido no encerramento. Campo bloqueado explica o motivo quando o usuário pode conhecer a informação. |
| Seletores | Permitir digitar para buscar, navegar com setas, confirmar com Enter e fechar com Esc sem alterar a seleção. Mostrar carregamento, ausência e erro. Exibir código, nome e cliente ou Interno. Resolver a opção pelo identificador. Usar município e UF. Filtrar por empresa e acesso no servidor. Selecionar setores ativos da empresa. Separar tipo de veículo e propriedade sem filtrar um pelo outro. |
| Tabelas e revisão | Associar cabeçalhos e células, manter a identidade da linha e repetir o contexto no cartão móvel. Conservar filtros, página e posição ao voltar. Evidenciar totais, diferenças, valor anterior e novo, falha de uma linha e ação para resolvê-la. Avisar sobre dados alterados antes de confirmar. |
| Navegação e rolagem | Oferecer um painel pelos direitos efetivos. Indicar destino atual. No celular, abrir o menu com controle nomeado, fechar por Esc ou escolha e restaurar o foco. Rolar a área de leitura sem esconder o foco ou a ação final. A rolagem de uma janela modal fica dentro dela. |
| Arquivos | Explicar tipo e limite da § 12 antes da seleção. Mostrar nome, progresso, validação e falha. Permitir corrigir ou repetir sem duplicar. Usar seletor de arquivo acessível por teclado. Exibir separadamente erro de linha do CSV e falha de transporte. Não expor caminho privado. Anunciar inspeção pendente, recusa e nova tentativa. Não mostrar prévia de arquivo em quarentena. |
| Identidade e estado | Separar destino corporativo e e-mail de login. Destacar o bloco protegido, a vacância e a autoria. Manter prestação, devolução e entrega visíveis de forma independente da aprovação da viagem ou do relatório. Na confirmação do destino, identificar o endereço mascarado, código de seis dígitos, validade de 10 min e reenvio após 60 s. Não apresentar a confirmação como login. |
| Exportação | Identificar versão, intervalo, moeda, projeto e total tanto no PDF quanto no XLSX. No PDF, preservar cabeçalhos nas quebras, evitar corte de valores e manter texto de situação mesmo em escala de cinza. Usar os dados congelados da versão. Separar entrega pessoal da autorização de exportar. No link excepcional, informar validade de sete dias, data e hora de expiração em São Paulo, autenticação exigida e estado expirado ou revogado. Não expor dados da versão antes da autorização. |
| Consumo técnico | No painel do Superadmin, exibir percentual, instante, escopo e rótulo de faixa. Diferenciar informação a 70%, atenção a 85% e crítico a 95% por texto e ícone, sem depender da cor. Não expor dados pessoais nem detalhes dos arquivos. |
| Fora do recorte | Não exigir arrastar e soltar, gráficos analíticos, editor de gráficos, tema escuro ou impressão independente na v1. Usar tabelas e indicadores rotulados. Os limites do produto constam nas §§ 8 e 17. |

#### Contraste e testes

Calcular a razão de luminâncias relativas sRGB com opacidade integral. O critério de texto comum é 4,5∶1, o de texto grande é 3∶1 e o de limite ou foco essencial é 3∶1. A aprovação de um par não certifica uma tela. Repetir os testes sobre o fundo final e em cada estado.

| Primeiro plano | Fundo | Razão | Mínimo | Resultado ou correção |
| --- | --- | --- | --- | --- |
| `--sgi-cor-white` | `--sgi-cor-petrol` | 9,52∶1 | 4,5∶1 | Atende |
| `--sgi-cor-ink` | `--sgi-cor-white` | 14,61∶1 | 4,5∶1 | Atende |
| `--sgi-cor-muted` | `--sgi-cor-white` | 5,92∶1 | 4,5∶1 | Atende |
| `--sgi-cor-muted` | `--sgi-cor-canvas` | 5,44∶1 | 4,5∶1 | Atende |
| `--sgi-cor-ok` | `--sgi-cor-ok-bg` | 6,17∶1 | 4,5∶1 | Atende |
| `--sgi-cor-warn` | `--sgi-cor-warn-bg` | 6,11∶1 | 4,5∶1 | Atende |
| `--sgi-cor-error` | `--sgi-cor-error-bg` | 5,98∶1 | 4,5∶1 | Atende |
| `--sgi-cor-white` | `--sgi-cor-error` | 6,96∶1 | 4,5∶1 | Atende |
| `--sgi-cor-white` | `--sgi-cor-deep` | 12,58∶1 | 4,5∶1 | Atende |
| `--sgi-cor-white` | `--sgi-cor-hover` | 12,58∶1 | 4,5∶1 | Atende |
| `--sgi-cor-white` | `--sgi-cor-pressed` | 14,61∶1 | 4,5∶1 | Atende |
| `--sgi-cor-ink` | `--sgi-cor-aqua` | 9,45∶1 | 4,5∶1 | Atende |
| `--sgi-cor-white` | `--sgi-cor-aqua` | 1,55∶1 | 4,5∶1 | Usar `--sgi-cor-ink` no destaque |
| `--sgi-cor-petrol` | `--sgi-cor-tint` | 8,29∶1 | 4,5∶1 | Atende |
| `--sgi-cor-control` | `--sgi-cor-white` | 5,92∶1 | 3∶1 | Atende |
| `--sgi-cor-focus` | `--sgi-cor-white` | 9,52∶1 | 3∶1 | Atende |
| `--sgi-cor-line` | `--sgi-cor-white` | 1,31∶1 | 3∶1 | Somente separação decorativa. Usar `--sgi-cor-control` no campo ativo. |

Na homologação, combinar teclado, toque, leitor de tela e ampliação. Testar edição, correção de erros, troca de largura e navegação de volta com nomes longos e conjuntos vazios. Conferir o último controle de cada tela, a restauração de foco e a ausência de cortes nos relatórios.

---

*Confidencial — SGI*
