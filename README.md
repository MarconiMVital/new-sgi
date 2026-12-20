# SGI

Sistema web multiempresa que substituirá o aplicativo da AGF no Bubble. A v1 integra logística, frota, manutenção, colaboradores, verbas e rateio por projeto. A expansão planejada contempla gestão completa de projetos e de RH, controle de estoque e almoxarifado, além de um chatbot integrado para apoiar o trabalho diário das equipes.

O login, o primeiro acesso e a recuperação de senha usam o Supabase Auth e sessões por empresa. A [configuração e validação da autenticação](./docs/autenticacao.md) descreve como executar os três percursos no emulador e conectar o checkout ao desenvolvimento autorizado. A demonstração sintética de rateio permanece disponível em `/demo/reports` nos ambientes habilitados.

[Plano](./implementation.md) · [Configuração manual](./your-turn.md) · [Produto](./PRD.md) · [Contratos e design](./TRD.md) · [30 especificações](./SPEC_INDEX.md) · [Decisões](./architecture-decisions.md#fundacao-sgi) · [Ensaio de relatórios](./docs/relatorios.md)

## Executar a aplicação

Use o Node.js 24 definido em [.nvmrc](./.nvmrc) e npm. Com nvm, execute `nvm install` e `nvm use` na raiz. Trabalhe com a versão selecionada no terminal deste projeto. A demonstração não exige cadastro, chaves, serviços pagos nem conexão com o Supabase.

```sh
npm ci
npm run dev
```

Abra [127.0.0.1 na porta 3107](http://127.0.0.1:3107). Para testar o build com a amostra, encerre o modo de desenvolvimento, rode `npm run build` e `SGI_ENV=local npm run start`. Os dois servidores usam o mesmo diretório de build.

Para integrar serviços, copie [.env.local.example](./.env.local.example) com `cp -n .env.local.example .env.local` e preencha somente as entradas necessárias. Nunca envie o arquivo preenchido para o Git, o chat ou os logs. Veja a origem dos valores em [your-turn.md](./your-turn.md).

## Arquitetura aprovada

| Responsabilidade | Execução |
| --- | --- |
| Aplicação web e API interativa | Next.js 16 App Router, React, TypeScript estrito, Zod e Node.js 24 na Vercel, com preferência por São Paulo |
| Interface | Tailwind CSS, shadcn/ui, 67 tokens da Biblioteca SGI 0.3, DM Sans e IBM Plex Mono locais |
| Identidade e autorização | Supabase Auth e autorização interna revogável por empresa. O navegador recebe somente o identificador opaco da sessão. |
| Dados | PostgreSQL 17, RLS, vínculos por empresa com chaves compostas e transações com auditoria e outbox |
| Processamento | Supabase Queues e Cron acionam Edge Functions em Deno para notificações, e-mail e geração de relatórios. |
| Arquivos e envio | PDF e XLSX independentes da mesma versão, par preservado no Storage privado e envio pela API HTTPS da Brevo. SMTP exclusivo do Supabase Auth. |
| Operação futura | Sentry para erros, Better Stack para disponibilidade e métricas dos provedores com acesso restrito |

```mermaid
flowchart LR
  Web["Next.js · sessão e requisição"] --> DB["PostgreSQL · negócio, auditoria e outbox"]
  DB --> Queue["Queues · IDs de tarefas"]
  Cron["Cron · recuperação e lembretes"] --> Queue
  Queue --> EF["Edge Functions · Deno"]
  EF --> PDF["PDF"]
  EF --> XLSX["XLSX"]
  PDF --> Files["Storage privado"]
  XLSX --> Files
  Files --> Delivery["Edge Function · revalidação"]
  EF --> Delivery
  Delivery --> Brevo["Brevo · API HTTPS"]
  Auth["Supabase Auth"] --> SMTP["Brevo · SMTP"]
```

A fundação inclui duas Edge Functions para a prova de geração, a configuração do banco privado, as extensões e os testes de contrato. A orquestração definitiva, os remetentes e os agendamentos estão no plano. Não há worker Node.js para essas tarefas. Os testes usam dados sintéticos e não enviam mensagens.

## Como entregar uma mudança

1. Abra uma branch curta a partir de `develop` com o prefixo `feature/`, `fix/`, `hotfix/`, `refactor/` ou `docs/`. Consulte a SPEC do fluxo e teste localmente nessa mesma branch.
2. Após revisão, integre por PR em `develop`. O [workflow](./.github/workflows/ci.yml) verifica as duas branches. A [configuração da Vercel](./vercel.json) reserva os deploys automáticos via Git para a Preview de `develop`.
3. Confira a nova revisão na nuvem, ligada somente a `sgi-dev`. Registre SHA, URL, casos executados, resultado e aprovação. A verificação automática inclui a identidade da Preview, os controles de Auth e a recusa dos schemas internos pela Data API. Teste também as funções e os fluxos afetados.
4. Somente o conteúdo validado pode passar de `develop` para `main` por PR. Se o conteúdo mudar, repita a avaliação. O projeto separado `sgi-prod` será criado na preparação para a publicação. A produção exige autorização explícita de Marconi Vital.

### Proteção das branches

Após `npm ci`, o Husky executa [o hook de pré-envio](./.husky/pre-push). Ele verifica cada destino e recusa o envio inteiro se atingir `main` ou `develop`, inclusive em exclusões, envios forçados e atualizações de várias branches. Publique a branch de trabalho e abra o PR para `develop`.

Durante a fundação, as branches antigas ainda não contêm o hook. No checkout original do SGI, o Git 2.54 também executa uma cópia local em `.git/sgi-guard/pre-push`. Confira com `git hook list --show-scope pre-push`. A entrada `sgi-branch-guard` vale só nesse repositório local. Ao alterar o hook, confira se essa cópia continua idêntica.

As travas locais podem ser ignoradas e não controlam ações pelo site, pela API ou por outro computador. O plano atual do repositório privado impede ativar as [proteções de branch do GitHub](https://docs.github.com/pt/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches). Mantenha o repositório privado, use o fluxo de PR e confira os resultados manualmente. A promoção fica pendente até a validação em nuvem. Veja o [guia de configuração](./your-turn.md).

## Verificações locais

Requerem também o Deno de [.deno-version](./.deno-version). Instale o Chromium uma vez por versão do Playwright com `npx playwright install --only-shell chromium`. Em Linux, acrescente `--with-deps` se necessário. Encerre `next dev` antes de compilar.

```sh
npm run format:check
npm run lint
npx tsc --noEmit
npm run test
npm run test:edge
npm run build
npm run test:e2e
```

- Vitest e Testing Library cobrem a web e as verificações de projeto. A cobertura instrumenta `app`, `components` e `lib`. O teste SQL embarcado em PGlite simula a interface de autenticação. O teste do Supabase local verifica as policies no PostgreSQL do provedor.
- Playwright inicia o build em `127.0.0.1:3177` e testa seis larguras, teclado, downloads e regras automáticas de acessibilidade com axe em celular e desktop. Os arquivos de teste ficam em `test-results/`.
- Deno verifica formatação, lint, tipos, geradores e equivalência da amostra. Para atualizar somente a amostra sintética, use `npm run reports:sample`. Para medir os cinco volumes em processos Deno isolados, rode `npm run reports:bench -- 20` após `npm run test:edge`.
- Husky executa lint-staged antes de commits. Escreva commits atômicos em inglês pelo padrão Conventional Commits. Aplique `npm run format` no código web e `deno fmt --config supabase/functions/deno.json supabase/functions` no código Deno.

## Testes com Supabase local

Use Docker local e Supabase CLI. A configuração testada está em [supabase/config.toml](./supabase/config.toml). O ID local é `new-sgi`. As portas são 55421 para API, 55422 para PostgreSQL, 55423 para Studio, 55424 para correio capturado e 8197 para o inspetor. Confira a disponibilidade no computador antes de iniciar. As portas do Supabase e o contexto Docker são independentes das contas dos provedores.

```sh
supabase start
npm run test:db
supabase db lint --local --schema sgi --fail-on warning
supabase db advisors --local --level warn
```

As suítes SQL criam os cenários em transações com `ROLLBACK`. Em um emulador anterior à configuração de Storage, confira os buckets existentes e rode `supabase seed buckets --local` antes de `npm run test:db`. Para repetir migrations desde o início, use `supabase db reset --local` **somente se os dados desse banco local forem descartáveis**.

Para testar também o runtime, gere uma chave local com `openssl rand -hex 32` e preencha `SGI_REPORT_PROBE_KEY` em `.env.local`. Mantenha `SGI_ENV=local`. Em um primeiro terminal, forneça às funções apenas essas duas variáveis.

```sh
(umask 077 && grep -E '^(SGI_ENV|SGI_REPORT_PROBE_KEY)=' .env.local > supabase/functions/.env.probe.local)
supabase functions serve --env-file supabase/functions/.env.probe.local
```

Em outro terminal, no mesmo diretório e contexto Docker, rode `npm run test:local` para uma rodada ou `npm run test:local -- 20` para o ensaio completo. O teste usa o serviço em loopback, cria uma fila e um bucket de nomes aleatórios, verifica os dois arquivos, simula a retomada e limpa os recursos da prova. Confira [método, medidas e limites](./docs/relatorios.md). Encerre o servidor das funções e use `supabase stop --project-id new-sgi` quando terminar.

## Verificar o Supabase de desenvolvimento

O projeto existente **SGI** é o `sgi-dev`. A [verificação de 14/12/2026](./implementation.md#supabase-de-desenvolvimento) registra a configuração e os limites dos testes. Para repetir a conferência da API, execute `npm run check:dev` na raiz. O comando só faz leituras e dispensa o login administrativo da CLI.

Neste checkout, `.env.sgi-dev.local` já contém os dados públicos do projeto. Em um novo checkout, crie esse arquivo com `SGI_ENV=development`, `SGI_DEV_PROJECT_REF`, `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` obtidos no painel do projeto. Mantenha o arquivo fora do Git. O Next.js continua usando `.env.local` para o emulador.

O comando confere a referência da CLI quando houver vínculo. Verifica o login por e-mail com confirmação e a desativação do cadastro público, do acesso anônimo e do telefone. Exige que a Data API recuse os oito schemas internos com HTTP 406 e `PGRST106`. Uma tabela ausente ou uma chave inválida não comprovam esse bloqueio. Na Preview, o mesmo teste usa as variáveis do ambiente protegido `sgi-dev`.

## Estrutura e ferramentas

| Caminho | Conteúdo |
| --- | --- |
| `app/`, `components/` e `lib/` | Aplicação, componentes, tema, amostra de teste e fábrica de acesso privado por sessão |
| `supabase/migrations/` e `supabase/tests/` | Schema privado, extensões, verificação de RLS, atomicidade e fila |
| `supabase/functions/` | Geradores PDF e XLSX, testes e ensaios em Deno |
| `tests/` e `scripts/` | Testes web e verificadores da integração local e da promoção |
| `.agents/skills/` e `.codex/agents/` | Skills e papéis de leitura do Codex |
| `.cursor/skills/`, `.cursor/rules/` e `.cursor/commands/` | Ferramentas equivalentes do Cursor |

O ponto de partida para qualquer agente é [AGENTS.md](./AGENTS.md). Outra ferramenta pode consumir esse núcleo e ter adaptadores próprios. Preserve as cópias já usadas pelas demais ferramentas. O [roteiro original](./init-project.mdc) só deve ser iniciado por solicitação explícita. Para desenvolvimento comum, siga o [plano vigente](./implementation.md).
