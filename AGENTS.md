# SGI — Instruções para agentes

## Project initialization

In Codex, use `$init-project` after opening this checkout, or send `Run init-project.mdc in Codex.` If the user explicitly asks to run `/init-project` in a chat that passes that text through, handle it the same way. Read root `init-project.mdc` in full and follow its guided discovery and confirmation steps. Do not start the wizard merely because this file is loaded. The wizard's no-write discovery takes precedence over the quality checklist until there is a confirmed scaffold.

**Current Stage: Stage 0 — Foundation** · [Plano e pendências](./implementation.md) · [Guia local](./README.md) · Configuração manual no arquivo local `your-turn.md`

## Contexto

O SGI substitui o aplicativo da AGF no Bubble. A v1 atende matriz e filiais de empresas independentes em uma aplicação web responsiva. Abrange logística, frota, manutenção, colaboradores, verbas individuais e rateio de custos por projeto. A expansão planejada inclui gestão completa de projetos e RH, almoxarifado e chatbot com IA. Não antecipar esses módulos.

O [PRD](./docs/PRD.md) fixa as regras de produto. O [TRD](./docs/TRD.md) detalha contratos, segurança e a Biblioteca SGI 0.3. Partir do [índice](./docs/specs/SPEC_INDEX.md#fluxos) e da SPEC do fluxo, incluindo negações, dependências e evidências de aceite. Consultar as [decisões de arquitetura](./architecture-decisions.md#fundacao-sgi) e respeitar a decisão mais recente de Marconi Vital. Mudanças funcionais exigem alinhar requisitos, contratos, cenários e testes. Não sobrescrever os documentos com modelos nem tratar um caso descrito como aprovado em teste.

## Padrões compartilhados

Antes de planejar ou implementar qualquer mudança visual, leia e aplique a [skill de responsividade do New SGI](./.agents/skills/new-sgi-responsive-ui/SKILL.md). Antes de concluir, registre o que foi validado no desktop e no mobile.

- Comunicação, textos da aplicação, documentação e comentários em pt-BR. Escrever identificadores, tabelas, rotas, branches e commits em inglês. Valores em reais, distâncias em km e datas de negócio em `America/Sao_Paulo`.
- Web em Next.js 16 App Router e React com TypeScript estrito, sem `any`. Preferir interfaces para objetos, tipos para uniões e interseções. Server Components por padrão. Marcar apenas interações com `'use client'`.
- Nunca criar `middleware.ts`. Verificar o acesso no servidor por requisição. Usar a convenção de Proxy se necessária, Route Handlers leves em `/api/v1` e rewrites de origem controlada. Nenhum proxy substitui a autorização da ação.
- Validar entradas, respostas externas e ambiente com Zod. Tratar erros assíncronos em seus limites. Registrar contexto técnico mínimo e mensagem segura ao usuário. Não enviar stack traces, dados pessoais, identificadores sensíveis, documentos, cookies, OTP ou tokens à telemetria.
- Tailwind CSS e shadcn/ui com os 67 tokens e oito estilos da [§ 18](./docs/TRD.md#sgi-18). Carregar DM Sans e IBM Plex Mono localmente. Verificar teclado, foco, contraste, leitor de tela, movimento reduzido e alvos de 44 px. Testar em 390 × 844, 1.360 × 900 e nos limites de 768 e 1.200 px.
- Node.js 24 fica com a aplicação web e as ferramentas de desenvolvimento. No Supabase, usar PostgreSQL, Auth, Storage privado, Queues e Cron. **Somente Edge Functions em Deno** para coordenar notificações, enviar e-mails do SGI pela API HTTPS da Brevo e gerar PDF/XLSX. Não criar workers Node.js para esses fluxos. SMTP da Brevo é exclusivo do Supabase Auth.
- Processar cada formato em tarefa independente a partir da mesma versão congelada. Guardar o par íntegro uma vez e reutilizá-lo. Registrar negócio, auditoria e outbox na mesma transação. Enfileirar IDs, recuperar pendências e limitar tentativas. Não manter transação aberta durante chamadas externas. Conciliar aceite incerto antes de repetir.
- Vercel Preview da `develop` com `sgi-dev`. `sgi-prod` independente somente na preparação para publicar. Não criar outro projeto Supabase para homologação. No piloto, isolar o uso de `sgi-dev` e cessar ensaios destrutivos. Planos gratuitos elegíveis no desenvolvimento e pagos somente no piloto autorizado. Observar erros no Sentry e disponibilidade no Better Stack nos ambientes configurados.

## Segurança e isolamento

1. A empresa é o tenant. Derivar `org_id` da sessão autorizada, nunca de uma entrada interna do cliente. Revalidar subject, sessão do provedor, conta verificada e ativa, geração da empresa, módulos, permissão, unidade e vínculo antes de ler, gravar ou devolver um replay. Repetir antes de cada entrega com o contexto persistido do job.
2. Usar `@supabase/ssr` no servidor com armazenamento privado por sessão. Manter tokens fora do navegador. Cookie do SGI opaco, seguro e HttpOnly. Confirmar a identidade no provedor. Não confiar em metadados editáveis nem somente em `getSession()`. Restringir `@supabase/supabase-js` a contextos compatíveis com o contrato de sessão.
3. Manter tabelas operacionais em schema privado com RLS, grants mínimos, `USING` e `WITH CHECK` para mutações. Chaves estrangeiras compostas incluem `org_id`. Preferir segurança do invocador. Bloquear execução pública por padrão. Não usar chave privilegiada no caminho interativo.
4. Testar IDOR, origem e CSRF, XSS, injeção, caminhos de arquivos, tenant divergente, revogação e replay. Proteger APIs e SSE, limitar endpoints pré-sessão e autenticar tarefas internas. Só renderizar conteúdo seguro. Liberar anexos após a validação interna do formato, tamanho e integridade e o vínculo autorizado. Dados privados usam `private, no-store`.
5. Não versionar segredos. Usar `.env.local` no desenvolvimento e segredos próprios de cada serviço na nuvem. Conferir conta e projeto antes de qualquer operação externa. Em projetos da LowCode Agency, usar as contas de plugins de marconi@lowcode.agency. Nunca trocar credenciais globais para trabalhar no SGI.

## Regras de negócio

- **RN01, RN11–RN13** · Um colaborador pode não ter conta. Uma identidade pode entrar em várias empresas com sessões separadas. Somente Admin cria usuários após o provisionamento. RH mantém colaboradores. Ativação de módulo não concede acesso. O Superadmin atua apenas em F06. Suspender encerra sessões, reativar exige novo login. Nunca excluir empresas.
- **RN02–RN05** · O solicitante vê seus pedidos. Passageiro não ganha acesso. Só o destinatário confirma recebimento. A matriz decide a logística. O Financeiro decide por pessoa, autoriza complementos e registra uso real inclusive zero. Devolução externa não reduz novamente o custo.
- **RN05–RN07, RN10, RN14** · A filial altera manutenção da própria frota. Preventiva vence no primeiro limite, mês de 30 dias. Apenas leitura manual autorizada altera hodômetro. Auditar mutações, excluir logicamente com motivo e permissão própria e preservar avisos devidos durante vacância.
- **RN08** · Calcular em centavos inteiros. Conciliar por fonte e projeto, preservando a versão anterior em revisões, inclusive sobreposições. Consulta, decisão e entrega são direitos distintos. Revalidar setor financeiro, conta e destino corporativo verificado em cada envio. Link autenticado de 168 h só por excesso de tamanho persistente.
- **RN09** · Migrar no futuro para uma só empresa com vínculos, arquivos e relatórios originais. Preservar pendências. Exigir conciliação integral, dois ensaios, reversão medida e autorização específica. Não executar migração na inicialização.

## Modelo de dados

Consultar [TRD § 4](./docs/TRD.md#sgi-4) e conferir as migrations efetivas em `supabase/migrations` antes de programar. O alvo inclui os seguintes grupos.

| Área | Entidades principais |
| --- | --- |
| Empresa e acesso | `companies`, `units`, `departments`, `employees`, `identities`, `accounts`, `sessions`, `auth_challenges`, `platform_principals` |
| Autorização | `capabilities`, `activations`, `permissions`, `groups`, `memberships`, `grants`, `authority_assignments` |
| Cadastros e frota | `clients`, `projects`, `municipalities`, `vehicles`, `vehicle_projects`, `meter_entries`, `preventive_plans`, `services` |
| Logística e finanças | `requests`, `participants`, `transport_assignments`, `usage_entries`, `shipments`, `protocols`, `allowances`, `allowance_supplements`, `allowance_settlements` |
| Rateio | `fuel_imports`, `fuel_rows`, `fills`, `previews`, `reports`, `report_versions`, `allocation_lines`, `report_revision_requirements` |
| Evidências | `files`, `notifications`, `deliveries`, `report_delivery_access`, `audit_events`, `command_receipts`, `migration_runs`, `migration_links` |

## Qualidade obrigatória

Planejar, implementar e verificar. Toda função, componente ou rota nova tem teste. Rodar `npm run lint`, `npx tsc --noEmit`, `npm run test`, `npm run test:edge`, `npm run format:check`, `npm run build` e `npm run test:e2e`. Corrigir falhas antes de declarar conclusão. Cobertura de ramos de domínio ≥ 85%. Conferir também SQL/RLS em Supabase isolado e `npm run reports:bench` quando afetados. Diferenciar execução em banco embarcado, Supabase local e serviço hospedado. Informar limites e pendências reais.

Usar branches curtas de `develop` e Conventional Commits atômicos em inglês. Testar localmente antes do PR. Após merge em `develop`, validar em nuvem o SHA integrado. Somente esse código pode seguir por PR para `main`. Exigir autorização explícita de Marconi Vital para produção. Nunca promover, fazer push ou misturar alterações de terceiros sem autorização. Ao encerrar, informar verificações, regras, skills e agentes usados.

Codex usa estas instruções, `.agents/skills` e `.codex/agents`. Cursor usa este núcleo, `.cursor/rules` e `.cursor/skills`. Para acrescentar outra ferramenta, referenciar este documento e mapear apenas suas convenções específicas. Preservar o roteiro e todas as cópias de skills das ferramentas selecionadas.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
