# Módulos contratados

No detalhe da empresa, o Superadmin abre **Módulos contratados**. Rateio e Gestão de Solicitações de Logística aparecem primeiro. **Outros módulos e seções** expande as demais opções. A tela mostra as dependências da seleção antes da confirmação. Cancelar descarta o rascunho. O cadastro de empresa vazia, o primeiro acesso e as concessões internas têm ciclos próprios. [SPEC 04](./specs/SPEC_04_Modulos.md)

## Contrato de plataforma

`GET /api/v1/platform/companies/{id}/modules` devolve o identificador e a revisão da empresa, os códigos ativos e o catálogo com rótulos, nível, pai e dependências. `PUT` no mesmo caminho aceita o conjunto final explícito em `{capability_codes,revision}`. A mutação exige a sessão global verificada, origem e host válidos, `x-sgi-context` e uma `Idempotency-Key` por intenção. O sucesso devolve identificador, revisão e códigos persistidos.

| Situação | Resultado |
| --- | --- |
| Revisão anterior à atual | `409 STALE_REVISION`. Recarregar cadastro e módulos, rever as diferenças e confirmar novamente. |
| Mesmo comando retransmitido | Revalidar acesso e recuperar o recibo. Outra intenção com a mesma chave recebe `409 IDEMPOTENCY_CONFLICT`. |
| Conjunto sem pré-requisito | `409 DEPENDENCY_REQUIRED`, com os códigos do dependente e do requisito. |
| Retirada impediria concluir uma obrigação | `409 WORK_PENDING`, com a função e a categoria do impedimento. |
| Fonte necessária ausente ou incompatível | `503 DEPENDENCY_UNAVAILABLE` com `error.reason = obligations_unavailable` quando o banco recusa a retirada. A tela mantém o rascunho, identifica a configuração vigente e permite cancelar ou recarregar. |

`sgi.set_platform_modules` bloqueia a empresa, valida a revisão, escreve as diferenças e registra auditoria e recibo na mesma transação. A desativação conserva os registros históricos. A revisão pertence ao agregado da SPEC 03, portanto uma edição concorrente do cadastro também exige reconfirmação. [Migration](../supabase/migrations/20261220193203_platform_modules.sql) · [Schemas HTTP](../lib/platform/contracts.ts)

## Contrato para os produtores

Cada produtor fornece ao banco uma projeção privada dos `org_id` que têm obrigação em aberto. O comando F06 verifica sua existência para a empresa da operação. A resposta externa limita-se à capacidade e à categoria. Para abrir ou reabrir uma obrigação, o escritor chama `sgi.require_session_capability(provider,actor,capability_code)` na mesma transação e antes da escrita. O retorno identifica a empresa derivada da sessão. O bloqueio compartilhado serializa a operação com a retirada do módulo. O consumidor ainda precisa autorizar a ação, a unidade e o vínculo.

| Função perdida | Projeção privada em `sgi` | Semântica do produtor |
| --- | --- | --- |
| Logística | `module_open_requests` | SPEC 12. Pedido em avaliação ou devolvido ao solicitante. |
| Logística | `module_open_trips` | SPEC 13. Viagem aprovada a cumprir ou em curso. Considerar o fim efetivo até o fim do dia em São Paulo e o término explícito quando faltar previsão. |
| Logística | `module_open_receipts` | SPEC 14. Envio aprovado cujo protocolo ainda aguarda o destinatário. |
| Controle de Gastos de Logística | `module_open_decisions` | SPEC 15. Decisão individual encaminhada ao Financeiro e ainda pendente. |
| Controle de Gastos de Logística | `module_open_settlements` | SPEC 16. Prestação obrigatória sem uso vigente válido. Uso registrado de zero satisfaz a obrigação. Uma sobra externa isolada permite retirar a função. |
| Rateio | `module_open_revisions` | SPEC 24. Revisão financeira obrigatória de um relatório do SGI ainda sem versão que a resolva. |

Enquanto faltarem essas projeções, retiradas que precisem consultá-las ficam indisponíveis. Uma inclusão pura e uma retirada sem relação com essas obrigações continuam possíveis. As projeções sintéticas pertencem aos testes isolados. Cada SPEC produtora deve instalar sua projeção com o fluxo operacional correspondente.

