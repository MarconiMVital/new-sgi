# SGI — Sistema de Gestão Integrada

O SGI substitui o aplicativo da AGF no Bubble. Cada empresa constitui um tenant, e matriz e filiais são unidades desse mesmo tenant. Pela administração global, o Superadmin cadastra a empresa, configura sua matriz e seu primeiro Admin, consulta o consumo agregado e suspende ou reativa o acesso. O titular ativa a conta e entra no workspace da empresa com senha e OTP. A v1 prevê logística, frota, manutenção, colaboradores, verbas individuais e rateio por projeto. O rateio já tem uma demonstração com dados sintéticos em `/demo/reports`.

## Arquitetura

| Camada                   | Responsabilidade                                                                                                                                                                                                                                                                               | Código                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Web e API                | Next.js 16 App Router, React 19 e TypeScript estrito sobre Node.js 24. As páginas protegidas resolvem a sessão no servidor. Os Route Handlers em `/api/v1` validam entradas com Zod e exigem a origem exata nas mutações.                                                                      | [Aplicação](./app) · [API](./app/api/v1)                                              |
| Interface                | Componentes em Tailwind CSS 4 e shadcn/ui compartilham 67 tokens e oito estilos tipográficos. DM Sans e IBM Plex Mono são servidas pela aplicação.                                                                                                                                             | [Componentes](./components) · [Tokens](./app/tokens.css)                              |
| Persistência             | PostgreSQL 17 mantém as tabelas operacionais no schema privado `sgi`. Políticas de acesso por linha (RLS), privilégios restritos e chaves estrangeiras compostas por empresa protegem os vínculos entre registros.                                                                             | [Migrations](./supabase/migrations) · [Testes SQL](./supabase/tests)                  |
| Processamento assíncrono | A fila guarda IDs. O Cron aciona `auth-code` para os pedidos de acesso e `platform-notifications` para instruções de primeiro acesso e alertas de armazenamento. No ensaio de rateio, funções Deno independentes geram PDF e XLSX da mesma versão dos dados, com valores em centavos inteiros. | [Edge Functions](./supabase/functions) · [Ensaio de relatórios](./docs/relatorios.md) |

### Identidade e isolamento

Uma identidade do Supabase Auth pode ter vínculos em várias empresas. A sessão do SGI fixa a empresa escolhida no login. A administração da plataforma tem sessão própria, e os acessos administrativos exigem um código adicional por e-mail.

O navegador recebe um cookie opaco `HttpOnly`, `Secure` e `SameSite=Lax`. Os tokens do provedor ficam cifrados no servidor. A cada leitura de sessão, o servidor confirma a identidade e a sessão no provedor e revalida o vínculo no banco. Uma reserva temporária no PostgreSQL serializa o acesso concorrente aos tokens durante a renovação. Suspender a empresa invalida suas sessões. [Implementação](./lib/auth) · [Contratos de autenticação](./docs/autenticacao.md) · [Cadastro global e primeiro Admin](./docs/empresas.md)

## Desenvolvimento local

Use o Node.js indicado em [.nvmrc](./.nvmrc).

```sh
npm ci
npm run dev
```

A aplicação atende em [127.0.0.1:3107](http://127.0.0.1:3107). A demonstração de relatórios funciona sem credenciais. Para testar autenticação com Docker, Supabase CLI e captura de e-mail no Mailpit, siga o [guia do emulador](./docs/autenticacao.md#executar-no-emulador).

### Verificações locais

Use a versão de Deno em [.deno-version](./.deno-version) e instale o Chromium com `npx playwright install --only-shell chromium`.

```sh
npm run format:check
npm run lint
npx tsc --noEmit
npm test
npm run test:edge
npm run build
npm run test:e2e
```

Vitest cobre a aplicação e executa contratos SQL em PGlite. Deno verifica as funções e os arquivos gerados. Playwright exercita o build em desktop e mobile, incluindo navegação por teclado, downloads e acessibilidade com axe. [Suítes web](./tests)

### Testes com Supabase local

Inicie o emulador com `supabase start` e rode `npm run test:db` para verificar as políticas no PostgreSQL em transações com rollback. Para o ensaio de fila e Storage privado, crie `.env.probe.local` com `SGI_ENV=local` e uma `SGI_REPORT_PROBE_KEY` gerada por `openssl rand -hex 32`. Deixe as funções em execução em um terminal e inicie o teste em outro.

```sh
supabase functions serve --env-file .env.probe.local
```

```sh
SGI_PROBE_FILE=.env.probe.local npm run test:local
```

### Verificar o Supabase de desenvolvimento

Em `.env.sgi-dev.local`, defina `SGI_ENV=development`, `SGI_DEV_PROJECT_REF`, `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Rode `npm run check:dev` para conferir as opções de Auth e o bloqueio dos schemas internos pela Data API. O guia de configuração dos serviços fica em `your-turn.md`, arquivo local ignorado pelo Git.

### Proteção das branches

O hook de pré-envio bloqueia pushes diretos para `develop` e `main`. Mudanças entram por pull request em `develop`. A validação em nuvem usa o SHA integrado na Preview da Vercel, ligada ao `sgi-dev`. A promoção para produção exige PR de `develop` para `main` e autorização explícita de Marconi Vital. [Pipeline de CI](./.github/workflows/ci.yml)

[Requisitos de produto](./docs/PRD.md) · [Contratos técnicos](./docs/TRD.md) · [Especificações por fluxo](./docs/specs/SPEC_INDEX.md) · [Decisões de arquitetura](./architecture-decisions.md#fundacao-sgi) · [Plano de implementação](./implementation.md)
