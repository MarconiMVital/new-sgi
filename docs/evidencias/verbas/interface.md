# Interface de decisão financeira por beneficiário

As pranchas mostram o Figma à esquerda e os componentes da aplicação à direita. O Chromium abriu cada estado em 1.360 × 900 e 390 × 844 com as fontes locais, tema do SGI e respostas HTTP controladas. As provas de sessão, gravação e entrega no Dev são independentes deste ensaio.

| Estado | Nodes desktop e celular | Critério observado | Comparação |
| --- | --- | --- | --- |
| Painel financeiro | 6:1526 e 6:24480 | A contagem reúne as verbas individuais em avaliação. O indicador “Valor em análise” mostra a soma da competência atual, definida pelo mês de saída. | [Desktop](dashboard-1360.webp) · [Celular](dashboard-390.webp) |
| Verbas individuais | 6:12000 e 6:28530 | A linha por beneficiário apresenta a data de aprovação logística e a data de saída em campos próprios. A situação selecionável mostra a contagem tanto na tabela desktop quanto nos registros rotulados do celular. | [Desktop](queue-1360.webp) · [Celular](queue-390.webp) |
| Avaliar verba de Ana | 6:12083 e 6:28564 | Solicitado, revisado e projeto no mesmo contexto da viagem. Três ações independentes. | [Desktop](ana-1360.webp) · [Celular](ana-390.webp) |
| Ajustar valor | 6:12167 e 6:28613 | Valor positivo, justificativa, confirmação e cancelamento com foco de retorno. | [Desktop](adjust-1360.webp) · [Celular](adjust-390.webp) |
| Reprovar | 101:12031 e 101:17324 | Motivo obrigatório, efeito individual sobre a prestação e aviso ao solicitante nos dois canais. | [Desktop](reject-1360.webp) · [Celular](reject-390.webp) |
| Decisão de Sofia | 6:12626 e 6:28862 | Ana reprovada saiu da fila pendente. Sofia ainda podia receber decisão. Ao aprovar, o resultado mostra a autorização original e a obrigação de prestação. | [Desktop](sofia-1360.webp) · [Celular](sofia-390.webp) |
| Autorizar complemento | 101:17843 e 101:18299 | R$ 10 adicionais sobre R$ 100 autorizados, total de R$ 110 e histórico com autoria. A ação não declara uso. | [Desktop](supplement-1360.webp) · [Celular](supplement-390.webp) |

A fila acrescenta as quatro situações da SPEC. O painel oferece as ações financeiras desta release. O título e o histórico acompanham o resultado da decisão e o texto de comunicação indica os canais previstos. Desaparecendo a linha recém-decidida, a volta à categoria foca seu título. As alterações do raio, do contorno e do fundo seguem os tokens do controle correspondente. Cabeçalho, identificação da pessoa e dados de exemplo refletem a sessão e o registro do ensaio.

## Reflow, foco e tecnologias assistivas

No desktop e no celular, a aprovação às 02:59:59 UTC de 1º de janeiro apareceu como 31/12 em São Paulo. A aprovação às 03:00:00 UTC apareceu como 01/01. Um pedido legado sem aprovação identificável manteve a data de saída e exibiu “Não identificada” no campo de aprovação. O painel exibiu duas verbas em avaliação e R$ 100,00 na competência atual quando apenas uma das saídas pertencia ao mês.

O teste percorreu 1.360, 1.199, 1.200, 1.024, 768, 767 e 390 px durante o ajuste. A justificativa preservou o texto e o foco. As sete telas couberam na viewport nos dois formatos de referência. As 14 varreduras axe WCAG 2 A/AA e 2.1 AA terminaram sem violações detectadas. O ensaio usou movimento reduzido, executou a confirmação de complemento por toque no celular e conferiu o cancelamento por Escape e a associação de erro ao motivo. Uma falha de retorno de foco após decidir foi corrigida e a jornada completa voltou a passar nos dois formatos. [Playwright](../../../tests/e2e/allowances.spec.ts) · [Componentes e comandos](../../../tests/allowances-ui.test.tsx)

O Firefox ESR em 1.360 × 900 abriu a reprovação com dados fictícios em um contêiner isolado. O Orca com AT-SPI e eSpeak NG anunciou “Reprovar verba? heading level 1”, “Confirmar reprovação push button” e, após confirmar sem preencher, “Motivo obrigatório Informe o motivo da decisão. entry.” A verificação em aparelho físico não foi executada.

No iPhone 17e simulado com iOS 26.5, o XCTest abriu a decisão no WebKit, tocou em “Reprovar”, identificou “Motivo obrigatório” e digitou “Despesa ja coberta” com o teclado nativo aberto. Conferiu o valor digitado, o campo acima do teclado e o alcance do botão “Confirmar reprovação”. [Captura do simulador](teclado-ios.webp)
