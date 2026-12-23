# Interface de solicitações de Pessoas

As 22 pranchas mostram o frame original à esquerda e o mesmo estado no Chromium à direita, com DM Sans e IBM Plex Mono locais. Os dados são fictícios. As telas usam os componentes do workspace e respostas HTTP controladas em Playwright. A autorização no servidor, a persistência, o envio de avisos e o uso do Preview têm evidências próprias. [Teste no navegador](../../../tests/e2e/requests.spec.ts) · [Cenários de interação](../../../tests/requests-ui.test.tsx)

| Estado | Nós do Figma, desktop / celular | Componente e critério observado | Comparação |
| --- | --- | --- | --- |
| Minhas solicitações | 5:459 / 6:25232 | RequestsList · identificação, logística, verba e filtros próprios de A03 | [Desktop](painel-1360.webp) · [Celular](painel-390.webp) |
| Nova solicitação | 6:3232 / 6:25321 | RequestWizard · solicitante e unidade da sessão, municípios e projetos de A26/A34 | [Desktop](nova-1360.webp) · [Celular](nova-390.webp) |
| Equipe e veículo | 21:11003 / 21:15078 | RequestWizard · participantes, mobilização e tipo de veículo por trecho ou comum de A34 | [Desktop](equipe-1360.webp) · [Celular](equipe-390.webp) |
| Hospedagem e verba | 21:11042 / 21:15110 | RequestWizard · hospedagem condicional, beneficiários individuais e valor solicitado de A34 | [Desktop](hospedagem-1360.webp) · [Celular](hospedagem-390.webp) |
| Correção de legado | 6:4028 / 6:25574 | RequestWizard · motivo, identificação e seleção do projeto ausente de A21 | [Desktop](correcao-1360.webp) · [Celular](correcao-390.webp) |
| Conferência da correção | 6:4104 / 6:25615 | RequestWizard · viagem e vínculo atualizados antes do reenvio de A21 | [Desktop](conferencia-1360.webp) · [Celular](conferencia-390.webp) |
| Pedido reenviado | 6:4177 / 6:25653 | RequestWizard · sucesso, mesmo identificador e retorno à consulta de A21 | [Desktop](reenviado-1360.webp) · [Celular](reenviado-390.webp) |
| Fila da matriz | 6:4584 / 6:25841 | RequestsList · fila dos pedidos pendentes e decisão da matriz de A04 | [Desktop](fila-1360.webp) · [Celular](fila-390.webp) |
| Revisão logística | 6:4694 / 6:25879 | RequestDetails · dados do pedido, histórico, atribuição inicial e valores revisados de A01/A04 | [Desktop](revisao-1360.webp) · [Celular](revisao-390.webp) |
| Devolver para correção | 6:4916 / 6:25991 | ReasonDialog · motivo obrigatório e acesso à correção de A02/A21 | [Desktop](devolver-1360.webp) · [Celular](devolver-390.webp) |
| Reprovar solicitação | 6:5508 / 6:26085 | ReasonDialog · confirmação, motivo e encerramento do pedido de Pessoas de A02 | [Desktop](reprovar-1360.webp) · [Celular](reprovar-390.webp) |

No formulário novo, o nome e a unidade vêm da sessão e os campos editáveis começam vazios. Os exemplos preenchidos nas etapas seguintes usam a correção de um pedido já existente. O atalho de correção aponta o projeto ausente e permite avançar diretamente para conferência. A ação “Editar outros dados da viagem” abre o formulário completo com os valores preservados. O menu segue os direitos do perfil. A fila e a lista própria apresentam os estados logístico e financeiro em colunas ou campos separados. As capturas desta rodada mostram o fluxo de Pessoas. O [contrato atualizado](../../solicitacoes.md) e a [matriz por critério](../auditoria-specs-01-16.md) documentam a extensão para Materiais e Mista.

Os frames de motivo isolam o diálogo. Nas capturas do SGI ele aparece sobre a viagem correspondente. A matriz escreve o motivo que ficará no histórico. O protótipo oferece um preenchimento de exemplo para demonstração. O formulário mantém rótulos visíveis, botões para cancelar e confirmar e foco inicial em “Cancelar”. Escape devolve o foco à ação que abriu o diálogo.

## Reflow e acessibilidade

O Chromium verificou 1.360 × 900 e 390 × 844 em cada estado da tabela. O teste também redimensionou uma lista com filtro já digitado nas larguras de 1.360, 1.199, 1.200, 1.024, 768, 767 e 390 px. O campo manteve o foco e o valor, e a largura do documento acompanhou a viewport. A tabela assume o formato de cartões e os controles passam a uma coluna no celular. O reenvio percorreu as etapas por toque emulado a 390 px. O título da etapa recebeu foco a cada avanço. As 22 varreduras automatizadas de axe, com as tags WCAG 2 A/AA e 2.1 AA, terminaram sem violações detectadas. [Teste de reflow, foco e axe](../../../tests/e2e/requests.spec.ts)

O XCUITest abriu a viagem em WebKit num simulador iPhone 17e com iOS 26.5 e 390 × 844. Tocou em “Devolver”, abriu o teclado nativo, digitou “Verificar projeto” e verificou o valor e os limites do campo acima do teclado. A ação “Cancelar” fechou o diálogo e devolveu acesso à viagem. A checagem em aparelho físico fica pendente. [Captura do motivo com o teclado iOS](teclado-ios.webp)

O Orca 43.1 percorreu a lista em Firefox 153.9.0esr a 1.360 × 900 com AT-SPI e sintetizador eSpeak NG. O registro de fala anunciou “table with 2 rows 5 columns”, “Solicitação column header”, “Origem”, “Campinas / SP”, “Destino” e “Santos / SP” durante a navegação por células. Na revisão, Enter em “Devolver” levou o foco a “Cancelar”. Após Tab e Enter na confirmação vazia, o leitor anunciou “Motivo entry required” e “Informe o motivo”. Escape voltou a “Devolver push button”.

## Regressão integrada de data e horário

No Chromium com dados controlados, a tentativa de avançar com a primeira etapa vazia mostrou os erros do trajeto em 1.360 × 900 e 390 × 844. Preencher a data e pressionar Tab removeu o erro da data e manteve o horário com a descrição “Informe o horário de saída”. A etapa continuou aberta. [Desktop](pedido-data-corrigida-1360.webp) · [Celular simulado](pedido-data-corrigida-390.webp) · [Playwright](../../../tests/e2e/requests.spec.ts)