Na SPEC 05, RH precisa de `employee_directory` e de `employee.read` ou `employee.write` para a ação. O Admin vigente exerce o bloco protegido de colaboradores e setores também com RH desligado. O setor Financeiro, suas referências, os setores personalizados e as opções veiculares sobrevivem às reativações.

## Evidências locais

| Critério | Verificação realizada | Integração operacional futura |
| --- | --- | --- |
| A31 e A32 | Três empresas com módulos independentes. Em empresa vazia, Manutenção ativa Registro Veicular. Retirada isolada do pré-requisito recusada. | Cadastro de colaborador, veículo, documentos e serviço pelas telas das SPECS 05, 09, 11 e 19. |
| A33 | Logística com e sem Rateio, omissão de cada requisito, preservação de outra empresa e rollback em falha no último registro da transação. | Pedido só de materiais ou sem verba pela SPEC 12. |
| A34 e A35 | Fixture de passageiro sem conta e concessões distintas a solicitante, Gestor e Financeiro. Verificação de sessão real do Admin e preservação dos setores, identificadores, opções e inativos. | Jornadas reais de criação do pedido, atribuição, decisão e manutenção dos cadastros. |
| A60 | Trio mínimo de Rateio, seis categorias impeditivas, fonte indisponível, uso zero e sobra externa isolada de R$ 15 sobre R$ 100 autorizados e R$ 85 utilizados. | Primeira competência e prévia só com combustível nas SPECS 21–23. Revisão operacional na SPEC 24. |

`npm run test:db` executa os testes de rollback no PostgreSQL local e cria um banco descartável para o ensaio com dois escritores. Foram observadas as duas ordens de commit entre contratação e abertura do pedido. No navegador, `npm run test:auth:local -- --modules` exercita a SPEC 04 com login global e OTP no Mailpit. O percurso completo com `--platform` também a inclui. Preparar o emulador, os destinatários de ensaio e as Functions locais conforme o [runbook F06](./empresas.md). [Suíte SQL](../supabase/tests/platform_modules.sql) · [Concorrência](../supabase/tests/concurrency/platform_modules.sql) · [Percurso autenticado](../scripts/platform-modules-check.ts)

O Chromium percorreu 390, 767, 768, 1.024, 1.199, 1.200 e 1.360 px. Nas dimensões de referência, o ensaio verificou acessibilidade com axe e gravou capturas do estado correspondente. O expansível autorizado aumenta a altura do cartão de seleção. O cabeçalho usa o papel da sessão. Com movimento reduzido e toque emulado a 390 × 844, o ensaio abriu o expansível, selecionou RH, cancelou por teclado e verificou o retorno do foco à opção. A verificação também cobre alvos de toque, cursor no desktop e largura da página. A locução por leitor de tela e o toque em aparelho físico permanecem sem evidência manual.

| Estado | Chromium | Figma |
| --- | --- | --- |
| Módulos contratados | [Desktop](./evidencias/modulos/modulos-contratados-1360.png) · [Celular](./evidencias/modulos/modulos-contratados-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-10570) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-14627) |
| Incluir Logística | [Desktop](./evidencias/modulos/modulos-incluir-logistica-1360.png) · [Celular](./evidencias/modulos/modulos-incluir-logistica-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-10616) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-14670) |
| Ativar Logística sem Rateio | [Desktop](./evidencias/modulos/modulos-ativar-logistica-1360.png) · [Celular](./evidencias/modulos/modulos-ativar-logistica-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-10684) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-14736) |
| Rateio | [Desktop](./evidencias/modulos/modulos-rateio-1360.png) · [Celular](./evidencias/modulos/modulos-rateio-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-10503) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-14564) |
| Financeiro em uso | [Desktop](./evidencias/modulos/modulos-financeiro-em-uso-1360.png) · [Celular](./evidencias/modulos/modulos-financeiro-em-uso-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-10842) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-14886) |
| Revisão desatualizada | [Desktop](./evidencias/modulos/modulos-conflito-1360.png) · [Celular](./evidencias/modulos/modulos-conflito-390.png) | Sem quadro específico identificado. |
| Configuração salva | [Desktop](./evidencias/modulos/modulos-sucesso-1360.png) · [Celular](./evidencias/modulos/modulos-sucesso-390.png) | Sem quadro específico identificado. |

