# Contas de acesso e troca de e-mail de login

O Admin entra em **Administração → Usuários** (`/workspace/accounts`) para consultar e manter as contas da empresa. Também pode abrir **Criar conta de acesso** na ficha de um colaborador sem conta. A pessoa pode permanecer cadastrada por tempo indeterminado sem login. O vínculo é feito pela seleção explícita da pessoa. Uma conta inativa continua ocupando o vínculo da pessoa e da identidade naquela empresa. [SPEC 06](../SPEC_06_Contas.md) · [Cadastro do colaborador](colaboradores.md)

## Gestão pelo Admin

As leituras e escritas usam `/api/v1` e respostas `private, no-store`. O servidor deriva a empresa da sessão verificada e confere a autoridade administrativa inclusive em replay. RH e Superadmin recebem recusa. O Admin pode operar com RH desligado. As escritas conferem a origem, o host e o contexto de sessão em `x-sgi-context`. A interface envia uma `Idempotency-Key` UUID por intenção e preserva essa chave na repetição da operação. [Rotas](../lib/accounts/http.ts) · [Schemas das requisições e respostas](../lib/accounts/contracts.ts)

| Operação | Entrada e resultado |
| --- | --- |
| `GET /accounts` e `GET /accounts/{id}` | Busca por `q`, filtros `unit_id` e `group_id`, paginação por `cursor` e `limit`. Lista e detalhe mostram colaborador, unidade, grupos, e-mail de login atual, estado, situação do login, revisão, aviso do Financeiro e resumo mascarado da última troca. |
| `GET /accounts/options` | Unidades da empresa e grupos ativos atribuíveis. A titularidade exclusiva da matriz tem fluxo próprio. |
| `POST /accounts` | Recebe `employee_id`, `email` e `group_ids` opcional. Mantém a resposta de primeiro acesso `202 {"kind":"pending"}`. O worker revalida Admin e grupos e cria, na mesma transação, a conta pendente de verificação, os vínculos escolhidos e a auditoria. O colaborador conclui o primeiro acesso, inclusive quando sua identidade já existe em outra empresa. |
| `GET /accounts/provision-status?employee_id=…` | Permite retomar a tela após sair ou recarregar. Informa `none`, `pending`, `done`, `failed` ou `cancelled`. Quando há conta vinculada, devolve também `account_id`. |
| `PATCH /accounts/{id}` | Recebe `revision` e `login_enabled`. A desativação encerra as sessões daquela conta. A reativação exige novo login e preserva a necessidade de primeiro acesso se a conta ainda aguardava verificação. |
| `POST /accounts/{id}/identity-changes` | Recebe `revision` e `email`. Para uma conta ativa e verificada, retorna 202 com `state`, `target_masked` e `revision` em `data`. O Admin acompanha a troca no detalhe da conta. |

A gravação bloqueia a linha da empresa para proteger o último Admin utilizável, inclusive sob desativações concorrentes. O primeiro Admin ainda pendente de verificação tem proteção própria. Desativar um titular exclusivo revoga essa associação e audita a vacância. Os grupos comuns permanecem vinculados. No Financeiro ativo, a conta ativa, verificada e habilitada para login recebe aviso se nenhum de seus grupos conceder `report.read`. O ajuste das permissões cabe à gestão de grupos da SPEC 07. [Migration de gestão](../supabase/migrations/20261220211633_account_management.sql)

## Confirmação pelo titular

