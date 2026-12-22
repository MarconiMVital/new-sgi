# SPEC 10 · Interface compartilhada

O ensaio cobre a navegação, a edição e os estados que já podem ser usados nas rotas de empresa e da plataforma. A viagem de Pessoas é o recorte que orienta a entrega. Os exemplos com cliente e projeto exercitam a infraestrutura com registros próprios da sessão. A referência de produto é a [SPEC 10](../../specs/SPEC_10_Interface.md). A especificação dos componentes, o inventário de 44 primitivos e 23 aliases e os oito estilos de texto estão no [TRD § 18](../../TRD.md#sgi-18) e na [Biblioteca SGI 0.3](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-59).

## Desktop e celular

Cada arquivo mostra o Figma à esquerda e o Chromium à direita. Os nós pertencem à [revisão desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13036) e à [revisão móvel](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19568). As cores, tipografias, limites, espaçamentos e hierarquia são conferidos junto com as diferenças funcionais descritas abaixo.

| Estado e rota | Nó desktop / celular | Aplicação e decisão | Comparação |
| --- | --- | --- | --- |
| Minha área · `/workspace` | [6:224](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-224) / [5:725](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=5-725) | Frame e navegação por concessões. A pessoa do ensaio pode gerenciar projetos. Seu nome, os atalhos e o resumo provêm da sessão. Os pedidos, contagens e protocolos do protótipo dependem de outros fluxos. | [1360](shell-1360.webp) · [390](shell-390.webp) |
| Lista vazia · `/workspace/catalogs/projects` | [6:21141](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-21141) / [6:32073](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-32073) | Os frames de solicitações fornecem a referência para vazio e próxima ação. DirectoryList apresenta projetos e a ação autorizada “Novo projeto”. | [1360](lista-vazia-1360.webp) · [390](lista-vazia-390.webp) |
| Novo projeto · `/workspace/catalogs/projects/new` | [99:15786](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-15786) / [99:15045](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-15045) | ProjectForm e seletor com busca e escolha por ID. O celular empilha as ações e põe a ajuda após o formulário. | [1360](formulario-1360.webp) · [390](formulario-390.webp) |
| Sessão encerrada · `/session-ended` | [96:10704](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=96-10704) / [96:14560](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=96-14560) | AccessLayout público, mensagem persistente, prazos do contrato e retorno ao login apropriado. | [1360](sessao-encerrada-1360.webp) · [390](sessao-encerrada-390.webp) |

As comparações abrangem o desktop com lateral de 236 px, o tablet com navegação recolhida e o celular com cartão ou coluna única. O roteiro alterna 1360, 1199, 1200, 1024, 767, 768 e 390 px. Mede transbordamento, alvos, cursor e alcançabilidade. Em cada extremo audita as quatro telas com axe. A opção ativa no seletor de municípios ficou visível nas seis larguras de fronteira e referência. No OTP, um campo de texto contínuo aceita colagem e edição no meio. A apresentação de confirmação de endereço mantém os grupos 3+3. No login, o teste verifica o foco e o valor ao alternar para 680 px de layout (equivalente a 200% em 1360 px) e ativa ampliação visual de 200% em Chromium a 390 px. As transições do botão aplicam a troca de texto e fundo simultaneamente, evitando perda transitória de contraste durante o foco.

## Matriz de aceite

A numeração segue a ordem dos 19 itens da SPEC. Os testes com montagem isolada exercitam interação e apresentação. O emulador e o ensaio hospedado exercitam a sessão e os serviços do ambiente indicado.

| Nº | Cenário, papel e dados | Resultado esperado e evidência |
| --- | --- | --- |
| 1 | Gestor de projetos, código curto e cadastro externo. Sete larguras no Chromium. | Busca, seleção, edição e CTA sobrevivem ao redimensionamento. O código da linha continua tocável. [Percurso autenticado](../../../scripts/interface-visual.ts) |
| 2 | Membro, menu de navegação, toque e teclado. | Destino atual anunciado, Esc retorna ao botão, reabertura e Enter navegam e fecham. A troca de faixa leva o foco ao controle equivalente. [Menu](../../../tests/platform-ui.test.tsx) |
| 3 | Listas de empresa e plataforma, detalhe, edição e retorno. | Cabeçalhos de tabela permanecem acessíveis nos cartões. Consulta, página, linha, posição e foco retornam no mesmo contexto. Uma URL legada perde o filtro visível após verificação e o token sozinho não recupera a busca em outra sessão. [Histórico](../../../tests/list-navigation.test.ts) · [Diretório](../../../tests/directory-ui.test.tsx) |
| 4 | Renderização de centavos, distância e data sem titular real. | R$ 1.234,56, 0 km e Não informado são distinguíveis. Às 02:59/03:00 UTC o formatador muda de dia em São Paulo. Datas civis independem do fuso do navegador. [Testes de apresentação](../../../tests/interface-feedback.test.tsx) |
| 5 | Duas sessões de A, sessão independente em B e uma aba irmã. | Logout impede retorno e URL direta. A retirada da última concessão derrubou o acesso em 1288/786 ms; a suspensão posterior encerrou A1/A2 em 259/946 ms desde a resposta do comando. B gravou e releu seu projeto. A manipulação de direitos e suspensão usam empresas exclusivas do emulador. [Ensaio local](../../../scripts/check-auth-local.ts) · [Ensaio hospedado](../../../scripts/interface-session-check.ts) |
| 6 | Seletores de cliente e município, pesquisa, homônimos e paginação. | Setas mantêm a opção ativa visível, Enter aceita o ID e Esc preserva a seleção anterior. [Catálogos](../../../tests/catalogs-ui.test.tsx) · [Municípios](../../../components/platform/city.tsx) |
| 7 | Dois campos inválidos e nome válido. | Foco no primeiro erro, descrição associada, valores válidos preservados e erros corrigidos por campo. [Percurso real](../../../scripts/interface-visual.ts) · [Teclado iOS](teclado-ios.webp) |
| 8 | Admin, ação destrutiva em cadastro sintético. | Alvo e efeito legíveis, foco inicial em Cancelar, Tab contido, Esc/Cancelar devolvem foco sem gravar. [Grupos](../../../tests/permissions-ui.test.tsx) · [Arquivos](../../../tests/e2e/files.spec.ts) |
| 9 | Reenvio durante comando pendente, falha recuperável e conflito de revisão. | Uma chave por intenção, guarda síncrona, rascunho recuperável e reconfirmação explícita da versão vigente. O teste SQL cobre a concorrência real de duas conexões. No emulador, desativar o setor após a escolha produziu 409 para department_id. A correção manteve o nome, permitiu selecionar o setor ativo e obteve 201 e releitura do registro. [Comando](../../../components/platform/data.tsx) · [Casos de edição](../../../tests/catalogs-ui.test.tsx) |
| 10 | Lista em espera, vazia, filtrada sem correspondências e consulta recusada. | Estrutura após 300 ms e anúncio único. Vazio apresenta criação autorizada, filtro permite limpeza e falha permite repetir. [Estados](../../../tests/interface-feedback.test.tsx) · [Lista](../../../tests/platform-ui.test.tsx) |
| 11 | Sucesso, ponteiro, teclado e impedimento persistente. | Aviso dispensável sem roubar foco, pausa pelo tempo restante, saída em 5 s e retorno ao controle anterior na dispensa. Impedimento expõe ação de recuperação e permanece visível. [Feedback](../../../tests/interface-feedback.test.tsx) |
| 12 | Pessoa que confirma endereço, OTP sintético com zero inicial. | Colar seis dígitos, selecionar e editar no meio, reenviar e conferir corpo bruto de uma submissão. [Playwright](../../../tests/e2e/accounts.spec.ts) |
| 13 | Ações e popup na janela modal; lista com código curto. | Alvo efetivo ≥44×44, contorno de 2 px e afastamento de 2 px, lista de opções no diálogo e fundo indisponível. [Opções](../../../components/ui/option-search.tsx) · [Medição](../../../scripts/interface-visual.ts) |
| 14 | Movimento padrão e redução de movimento. | Controle 120 ms e painel 180 ms; ambos a zero sob preferência reduzida. [Tema](../../../tests/e2e/interface.spec.ts) · [Diálogo](../../../tests/e2e/files.spec.ts) |
| 15 | Ações habilitadas, hover, pressão, foco, desabilitadas e em envio. | Verificação de contraste de texto 4,5:1 e limite funcional 3:1 nas superfícies exercitadas, inclusive marca aqua. O ponteiro indica ações disponíveis. [Tema e axe](../../../tests/e2e/interface.spec.ts) |
| 16 | Titular conhecido e ausência de nome utilizável. | Iniciais do nome autorizado ou avatar neutro descrito. Ícones acionáveis têm nome. [Frame](../../../components/platform/frame.tsx) · [Testes](../../../tests/platform-ui.test.tsx) |
| 17 | Biblioteca, CSS e tema web. | Comparação literal das 67 propriedades com a base aprovada. Display, title, section, body, control, caption, data e code mapeiam os oito estilos. [Tokens](../../../app/tokens.css) · [Contrato automatizado](../../../tests/project.test.ts) · [Estilos](../../../app/globals.css) |
| 18 | Desktop e celular com fontes externas bloqueadas e, em seguida, com todas as fontes bloqueadas. | DM Sans variável e IBM Plex Mono locais com swap; na falha, fallback legível, ação alcançável e sem corte de rótulo medido. [Playwright](../../../tests/e2e/interface.spec.ts) |
| 19 | Comparações acima e leitor de tela com inspeção, recusa, estado de link e consumo. | As saídas de apresentação anunciam o estado em palavras. A consulta F06 mantém os valores agregados. [Registro do leitor](leitor.md) |

## Autorização e ambientes

| Identidade, módulo e escopo | Caminho e contrato exercitado |
| --- | --- |
| Membro sem concessão; regra de passageiro atribuída à SPEC 12 | Minha área. A navegação deriva do GET `/api/v1/me`. O SSR verifica a sessão e a permissão antes da rota protegida. Links administrativos diretos e a API são verificados separadamente. |
| RH com `employee.read` ou `employee.write` em `org` | Leitura e edição de colaboradores são distintas. Somente escrita expõe a ação de cadastro compatível. Falta de leitura impede revelar um cadastro concorrente. |
| `client.manage` ou `project.manage` em `org` | Acesso ao catálogo correspondente. No emulador, a pessoa que gerencia projetos seleciona o cliente autorizado sem ganhar gestão dos clientes. |
| Admin da empresa | Administração de unidades, setores, usuários, grupos, concessões, cadastros e opções veiculares daquela empresa. Módulo ativado e vínculo de passageiro não acrescentam direitos operacionais. |
| Membro de Frota com `fleet.write` | A sessão e os direitos já implantados são verificáveis no Dev. A tela de frota e o vínculo definitivo de anexo ao veículo são da SPEC 11. |
| Superadmin | Sessão de plataforma separada em F06. O painel de consumo só lê agregados existentes. A identidade global não adquire acesso ao conteúdo privado de arquivos. |

As APIs mantêm o contexto derivado da sessão, a empresa, o registro referenciado e as restrições por escopo. Contagens e seletores reutilizam o filtro do servidor. As transações existentes continuam responsáveis por revisão, idempotência, auditoria e outbox. O navegador conserva os retornos somente em memória por sessão, rota e revisão de direitos; o histórico recebe uma referência opaca. A página verificada permite as operações atuais, oculta conteúdo durante revalidação e descarta o conteúdo na revogação. [Permissões](../../permissoes.md) · [Cadastros](../../cadastros.md) · [Arquivos](../../arquivos.md)

**Reproduzir no emulador.** Use Node 24 e o servidor local, o banco do projeto new-sgi, auth-code local e o Mailpit conforme o [guia de autenticação](../../autenticacao.md). Reserve caixas sintéticas separadas para cada percurso e respeite o intervalo do provedor e do rate limit. Execute:

```sh
npm run lint
npm run format:check
npm run typecheck
npm run test
npm run test:edge
npm run test:db
npm run build
npm run test:e2e
node scripts/directory-check.ts --interface
npm run test:auth:local -- --workspace
npm run test:auth:local -- --a29
```

**Dev e Preview.** A integração anterior ao merge passou com A e B reais em empresas controladas. O membro de A tinha `fleet.write`; nas duas empresas o menu omitiu Grupos, a API respondeu 403 e a página direta devolveu 404. Encerrar A removeu o conteúdo na aba irmã e bloqueou histórico e URL direta. B continuou autenticada. O ensaio aceita somente o loopback configurado para o projeto `sgi-dev` (`voiwimgnyneiakdcksot`) ou a Preview pessoal de develop verificada antes e depois do percurso. Usa as duas contas sintéticas preexistentes da SPEC 09, em empresas distintas, e encerra as sessões. O modo `--preview` exige `SGI_PREVIEW_SHA`, `SGI_PREVIEW_DEPLOYMENT_ID` e acesso à Preview protegida. A prova é o login, os direitos, as negativas de grupo e a revogação da sessão na aplicação. A conferência de revisão identifica o build. [Roteiro](../../../scripts/interface-session-check.ts)

**Limites da entrega.** O teclado do sistema foi exercitado com XCUITest em WebKit no simulador iPhone 17e, iOS 26.5, 390×844. Foi possível digitar o código da empresa, rolar para Entrar com o teclado aberto, ler o erro de e-mail e manter o campo válido. Não houve ensaio em aparelho físico. A apresentação do link excepcional é um componente da interface; a geração, expiração e entrega reais pertencem à SPEC 26. A integração com o scanner hospedado depende da aprovação própria da SPEC 09. O percurso operacional segue 08/09/10 → 11 → 12 → 13 e 15→16. A SPEC 14 está fora do recorte. Nenhuma ação desta entrega produz aviso de negócio. As entregas da 27 só se aplicam a um evento do fluxo correspondente.

O deploy da aplicação consome APIs existentes. O servidor web passou a identificar department_id na recusa 409 de setor desativado usando o detalhe já emitido pelo banco. A SPEC 10 não altera o modelo de dados, grants SQL, políticas de Storage, buckets, funções Edge, jobs, seeds ou configuração do Dev. A recuperação do aplicativo pode ser feita por reversão do PR em develop e verificação da nova Preview, preservando os dados.

## Execução local de 21/12/2026

Passaram instalação pelo lockfile, lint, Prettier, TypeScript, build Next, 358 testes Vitest (90,79% de ramos), 33 testes Deno e 24 testes Playwright. A suíte SQL/RLS executou no PostgreSQL do emulador, com as provas concorrentes em conexões distintas. O ensaio completo de autenticação passou com GoTrue, Cron, Edge e Mailpit. A conferência remota de sgi-dev identificou o Auth e os oito schemas bloqueados na Data API. A validação pós-merge identifica a execução do GitHub, o SHA e a Preview no registro de integração do PR.

## Regressão integrada do código da empresa

O Chromium abriu a rota pública do build Next local em 1.360 × 900 e 390 × 844. Submeter sem preencher levou o foco ao código da empresa. Digitar QA10 e pressionar Tab removeu a mensagem de formato e `aria-invalid` passou a falso. O e-mail recebeu foco, e os erros de e-mail e senha continuaram visíveis. O teste de componente repetiu o caso nos modos de primeiro acesso e recuperação e verificou a ausência de requisição de autenticação. [Desktop](login-validacao-por-campo-1360.webp) · [Celular simulado](login-validacao-por-campo-390.webp) · [Playwright](../../../tests/e2e/auth.spec.ts) · [Modos do formulário](../../../tests/auth-forms.test.tsx)
