# Architecture Decisions

> This file logs all significant architecture decisions made during the project.
> Each decision follows the ADR (Architecture Decision Record) format.
> New decisions are appended at the bottom.

---

<!--
  Template for new decisions:

  ### ADR-XXX: [Short title]
  **Date:** YYYY-MM-DD
  **Status:** Proposed | Accepted | Deprecated | Superseded by ADR-XXX
  **Context:** What is the issue we're facing?
  **Decision:** What did we decide?
  **Consequences:** What are the trade-offs?
-->

### ADR-001: Use lowcode-starter as project foundation
**Date:** 2026-08-31
**Status:** Accepted
**Context:** Need a standardized way to bootstrap new projects with AI-assisted development best practices.
**Decision:** Use the lowcode-starter kit with pre-configured rules, skills, and agents for Cursor and Claude Code.
**Consequences:** Consistent developer experience across projects. Rules enforce quality gate, security, and transparency from day one.

---

<a name="sgi-04"></a>

## SGI v1 · Revisão documental 0.4

Marconi Vital aprovou as [19 decisões complementares](./docs/specs/SPEC_INDEX.md#decisoes) em 13/12/2026. Os registros abaixo agrupam os efeitos de arquitetura. O status indica a aprovação da decisão. A contratação, a configuração dos ambientes e a migração seguem os marcos do [TRD § 17.1](./docs/TRD.md#sgi-17-1).

### ADR-002 · Ambientes, planos e domínio

**2026-12-13 · Accepted · Decisões 4, 18**

**Contexto**

Os serviços têm cotas e recursos diferentes entre desenvolvimento, piloto e produção.

**Decisão**

Manter Vercel, Supabase e Brevo nos planos gratuitos durante o desenvolvimento, respeitada a elegibilidade. Usar execução local se necessário. Somente no início dos testes com usuários reais contratar Vercel Pro, Supabase Pro com PITR e Brevo transacional pago. Priorizar São Paulo. Configurar domínio próprio e DNS apenas na preparação para produção.

**Consequências**

Isolar credenciais, dados e destinos. Usar endereços de teste até a produção. Demonstrar cotas, região, recuperação e desempenho no plano efetivo. Marconi Vital escolhe o nome e controla os acessos ao DNS.

TRD · [§ 2.3](./docs/TRD.md#sgi-2-3) · [§ 3.2](./docs/TRD.md#sgi-3-2) · [§ 14.1](./docs/TRD.md#sgi-14-1)

### ADR-003 · Referências iniciais por empresa

**2026-12-13 · Accepted · Decisões 6, 7**

**Contexto**

O Admin precisa cadastrar pessoas sem RH. O setor Financeiro determina parte da elegibilidade dos relatórios. O tipo do veículo e a modalidade de propriedade são independentes.

**Decisão**

Provisionar sete setores, incluindo Almoxarifado e sem Comercial por padrão. Permitir ao Admin criar e desativar setores e proteger o identificador do Financeiro. Criar nove tipos e sete modalidades personalizáveis por empresa. Aceitar todas as combinações entre opções ativas.

**Consequências**

Manter a carga idempotente, sem permissões implícitas. Preservar histórico e validar as 63 combinações iniciais e futuras adições. Conciliar o acervo da AGF somente na fase de migração.

TRD · [§ 5.3](./docs/TRD.md#sgi-5-3) · [§ 8.0](./docs/TRD.md#sgi-8-0) · [§ 8.4](./docs/TRD.md#sgi-8-4) · [§ 8.6](./docs/TRD.md#sgi-8-6)

### ADR-004 · Identidade, sessão e verificação corporativa

**2026-12-13 · Accepted · Decisões 5, 10**

**Contexto**

A verificação do login e a autorização de entrega ao Financeiro têm finalidades diferentes.

**Decisão**

Preservar o mínimo de 8 caracteres com letra e número e os controles já aprovados, sem bloqueio adicional por lista de senhas vazadas. Exigir OTP por e-mail de Admin e Superadmin. Para o destino corporativo, o próprio titular elegível e autenticado solicita um OTP separado de 6 dígitos para o endereço atual.

**Consequências**

Aplicar no servidor os limites de sessão e de código. Manter registrado o risco residual. Verificar cada pessoa e revisão de endereço, mesmo em caixa compartilhada restrita. Uma troca invalida desafios e acessos anteriores, sem conceder conta, sessão ou permissões. Reavaliar apenas entregas devidas.

TRD · [§ 7.5](./docs/TRD.md#sgi-7-5) · [§ 7.6](./docs/TRD.md#sgi-7-6) · [§ 11.2](./docs/TRD.md#sgi-11-2)

### ADR-005 · Retenção, inspeção e capacidade

**2026-12-13 · Accepted · Decisões 3, 8, 15**

**Contexto**

Registros de negócio, auditoria, arquivos transitórios e telemetria têm finalidades e prazos diferentes.

**Decisão**

Adotar a política central da § 4.8, incluindo erros por 90 dias, acessos por 6 meses conforme incidência legal, temporários sem vínculo por 24 h, CSV bruto por 90 dias após conciliação e cópias independentes por 30 dias. Manter os novos anexos privados durante a validação de conteúdo e antes do vínculo. Em 21/12/2026, Marconi Vital retirou a exigência de antivírus. A conferência de tamanho, formato e integridade passa a ocorrer inteiramente no SGI. Otimizar somente prévias necessárias.

**Consequências**

Preservar originais e auditoria pelo prazo de cada registro. Validar condições legais, fiscais e contratuais, locais, exceções e descarte antes de dados reais. Alertar o Superadmin no painel a 70%, no painel e por e-mail a 85% e 95%, sem cota comercial ou bloqueio automático por empresa.

TRD · [§ 4.8](./docs/TRD.md#sgi-4-8) · [§ 12.1](./docs/TRD.md#sgi-12-1) · [§ 12.2](./docs/TRD.md#sgi-12-2)

### ADR-006 · Entrega transacional e lembretes

**2026-12-13 · Accepted · Decisões 11, 12, 14, 16**

**Contexto**

O par de arquivos precisa permanecer íntegro e protegido quando a rota de e-mail não comportar os anexos. As cotas e os remetentes dependem do plano do Brevo.

**Decisão**

Usar um remetente verificado comum no gratuito. Separar `acesso@`, `notificacoes@` e `relatorios@` somente no pago. Ensaiar 3,5 MB por anexo e 18 MB para o MIME completo. Se o excesso persistir após compactação sem perdas, entregar link autenticado ao par por 7 dias (168 h) desde a emissão. Revalidar a cada acesso.

**Consequências**

Homologar o transporte e conciliar aceite incerto antes de repetir. Às 08h de São Paulo, todos os dias após o mês da saída, enviar um resumo por empresa, competência e avaliador financeiro autorizado enquanto houver decisões pendentes. Não enviar relatórios a colaboradores sem acesso ao SGI.

TRD · [§ 9.2](./docs/TRD.md#sgi-9-2) · [§ 11.2](./docs/TRD.md#sgi-11-2) · [§ 12.3](./docs/TRD.md#sgi-12-3)

### ADR-007 · Referência web da v1

**2026-12-13 · Accepted · Decisão 9**

**Contexto**

A implementação deve preservar a identidade visual e os comportamentos acessíveis já documentados.

**Decisão**

Adotar a Biblioteca SGI 0.3 como referência aprovada, com Tailwind CSS, shadcn/ui, 67 tokens e famílias DM Sans e IBM Plex Mono locais.

**Consequências**

Conferir componentes e contrastes no navegador. Verificar foco, teclado, toque, leitor de tela e responsividade. Documentar eventuais ajustes técnicos de acessibilidade sem alterar a referência aprovada por efeito da revisão documental.

TRD · [§ 18.0](./docs/TRD.md#sgi-18-0) · [§ 18.1](./docs/TRD.md#sgi-18-1) · [§ 18.11](./docs/TRD.md#sgi-18-11)

### ADR-008 · Recuperação e monitoramento

**2026-12-13 · Accepted · Decisões 13, 17**

**Contexto**

Restaurar o banco não recompõe, por si só, o conteúdo dos objetos privados.

**Decisão**

Banco com RTO de 4 h e RPO de 15 min. Arquivos com RTO de 8 h e RPO de 24 h. Copiar diariamente bytes e manifesto de forma independente e criptografada, com janela móvel inicial de 30 dias. Monitorar com Sentry, Better Stack, Vercel, Supabase e Brevo.

**Consequências**

Validar contingência regional, restaurar em isolamento antes da liberação e trimestralmente. Alertar Marconi Vital por indisponibilidade, divergência financeira, cópia com mais de 24 h, espera elegível acima de 15 min ou HTTP 5xx acima de 1% por 5 minutos. Remover dados pessoais e segredos da telemetria.

TRD · [§ 10.3](./docs/TRD.md#sgi-10-3) · [§ 10.4](./docs/TRD.md#sgi-10-4) · [§ 14.2](./docs/TRD.md#sgi-14-2)

### ADR-009 · Formato do fornecedor e migração futura

**2026-12-13 · Accepted · Decisões 1, 2, 19**

**Contexto**

O formato real do CSV ainda não está disponível e o acervo do Bubble só será capturado no futuro.

**Decisão**

Usar a amostra real anonimizada da AGF quando existir, com cabeçalho e ao menos duas linhas, para validar o leitor e a comparação entre arquivos. Preparar exportações, acessos, manifesto e guia na futura fase de migração. Conciliar 100% dos registros, vínculos, valores e arquivos em uma empresa, preservando matriz, filiais e histórico.

**Consequências**

Ensaiar com dados sintéticos até o marco correspondente. Na migração, medir dois ensaios integrais e uma reversão e provar repetição sem duplicação. Fora do expediente, reservar a soma do ensaio mais lento e da reversão acrescida de 30%. Exigir autorização expressa de Marconi Vital, sem escritas simultâneas. Após a virada, manter o Bubble somente para leitura.

TRD · [§ 8.3](./docs/TRD.md#sgi-8-3) · [§ 8.5](./docs/TRD.md#sgi-8-5) · [§ 14.3](./docs/TRD.md#sgi-14-3)

---

<a name="fundacao-sgi"></a>

## SGI · Fundação aprovada em 14/12/2026

As decisões seguintes complementam a revisão 0.4. Têm precedência nos temas de ferramentas, ambientes, processamento e promoção. A aprovação da arquitetura permite preparar a base local. Contratações, publicação e migração de dados continuam nos marcos já definidos.

### ADR-010 · Núcleo comum para ferramentas de desenvolvimento

**2026-12-14 · Aceita · Atualiza a seleção de ferramentas da ADR-001**

O produto se chama **SGI**. A v1 substitui a aplicação da AGF no Bubble. A expansão para outros setores prevê gestão completa de projetos e de RH, almoxarifado e um chatbot integrado para apoiar as equipes no trabalho diário. A arquitetura modular mantém essas extensões fora da entrega inicial.

Codex e Cursor compartilham [AGENTS.md](./AGENTS.md), [PRD](./docs/PRD.md), [TRD](./docs/TRD.md), [SPECs](./docs/specs/SPEC_INDEX.md) e [plano de implementação](./implementation.md). Cada ferramenta usa seus próprios diretórios para as skills e os perfis de arquitetura, segurança e revisão. A integração de outra ferramenta deve apontar para esse núcleo e acrescentar apenas a configuração que ela exigir. Preservar a entrada canônica de inicialização.

### ADR-011 · Desenvolvimento, piloto e produção

**2026-12-14 · Aceita · Complementa a ADR-002**

Manter dois projetos Supabase independentes ao longo do ciclo do SGI. Nesta fase, usar apenas `sgi-dev` na nuvem. Reservar `sgi-prod` para a preparação da publicação. O emulador local é descartável. O piloto é uma fase de `sgi-dev`, com acesso restrito, suspensão de testes destrutivos e plano pago autorizado antes dos primeiros dados reais. Separar Auth, banco, Storage, segredos, filas, agendamentos, destinos e recuperação por projeto.

Priorizar São Paulo. Antecipar apenas verificações permitidas pelos planos gratuitos. Rodar localmente o que a elegibilidade ou as cotas não permitirem. A falta de Preview mantém a promoção pendente. Revalidar os recursos contratados com usuários reais conforme o [TRD § 2.3](./docs/TRD.md#sgi-2-3).

### ADR-012 · Uma validação local e outra após a integração

**2026-12-14 · Aceita**

Toda alteração parte de `develop`. Na branch curta, executar as verificações locais do fluxo. Após revisão e merge, o [GitHub Actions](./.github/workflows/ci.yml) repete os testes e procura a [Preview da Vercel](./vercel.json) do SHA integrado, associada ao projeto de desenvolvimento. Na fundação, o teste hospedado verifica o destino, a configuração de cadastro, a interface e os downloads sintéticos. Expandir o conjunto de cenários a cada módulo.

Para um PR destinado a `main`, a origem precisa ser a `develop` do mesmo repositório. Exigir a execução bem-sucedida da Preview daquele SHA e a mesma árvore de arquivos na integração. Configurar proteções remotas conforme o guia local `your-turn.md`. Documentar os critérios funcionais e a autorização de Marconi Vital. A publicação de produção é manual. Uma nova alteração exige repetir o ciclo.

### ADR-013 · Processamento assíncrono com Supabase Edge Functions

**2026-12-14 · Aceita · Complementa a ADR-006**

A previsão inicial é de até 80 usuários no plano pago. O volume e a complexidade de cada tarefa determinam o custo e a duração. A web usa Next.js em Node.js 24. A geração de relatórios, o envio de e-mails do SGI e a coordenação de notificações ficam exclusivamente em Edge Functions em Deno.

1. PostgreSQL valida o escopo, a revisão e a idempotência e registra negócio, auditoria e outbox na mesma transação. Após o commit, publicar identificadores em Supabase Queues. Cron recupera pendências e aciona lembretes com autenticação própria. Evitar operações de rede dentro da transação.
2. Gerar PDF e XLSX separadamente sobre a mesma versão congelada. Persistir o par íntegro no Storage privado e reutilizá-lo por versão. Reservar cada trabalho por prazo limitado. Retomar apenas o formato pendente.
3. Antes de entregar, conferir empresa, conta, setor, direito vigente e revisão do endereço corporativo. Enviar o par em uma única mensagem pela [API transacional da Brevo](https://developers.brevo.com/reference/send-transac-email). Tratar aceite, entrega e leitura como eventos distintos e reconciliar respostas incertas antes de repetir. Aplicar os limites e o link autenticado da ADR-006.
4. Reservar a [conexão SMTP](https://supabase.com/docs/guides/auth/auth-smtp) para mensagens nativas do Supabase Auth. Pela decisão de 20/12/2026, todos os códigos de primeiro acesso, recuperação e login administrativo usam essa mesma conexão. O SGI revalida a finalidade, o vínculo e a sessão original da senha. A prova local usa a caixa do emulador.

### ADR-014 · Evidência de desempenho e critério de saída

**2026-12-14 · Aceita · Validação hospedada pendente**

Medir com 100, 500, 1.000, 5.000 e 10.000 linhas. Verificar centavos, repetição, concorrência, falha parcial, retomada e proteção dos objetos. Manter os [resultados locais](./docs/relatorios.md) separados da medição da confirmação à disponibilidade do par. A meta desta última é p95 de até 120 s com 10.000 linhas. Repetir na nuvem com 100 usuários simultâneos, duas empresas e o conjunto de carga previsto no [PRD § 7](./docs/PRD.md#prd-7).

Validar CPU acumulada por worker, memória, tempo de parede e limites de requisição no runtime efetivo. Se houver estouro, primeiro reduzir cópias e testar geração incremental sobre a mesma versão. Registrar o limite, o impacto e uma alternativa para decisão expressa antes de trocar a arquitetura.