1. O Admin solicita a troca. O banco registra a intenção, a auditoria, o recibo e o trabalho de entrega. A conta admite uma troca pendente. O login anterior continua disponível.
2. A Edge Function Deno `auth-code` revalida o contexto da entrega, obtém o desafio no Supabase Auth e envia a mensagem ao novo endereço pela API HTTPS da Brevo. O link abre `/confirm-login-email` com uma referência opaca no fragmento. Abrir o link apenas exibe o formulário. O titular digita nele o código de seis dígitos recebido no corpo da mensagem.
3. O código vale por dez minutos, com até cinco tentativas. O titular pode pedir novo envio após sessenta segundos quando a entrega anterior tiver sido aceita, respeitando três emissões por conta em uma hora. A nova mensagem substitui o desafio anterior.
4. Se já há senha na identidade de destino, o código válido conclui o vínculo. Se falta a primeira senha, a confirmação abre uma janela de cinco minutos. O servidor exige o cookie privado de configuração e a referência da mesma tentativa ao salvar a senha. O vínculo anterior continua ativo durante essa etapa.
5. A conclusão troca a identidade e grava a auditoria na mesma transação. Todas as sessões da conta alterada são encerradas. O titular entra novamente com o código da empresa e o novo login. As contas e sessões de outras empresas, o colaborador, a autoria, os grupos e o destino corporativo preservam seus vínculos.

O destino corporativo para relatórios possui confirmação própria e revisões de endereço e elegibilidade. Concluir primeiro acesso ou troca de login mantém esses dados. A confirmação corporativa e a entrega do par de arquivos têm aceite nas SPECs 25 e 26. [Migration de identidade](../supabase/migrations/20261220211640_account_identity_changes.sql) · [Envio e conciliação](../supabase/functions/auth-code/change_login.ts) · [Primeiro acesso e recuperação de senha](autenticacao.md)

O formulário do titular envia o identificador opaco em `X-SGI-Attempt` nos três comandos `POST /api/v1/auth/change-login/{verify,resend,password}`. Um grant de primeira senha usa cookie HttpOnly exclusivo desse caminho. O servidor recusa contextos de ativação, recuperação e segundo fator antes de consumir o código. Um reenvio exige que a sessão solicitante do Admin continue válida. Se ela expirar depois da entrega, o titular ainda pode usar o código recebido dentro do prazo.

## Recuperação

| Situação observada | Como retomar |
| --- | --- |
| A requisição administrativa perdeu a resposta | Consultar o provisionamento ou o detalhe e, se necessário, repetir a mesma operação com a chave original. A reutilização da chave com outros dados gera conflito. Uma revisão vencida exige recarregar a conta e conferir o estado antes de uma nova intenção. |
| `pending_verification` ou `pending_password` | O titular usa o e-mail recebido ou conclui a primeira senha no mesmo navegador. O Admin pode sair e voltar ao detalhe sem interromper a tentativa. |
| `expired`, `invalidated` ou `failed` | O login anterior permanece válido. Conferir a situação da conta, da empresa e da entrega. O Admin pode iniciar nova intenção com a revisão vigente e dentro da cota. |
| `conflict` ou destino já ocupado na empresa | Conferir o endereço com o titular e, se necessário, iniciar nova intenção com o destino correto. A resposta da conta não identifica vínculos de outras empresas. |
| O provedor pode ter aceitado a mensagem e a resposta se perdeu | O Cron concilia o envio incerto com os eventos da Brevo pela referência da tentativa, até três consultas. A conciliação persiste a referência de aceite quando encontra evidência. Se o resultado continuar incerto, aguardar expiração e conferir o provedor antes de iniciar outra intenção. |
| Incompatibilidade após publicação | Recolher o uso da versão afetada e ensaiar uma migration corretiva e a versão compatível da função no emulador. Preservar contas, autorias, revisões e recibos. Conferir a versão aplicada no ambiente de desenvolvimento antes de recolocar a Preview em uso. |

## Evidência local

Em 20/12/2026, o ensaio HTTP com Next.js, Supabase Auth, PostgreSQL, Edge Function e Mailpit concluiu duas trocas em A. A primeira definiu a senha da nova identidade. A segunda usou a senha vigente de uma identidade com conta em B. Duas sessões antigas de A perderam acesso após a primeira confirmação. O login anterior recebeu 401 e o novo entrou em A. A sessão original de B criou um colaborador após as duas trocas. O ensaio também verificou código incorreto, replay após uso, conflito de vínculo, expiração local e preservação de autorias, grupos, concessões e destino corporativo. O relatório sanitizado da execução fica em `artifacts/accounts/local-identity.json`. [Roteiro reproduzível](../scripts/account-identity-check.ts)

