---
name: new-sgi-responsive-ui
description: Use antes de planejar, criar ou alterar qualquer página, tela, layout, componente visual, navegação, tabela, formulário ou modal do New SGI, mesmo quando o pedido mencionar apenas desktop. Orienta a adaptação e a validação do fluxo no desktop, tablet e celular.
---

# Responsividade do New SGI

Comece pelo desktop. Identifique o que a pessoa precisa consultar, decidir ou concluir e preserve esse percurso em cada largura.

## Encontrar as referências

1. Localize a SPEC do fluxo pelo [índice](../../../docs/specs/SPEC_INDEX.md#fluxos). Identifique o perfil, a etapa, o estado dos dados e a próxima ação autorizada. Consulte os [requisitos de interface](../../../docs/PRD.md#prd-6) e os [critérios de navegação e formulários](../../../docs/specs/SPEC_10_Interface.md).
2. No [Figma New SGI](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI), parta do frame desktop e procure o celular pelo [índice de fluxos do Figma](../../../docs/TRD.md#sgi-16-3). Confira o conteúdo, o estado e a ação nos dois frames. Por exemplo, na prévia conciliada do Rateio, o Gestor Geral vê “Pronto para confirmar” e pode “Confirmar versão” no [desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-23019) e no [celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-32801).
3. Se o par estiver incompleto ou o arquivo estiver inacessível, reutilize um padrão mobile do SGI para a mesma interação. Registre a referência disponível, a lacuna, a decisão e o motivo. Atribua aprovação de design somente quando houver uma decisão explícita para aquele caso.

## Adaptar o fluxo

Use os tokens e os estilos de texto da Biblioteca SGI 0.3. O [contrato visual](../../../docs/TRD.md#sgi-18), os [tokens locais](../../../app/tokens.css) e o [tema Tailwind](../../../app/globals.css) definem as escalas e os breakpoints.

- **Desktop, a partir de 1.200 px.** Organize navegação, dados e ações pela ordem de trabalho. Na área de trabalho completa, a barra lateral mede 236 px e o cabeçalho, 72 px.
- **Tablet, de 768 a 1.199 px.** Recolha a navegação. Use duas colunas quando os rótulos, valores e ações couberem com legibilidade.
- **Celular, até 767 px.** Reduza a densidade com uma coluna e ações empilhadas na ordem do fluxo. Use um menu com nome acessível. Mantenha todas as funções autorizadas alcançáveis por toque e teclado, inclusive as que aparecem sob o ponteiro no desktop.
- **Tabelas.** No celular, prefira registros com identidade, situação, valores e ações rotulados. Quando a comparação lado a lado exigir uma tabela, contenha a rolagem horizontal no componente e permita percorrê-lo por toque e teclado. A página deve caber na largura disponível.
- **Formulários e modais.** Preserve a ordem dos campos, os rótulos, as regras de validação e o preenchimento recuperável. Associe cada erro ao campo e foque o primeiro inválido. Ajuste o modal à área visível do celular e permita rolar seu conteúdo até a última ação. Contenha o foco no diálogo e devolva-o à origem ao cancelar ou fechar.

## Verificar no navegador

Abra a rota afetada e percorra o fluxo até a última ação em 1.360 × 900, em uma largura intermediária como 1.024 px e em 390 × 844. Com o fluxo em andamento, atravesse 767/768 e 1.199/1.200 px. Confira se busca, seleção, foco e edição sobrevivem às transições. São as faixas da [§ 18.9 do TRD](../../../docs/TRD.md#sgi-18-9).

- Exercite os estados aplicáveis de carregamento, lista vazia, filtro sem resultado, erro, nova tentativa e sucesso. Use textos longos e confira se filtros, mensagens, botões e a última ação continuam legíveis e alcançáveis, inclusive com barras fixas.
- Percorra o fluxo por teclado e toque. Verifique foco visível, alvos de 44 × 44 px, rótulos anunciados pelo leitor de tela, contraste e movimento reduzido. Em menu ou modal, teste Tab, Esc e o retorno do foco. Quando houver digitação no celular, abra o teclado virtual e confira o campo, o erro e a ação de continuar com o teclado aberto.
- Reaproveite o [Playwright do projeto](../../../playwright.config.ts) e os testes do fluxo. O [teste do Rateio](../../../tests/e2e/report.spec.ts) mostra como medir a largura da página, verificar tabela e cartões, exercitar filtros e usar axe. Use o build local e `npm run test:e2e`. Inspecione a tela renderizada nos tamanhos acima, inclusive os estados específicos da mudança.

## Checklist de saída

- [ ] Referências desktop e mobile do fluxo e estado, ou padrão adotado e motivo.
- [ ] Larguras de fato abertas no desktop, no tablet e no celular, incluindo os limites testados.
- [ ] Estados e interações exercitados em cada formato, com o resultado observado.
- [ ] Problemas corrigidos e resultado do reteste na largura em que ocorreram.
- [ ] Lacunas pendentes. Para cada verificação não executada, registre **não verificada** e o motivo. A conclusão exige evidência no desktop e no mobile.
