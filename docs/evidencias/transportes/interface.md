# Atribuição, uso por projeto e retorno

Cada prancha traz o frame do Figma à esquerda e a aplicação à direita. As capturas do Chromium têm 1.360 × 900 e 390 × 844. O ensaio abriu a interface real de solicitações com respostas HTTP controladas. As evidências com banco e sessão próprios estão na [matriz de aceite](aceite.md).

| Estado | Nodes desktop / celular | Componente e critério | Pranchas |
| --- | --- | --- | --- |
| Detalhe aprovado | `99:16640 / 99:17289` | RequestDetails e TripOverview, transporte comum, situação, histórico e ações do titular | [Desktop](detail-1360.webp) · [Celular](detail-390.webp) |
| Substituir veículo | `99:16692 / 99:17339` | ReplacementEditor, etapa, veículo anterior, novo veículo, motivo e instante de São Paulo (A41) | [Desktop](change-1360.webp) · [Celular](change-390.webp) |
| Troca registrada | `99:16750 / 99:17394` | TripReceipt, consulta à revisão persistida para exibir trecho, motivo e reserva (A41/A49) | [Desktop](change-done-1360.webp) · [Celular](change-done-390.webp) |
| Uso por projeto | `6:22711 / 6:32679` | UsageEditor, km dos projetos do pedido no veículo e dia selecionados (A41) | [Desktop](usage-1360.webp) · [Celular](usage-390.webp) |
| Quilômetros registrados | `6:22808 / 6:32720` | TripReceipt, total do veículo/dia e contagem dos projetos | [Desktop](usage-done-1360.webp) · [Celular](usage-done-390.webp) |
| Informar data final | `100:11562 / 100:16578` | ReturnEditor, previsão ausente, competência da saída (A42 e borda de A17) | [Desktop](return-1360.webp) · [Celular](return-390.webp) |
| Data inválida | `100:11618 / 100:16632` | ReturnEditor, erro vinculado ao campo de término e foco para correção | [Desktop](return-error-1360.webp) · [Celular](return-error-390.webp) |
| Término registrado | `100:11662 / 100:16673` | TripReceipt, estado e disponibilidade derivados no servidor (A42) | [Desktop](return-done-1360.webp) · [Celular](return-done-390.webp) |
| Confirmar prorrogação | `100:11774 / 100:16782` | ReturnEditor, comparação dos prazos (A42/A49) | [Desktop](extension-1360.webp) · [Celular](extension-390.webp) |
| Confirmar antecipação | `100:11866 / 100:16870` | ReturnEditor, novo último dia e disponibilidade sujeita às demais atribuições (A42) | [Desktop](early-1360.webp) · [Celular](early-390.webp) |

A escolha inicial comum ou por etapas (frames `99:16530 / 99:17183` e `99:16476 / 99:17132`) integra ReviewFields na aprovação e na criação direta de Pessoas. O formulário respeita a necessidade comum ou por etapas informada no pedido. Tipo e propriedade do cadastro coexistem com as quatro opções de transporte. Em trocas, a ação afeta a etapa escolhida. Os campos de dia e veículo situam o conjunto de quilômetros em edição. A navegação privilegia os módulos contratados e os direitos da sessão. O recorte não inclui o envio de materiais nem a prévia de Rateio.

## Reflow e acessibilidade

O Playwright abriu as dez telas da tabela nos dois formatos e executou axe com as tags WCAG 2 A/AA e 2.1 AA. As 20 varreduras passaram sem violações detectadas. No formulário de substituição, a largura mudou durante a edição por 1.360, 1.199, 1.200, 1.024, 768, 767 e 390 px. O motivo manteve conteúdo e foco e o documento permaneceu contido na viewport. No celular, toque em “Revisar alteração” abriu a confirmação e levou o foco ao título. O Vitest exercitou também preenchimento e correção de data/km inválidos, revogação, retorno do conflito de revisão e acesso aos editores por um único grant. [Playwright](../../../tests/e2e/requests.spec.ts) · [Vitest](../../../tests/trip-ui.test.tsx)

As pranchas usam os tokens da Biblioteca SGI 0.3, as fontes locais e o layout de tarefa para troca e retorno. O detalhe de Pessoas conserva os dados do pedido e a verba da revisão logística. Os valores, placas, datas e situações exemplificativos dos frames não são preenchidos pelo protótipo na aplicação.

O XCTest abriu o editor no WebKit de um iPhone 17e simulado, com iOS 26.5 e viewport de 390 × 844. Identificou “Motivo obrigatório”, abriu o teclado nativo e digitou “Reparo necessário”. A caixa de texto permaneceu acima do teclado e o botão “Confirmar troca” ficou alcançável. A inspeção levou a limitar a largura dos campos nativos de data ao cartão no celular. O ensaio em aparelho físico continua pendente. [Teclado nativo no simulador](teclado-ios.webp)

No Firefox ESR em 1.360 × 900, o Orca percorreu a troca por AT-SPI com o sintetizador eSpeak NG. O registro de fala anunciou “Confirmar troca push button”. Após Enter sem seleção, o foco foi para “Novo veículo combo box” e o leitor anunciou “Selecione outro veículo da frota”. Tab anunciou “Buscar novo veículo collapsed push button”.

## Regressão integrada do rascunho de km

No Chromium local com respostas HTTP controladas, a correção para 35,125 km em A removeu apenas o erro daquele projeto. Mudar o veículo com edições abriu a confirmação e focou Cancelar. Escape preservou o preenchimento e devolveu o foco ao seletor. Confirmar o descarte mostrou os 80 km de B e voltar a A mostrou os 30 km gravados. A revisão da fixture permaneceu a mesma. A confirmação coube em 1.360 × 900 e 390 × 844 e preservou o foco nas transições por 1.199, 1.200, 1.024, 768 e 767 px. A ação de descarte em 390 px foi acionada por toque emulado. [Desktop](km-confirmar-descarte-1360.webp) · [Celular simulado](km-confirmar-descarte-390.webp) · [Playwright](../../../tests/e2e/requests.spec.ts)

O teste de componente cobriu a troca de dia e o bloqueio dos controles durante a gravação. Uma releitura que retirou A das opções exigiu escolher outro veículo e confirmar o descarte. O rascunho antigo ficou restrito a A. [Regressões de edição](../../../tests/trip-ui.test.tsx)