As suítes PostgreSQL exercitam unicidade, pertinência à empresa, último Admin, recibos, fila, aviso financeiro e isolamento na confirmação. As disputas por uma pessoa, pelo último Admin e por um mesmo destino usam conexões independentes em banco descartável. [Gestão](../supabase/tests/account_management.sql) · [Troca de identidade](../supabase/tests/account_identity_changes.sql) · [Concorrência na gestão](../supabase/tests/concurrency/account_management.sql) · [Concorrência na troca](../supabase/tests/concurrency/account_identity_changes.sql)

O Chromium percorreu os estados administrativos em 390, 767, 768, 1.024, 1.199, 1.200 e 1.360 px com sessão de Admin no emulador. O ensaio mediu foco, alvos de 44 px e largura da página e executou axe. O teste visual do titular usou respostas simuladas de autenticação, verificou que o código digitado continuava no campo ao mudar entre as sete larguras e percorreu a definição de senha até a tela de sucesso. A locução por leitor de tela e a operação em aparelho físico continuam sem verificação manual. [Matriz e capturas desktop e celular](evidencias/contas/README.md)

### Reproduzir no emulador

1. Com Node 24 e Supabase local iniciados, aplique as migrations e rode `npm run test:db`. Prepare os quatro destinatários adicionais e as credenciais locais com `npm run auth:local -- --accounts`. [Preparação do ambiente](autenticacao.md#executar-no-emulador)
2. Em terminais separados, sirva `supabase functions serve --env-file .env.auth-edge.local` e `npm run dev`. O front e o worker devem usar a mesma `SGI_APP_ORIGIN`, por padrão `http://127.0.0.1:3107`.
3. Rode `node scripts/account-identity-check.ts`. A leitura de mensagens ocorre no Mailpit. Em outra rodada, gere destinatários novos pelo passo 1 e recarregue a configuração da função. O relatório contém ambiente, horário e verificações.

## Verificação no desenvolvimento hospedado

Em 20/12/2026, as duas migrations foram aplicadas no projeto pessoal `sgi-dev` e a função `auth-code` foi publicada na versão 10. O histórico remoto anterior tinha 19 versões. O dry-run da CLI contra a cópia desse histórico selecionou as duas migrations. O papel restrito do broker não tinha permissão de leitura do histórico no serviço. O worker usa a URL HTTPS estável da branch para os links emitidos nesse ambiente.

Na Preview estável da `develop` com `sgi-dev`, registrar o SHA integrado em deployment `READY`, a referência de aceite da Brevo e a confirmação funcional com o código e o link recebidos na caixa controlada. A entrega local pelo Mailpit tem seu registro na seção anterior.

O roteiro `node scripts/account-identity-check.ts --preview` usa as rotas da aplicação servida na Preview. Requer duas empresas de ensaio, um Admin de A, um titular com a mesma identidade em A e B, uma identidade de destino existente em B e um endereço novo. Os quatro endereços devem estar sob controle do ensaio e permitidos no ambiente. A conta em B precisa poder cadastrar um colaborador na própria unidade e setor. Prepare `.env.sgi-dev.accounts-fixture.json` em modo `0600` com os campos definidos no roteiro. Para cada etapa, grave a prova recebida em `.env.sgi-dev.accounts-{admin,new,existing}.json`, também em modo `0600`. A etapa administrativa usa o código e as duas trocas usam o link e o código. Mantenha esses arquivos fora do Git. Relatórios e chamados podem conter o horário e o resultado sanitizado. OTP, link do titular, senha, cookie e endereços de teste ficam fora das evidências compartilhadas. [Roteiro e contrato dos arquivos privados](../scripts/account-identity-check.ts)

### Revalidação de entrega na gestão de contas

A Edge `auth-code` autentica a chamada do Cron e publica no schema privado os resumos SHA-256 dos endereços normalizados da sua lista exata `SGI_ALLOWED_RECIPIENTS`. O banco renova a política a cada três minutos, com validade de cinco minutos, mesmo sem trabalhos na fila. Somente o papel do worker pode publicá-la. A autorização do Admin precede a consulta da política. O gateway rejeita um novo destino não autorizado antes da reserva e falha com indisponibilidade quando falta uma lista válida e vigente. O worker revalida a própria lista ao enviar. Recibos anteriores continuam recuperáveis com a chave e o conteúdo originais.

O detalhe com `?view=management` retorna verificação e habilitação independentes, impacto da vacância e andamento da última entrega. A tela relê esse detalhe ao abrir, após uma resposta administrativa e durante uma solicitação pendente. Aceite com referência, mensagem recebida na caixa e confirmação pelo titular são três evidências. O roteiro A56 abre contextos Chromium separados para A e B e verifica o painel, a revogação e a entrega. O operador correlaciona o deployment do alias antes e depois de cada lote, a auditoria e a confirmação corporativa por leitura restrita no ambiente hospedado.


**Pré-condições do ensaio hospedado A56.** Em duas empresas sintéticas ativas, conferir pelo fluxo de gestão que o Admin de A pode operar a conta testada, que o titular tem a mesma identidade verificada nas duas e que a sessão original dele em B pode cadastrar um colaborador na própria unidade. Preparar também uma segunda identidade já verificada em B, com senha, ausente em A, e uma caixa nova sob controle do ensaio. As quatro caixas do roteiro (Admin, titular, destino existente e destino novo) devem ser exatas e autorizadas no worker. A conta do titular em A deve admitir a troca e possuir um vínculo/histórico para comparar. Registrar antes e depois, em leitura restrita, autoria, grupos, revisões e confirmação corporativa.

Na estação de testes salvar `.env.sgi-dev.accounts-fixture.json` fora do Git, com permissão `0600`, usando os campos definidos por `fixtureSchema` em `scripts/account-identity-check.ts`. Preencher `companyA`, `companyB`, o ID da conta de A (`account`), unidade/setor de B (`bUnit`, `bDepartment`), `synthetic: true` e os pares privados de e-mail e senha em `admin`, `shared`, `existing` e `fresh`. Os comprovantes privados para os quatro passos usam os sufixos `admin`, `new`, `existing` e `expired`. A etapa de expiração hospedada aguarda o prazo real do desafio. Legitimar cada destino e obter as credenciais via canal privado antes de iniciar; comunicar ao operador apenas a disponibilidade. Um alias novo pode receber mensagens na mesma caixa e ainda assim exigir autorização exata no ambiente.

Em 20/12/2026, o roteiro local A56 concluiu as duas trocas no Chromium, validade do acesso prévio, revogação limitada a A, ação de cadastro na sessão original de B, conflito, expiração e conferência de autoria e destino no banco local. O Mailpit recebeu as mensagens de teste. As telas de solicitação e acompanhamento foram abertas em 390, 767, 768, 1.024, 1.199, 1.200 e 1.360 px, conferindo o alvo de 44 px e a largura da página; as capturas com campos mascarados e o relatório ficam em `artifacts/accounts/local/` e `artifacts/accounts/local-identity.json`.

**Vínculo da prova A56 ao merge da develop.** Na execução `--preview`, informar `SGI_PREVIEW_SHA` com os 40 caracteres do SHA integrado e `SGI_PREVIEW_DEPLOYMENT_ID` com o ID `dpl_...` do deploy READY identificado na Vercel. A CLI pessoal autenticada consulta o projeto e o alias na equipe `osiris-7bfb`. O roteiro confere a origem GitHub, equipe, projeto, branch, tipo Preview, SHA e ID antes da primeira autenticação, nas fronteiras de cada lote, após receber comprovantes privados e antes de publicar o relatório sanitizado. Uma divergência interrompe o ensaio. O relatório hospedado registra SHA e ID.


Para a Preview protegida, iniciar a partir da estação autenticada com o SHA e o ID já exportados: `vercel env run --scope osiris-7bfb --project new-sgi --environment development -- node scripts/account-identity-check.ts --preview`. O roteiro usa o `VERCEL_OIDC_TOKEN` temporário somente na origem verificada; as requisições de API não seguem redirecionamentos. A aplicação mantém sua própria sessão e as verificações de OTP.
