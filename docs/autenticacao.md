# Autenticação do SGI

O login de uma empresa está em `/login`. O primeiro acesso começa em `/activate` e a recuperação em `/recover`. A plataforma usa `/platform/login`. A raiz abre o login ou a área da sessão vigente. A demonstração de rateio da fundação está em `/demo/reports`.

## Executar no emulador

Use Node 24, Deno, Docker local e a CLI do Supabase a partir da raiz do checkout. O diretório precisa estar compartilhado com o daemon Docker para que o gateway leia os templates HTML. Em Colima, a variável `DOCKER_HOST` pode apontar para o socket local do perfil já em uso.

1. Inicie `supabase start`. Para um emulador já criado, aplique o histórico pendente com `supabase migration up --local`. Os templates e as opções de Auth são carregados ao iniciar o stack.
2. Execute `npm run auth:local`. O comando confere as portas do emulador, configura a senha do papel restrito, o Vault e quatro destinatários sintéticos. A configuração web fica em `.env.local`. Os segredos da função ficam em `.env.auth-edge.local`. Cada execução prepara novos destinatários para uma rodada de testes.
3. Em terminais separados, rode `supabase functions serve auth-code --env-file .env.auth-edge.local` e `npm run dev`. O gateway fornece ao worker as credenciais do Auth local.
4. Abra [o login local](http://127.0.0.1:3107/login). Instale o Chromium da versão do projeto com `npx playwright install chromium`. Execute `npm run test:db` e `npm run test:auth:local`. A segunda suíte cria empresas e identidades sintéticas exclusivas desta rodada e percorre os formulários em Chromium com os intervalos reais de reenvio do Auth. O Mailpit captura as mensagens em [127.0.0.1:55424](http://127.0.0.1:55424). Após o ensaio, `artifacts/auth/contas-locais.md` identifica um vínculo pendente e uma identidade em duas empresas para teste manual. Para repetir com novas identidades, repita os passos 2 e 3.

Com o emulador configurado, `npm run test:auth:local -- --workspace` cria um vínculo ativo descartável e verifica a empresa no painel, a recarga com leituras concorrentes, o logout e a expiração. Para percorrer primeiro acesso e recuperação pelo Mailpit com a quarta caixa preparada no passo 4, use `npm run test:auth:local -- --prepared`. Essa rodada consome o vínculo pendente e define uma nova senha do fixture.

## Contratos implementados

Os caminhos abaixo têm o prefixo `/api/v1`. Mutações exigem JSON e a origem exata de `SGI_APP_ORIGIN`. O cliente usa o handle da tentativa para reenvio, cancelamento e confirmação. A senha exige também o grant privado da mesma tentativa. O login devolve somente um cookie opaco da aplicação depois de concluir todas as verificações.

| Fluxo | Caminho e efeito |
| --- | --- |
| Login | `POST /auth/login` com empresa, e-mail e senha. O usuário comum entra em `/workspace`. O Admin recebe um desafio. `POST /platform/auth/login` exige identidade da plataforma e OTP e abre `/platform/companies`. |
| Primeiro acesso e recuperação | `POST /auth/challenges` retorna o mesmo formato para endereços elegíveis e desconhecidos. A sessão de configuração permite somente confirmar o vínculo ou definir a senha. |
| Código | `POST /auth/challenges/{id}/verify`, `/resend` e `/cancel`. O prefixo adicional `/platform` identifica desafios globais. O servidor aplica seis dígitos, cinco tentativas, dez minutos, intervalo de 60 segundos e limite de três envios por hora para o contexto. |
| Senha | `POST /auth/password` com `password`, `confirmation` e cabeçalho `x-sgi-attempt`. A primeira senha ou a recuperação exigem novo login. O segundo vínculo preserva a senha existente. |
| Sessão | `GET /me`, `GET /me/events?context=…`, `POST /me/activity`, `POST /auth/refresh` e `POST /auth/logout`. As mutações da sessão recebem `x-sgi-context`, devolvido por `/me`. Apenas atividade humana renova os 30 minutos. A duração absoluta é de 12 horas. |
| Provisionar vínculo | `POST /accounts` com `employee_id` e `email`, por Admin com sessão vigente. O worker revalida a autorização e localiza ou cria a identidade. A conta fica pendente até o código. O colaborador e a empresa devem existir. O ensaio local prepara o primeiro Admin e o principal de plataforma como fixtures de F06. |
| Estado da empresa | `POST /platform/companies/{id}/suspensions` ou `/reactivations` por sessão global. A suspensão preserva os cadastros e revoga as sessões da empresa. A reativação permite novo login. |

A senha pertence ao Supabase Auth. Para identidades gerenciadas, o banco exige grant vigente na alteração de senha pelo serviço Auth e preserva o e-mail da identidade compartilhada nas operações de usuário. O SGI guarda o estado de definição da primeira senha, os vínculos e as sessões autorizadas. O papel `sgi_auth_login` herda os privilégios do broker e não lê `auth.users` diretamente. O cofre privado de cada sessão usa `@supabase/ssr`. A função de escopo consulta a sessão do provedor e os vínculos no PostgreSQL. Os dois cookies operacionais são `sgi_session` e `sgi_platform`. A troca da senha revoga todas as sessões SGI da identidade no commit do Auth.

## E-mails e falhas

| Gatilho autorizado | Template e transporte | Resultado |
| --- | --- | --- |
| Primeiro acesso de identidade provisionada | `activate.html` em **Confirm signup**. O worker solicita o reenvio da confirmação nativa do usuário já criado. | Código para definir a primeira senha. |
| Confirmação de outro vínculo | `access.html` em **Magic link or OTP**. O pedido nativo usa `create_user: false`. | Código para confirmar a empresa e entrar com a senha existente. |
| Recuperação | `recover.html` em **Reset password**. | Código para redefinir a senha com confirmação. |
| Admin ou Superadmin após a senha | `access.html` em **Magic link or OTP**. O pedido nativo usa `create_user: false`. | Código restrito ao desafio administrativo da empresa ou da plataforma. |

Todos os e-mails de autenticação passam pelo Supabase Auth e pelo mesmo relay da Brevo. Os três modelos exibem um código de seis dígitos com validade de dez minutos. Para o login administrativo, o broker verifica o OTP em uma sessão temporária do provedor, encerra essa sessão e admite a sessão original da senha após revalidar a empresa ou a plataforma. A fila guarda IDs, restringe os destinatários e concilia respostas incertas antes de repetir. O emulador entrega as mensagens no Mailpit.

## Aplicar ao Supabase de desenvolvimento

O projeto pessoal **SGI** (`sgi-dev`) tem a referência `voiwimgnyneiakdcksot`. O servidor MCP `sgi_dev` do checkout aponta diretamente para esse projeto. Para autorizar a conexão, rode `codex mcp login sgi_dev` na raiz e escolha a organização pessoal no navegador. `get_project_url` confirma o destino e `list_migrations` retorna o histórico. A `.env.local` atende ao emulador. A chave publicável do ambiente hospedado permite executar `npm run check:dev`.

O catálogo do projeto confirmou RLS nas 13 tabelas de autenticação, os três gatilhos em `auth.users` e os três jobs Cron. A função publicada chama o Auth para todos os envios. Uma requisição sem o segredo interno retornou `403`. O banco invocou a função com o segredo do Vault e recebeu `204` com a fila vazia.

Para iniciar o front local contra esse projeto, rode `npm run dev:sgi-dev` com Node 24 na raiz. O comando carrega a configuração pública de `.env.sgi-dev.local` e as credenciais do servidor de `.env.sgi-dev.runtime.local`. A conexão do papel `sgi_auth_login` usa `verify-full`. No painel **Database → Settings → SSL configuration**, baixe o certificado público indicado pelo projeto para `supabase/.temp/sgi-dev-root.crt`. O processo do SGI carrega essa CA por `NODE_EXTRA_CA_CERTS`. Os dois arquivos de ambiente são privados e ignorados pelo Git. Na Preview da `develop`, use a CA em formato PEM em `SGI_AUTH_DATABASE_CA` e configure `SGI_APP_ORIGIN` com a URL estável da branch.

O Auth hospedado confirmou código de seis dígitos com validade de 600 segundos, confirmação de e-mail, senha de oito caracteres com letras e números, token de acesso de 600 segundos e rotação de refresh. O site autorizado é `http://127.0.0.1:3107` e a lista também permite `http://localhost:3107` e `https://new-sgi-git-develop-osiris-7bfb.vercel.app`. O painel habilita a edição dos três modelos nativos ao configurar o SMTP personalizado.

Use o `.env.local` da raiz para as credenciais da Brevo do SGI. Em **SMTP & API → API Keys**, gere `BREVO_MCP_KEY` com a opção **Create MCP server API key**. A chave comum da API vai em `BREVO_API_KEY`. O servidor MCP `brevo_sgi` do checkout lê a chave MCP desse arquivo ao abrir a conexão. [Conexão oficial da Brevo](https://developers.brevo.com/docs/integration-guide)

Use **Authentication → Email Templates** no projeto para editar **Confirm sign up**, **Magic link or OTP** e **Reset password**. Os três modelos usam `{{ .Token }}`. O assunto compartilhado para novo vínculo e login administrativo é **SGI · Código de acesso**. O template 11 criado na SoftwaresMax pertence ao ensaio anterior com a API. A configuração vigente usa os modelos do Auth. [Editar os três modelos de e-mail](https://supabase.com/dashboard/project/voiwimgnyneiakdcksot/auth/templates)

O Supabase Auth usa o login e a chave SMTP dedicados da SoftwaresMax, mantidos em `SMTP_USER` e `SMTP_PASS` no mesmo `.env.local`. Um primeiro acesso pelo formulário do SGI produziu uma entrega aceita no banco. A Brevo registrou `delivered` para **SGI · Confirme seu primeiro acesso**, e o titular confirmou o recebimento. [Credenciais SMTP da Brevo](https://developers.brevo.com/docs/smtp-integration)

1. Para uma próxima mudança, compare o histórico e o SQL revisado com o checkout. Pela CLI autenticada, use `supabase migration list --linked` e `supabase db push --linked --dry-run` antes de aplicar. Pelo MCP, `apply_migration` atribui a versão no serviço. Registre essa versão no nome do arquivo local e confira o SQL e o histórico antes de usar a CLI novamente.
2. No gerenciador de segredos, gere valores independentes de 32 bytes em hexadecimal para `SGI_SESSION_ENCRYPTION_KEY` e `SGI_OTP_PEPPER` e um segredo dedicado `SGI_JOB_SECRET`. Configure a senha de `sgi_auth_login` via manutenção privada do banco. Use uma conexão desse papel no servidor Next (`SGI_AUTH_DATABASE_URL`), com TLS e referência do projeto. A chave de criptografia e o pepper permanecem no servidor web.
3. Configure o processo local do Next com `SGI_ENV=development`, `SGI_DEV_PROJECT_REF`, `NEXT_PUBLIC_SUPABASE_URL`, a chave publicável do projeto e `SGI_APP_ORIGIN=http://127.0.0.1:3107`. Carregue estes valores antes de iniciar o servidor para separar a execução hospedada do ensaio com o emulador.
4. Em **Authentication → URL Configuration**, autorize a origem do checkout usada no ensaio. Em **Sign In / Providers**, mantenha e-mail com confirmação, cadastro público e login anônimo desativados. Confira política de senha, OTP de seis dígitos por 600 s, intervalo de 60 s, rotação do refresh e templates de confirmação, magic link e recuperação.
5. Na **SoftwaresMax**, confira o domínio e o remetente em **Senders, Domains & Dedicated IPs**. No Supabase, configure **Authentication → SMTP Settings** para usar a chave SMTP dedicada e o remetente verificado. Publique os três modelos nativos descritos acima.
6. Nos segredos de Edge Functions, configure `SGI_ENV=development`, `SGI_DEV_PROJECT_REF`, `SGI_JOB_SECRET` e `SGI_ALLOWED_RECIPIENTS` com os endereços expressamente autorizados. No Vault do PostgreSQL, configure `sgi_job_secret` com o mesmo segredo e `sgi_auth_function_url` com a URL HTTPS de `/functions/v1/auth-code` no projeto conferido. Publique `auth-code` nesse projeto.
7. Verifique no painel as versões, grants, políticas, fila e jobs Cron. Use o checkout local com duas empresas de ensaio e destinatários autorizados. Confira a caixa de entrada real, os três templates, o reenvio, as respostas genéricas, a suspensão de A durante uso e a recuperação com sessões ativas em A e B. Em falha parcial, consulte o histórico aplicado e os estados da fila, corrija o componente afetado e use uma migration corretiva quando a versão já estiver registrada.

Os segredos pertencem aos cofres e aos arquivos locais ignorados. Mantenha as três credenciais de servidor da Preview restritas à branch `develop` na Vercel. [Templates de autenticação do Supabase](https://supabase.com/docs/guides/auth/auth-email-templates)