## Desenvolvimento hospedado

Em 20/12/2026, o MCP pessoal aplicou a migration `20261220193203_platform_modules` no projeto SGI de referência `voiwimgnyneiakdcksot`. A CLI global recebeu HTTP 403 ao tentar consultar o histórico e simular o push. O MCP executou o SQL em transação com rollback e confirmou as 15 versões anteriores antes da aplicação definitiva. O histórico final tem 16 versões. O SHA-256 do SQL hospedado coincide com o do arquivo versionado. O emulador foi alinhado à versão registrada pelo serviço e o dry-run local terminou sem pendências.

O catálogo hospedado confirmou seis módulos, duas seções e oito relações, incluindo os vínculos com os pais. Ao aplicar, nenhuma empresa recebeu ativação automática. As três tabelas têm RLS e acesso direto bloqueado. O broker pode executar o comando e não pode gravar diretamente em ativações. Os avisos informativos sobre RLS sem políticas de acesso direto são compatíveis com esse contrato privado.

O front local conectado ao serviço hospedado redirecionou a navegação anônima para o login. A rota de módulos respondeu 401 a GET e PUT sem sessão e 204 a OPTIONS. O e-mail de OTP permanece no fluxo de autenticação existente. A operação de módulos dispensa e-mail, fila, Cron e nova Edge Function.

Em 20/12/2026, o Superadmin de teste entrou com senha e OTP e criou a empresa **Validação SPEC 04** (`F04FC67DE7E`) no `sgi-dev`. A confirmação de Rateio pela tela gravou Rateio, Financeiro e Registro Veicular na revisão 2. Em nova sessão autenticada, o GET devolveu o trio e o PUT do mesmo conjunto respondeu 200, preservando a revisão. A tentativa de retirar Rateio com a revisão anterior recebeu `409 STALE_REVISION`. Repetida na revisão vigente, recebeu `503 DEPENDENCY_UNAVAILABLE` por indisponibilidade da fonte de revisões obrigatórias. O GET final conservou a mesma configuração. A seleção de Rateio continuou marcada ao reabrir e recarregar a página no Chromium. O ensaio usou o front local conectado ao banco hospedado.

### Recuperação

Se o PUT falhar antes do commit, a transação reverte ativações, auditoria e recibo. Em caso de resposta perdida, retransmitir a mesma intenção com a mesma chave. Para desfazer uma alteração já confirmada, ler a revisão atual e submeter o conjunto desejado como nova operação, respeitando dependências e pendências. Para corrigir o schema após aplicação em desenvolvimento, versionar uma migration corretiva e ensaiá-la no emulador antes de aplicá-la ao mesmo projeto.

### Regressão da mensagem de dependência em 20/12/2026

Na branch de correções 03–07, um Superadmin sintético entrou com senha e OTP no Chromium, com Supabase local e Mailpit. O bloqueio de retirada do Financeiro identificou Rateio, Logística e Controle de Gastos e orientou a remover as dependências. As duas capturas mostram essa mensagem. O navegador percorreu 390, 767, 768, 1.024, 1.199, 1.200 e 1.360 px e conferiu a largura da página e os alvos das ações. A auditoria axe passou em 390 × 844 e 1.360 × 900. [Desktop](evidencias/modulos/modulos-financeiro-em-uso-1360.png) · [Celular emulado](evidencias/modulos/modulos-financeiro-em-uso-390.png)

Nessa execução, o PUT de retirada sem fonte operacional respondeu 503 com o motivo esperado. A releitura preservou revisão e códigos. O percurso de conflito e recarga também passou. No último cenário visual do 503, o seletor de alerta incluía o anunciador de navegação do Next.js; o roteiro passou a buscar o alerta dentro de `main`. A verificação de foco e cancelamento nesse cenário passou em teste de componente e aguarda nova execução no navegador. O serviço hospedado exige evidência separada.
