# Prestação de contas e devolução externa

Cada prancha mostra o frame original do Figma à esquerda e a aplicação em Chromium à direita. A viagem sintética usa autorização de R$ 100 e declara R$ 85 de uso. Os nomes de tela, as ações, a ordem dos cartões e os tokens seguem os pares da Biblioteca SGI 0.3. Os componentes da tarefa usam o cabeçalho do Financeiro, dois cartões no desktop e ações empilhadas no celular.

| Etapa | Nodes desktop e celular | Desktop 1.360 × 900 | Celular 390 × 844 |
| --- | --- | --- | --- |
| Informar uso parcial | 101:17560 / 101:18024 | [Entrada desktop](uso-1360.webp) | [Entrada celular](uso-390.webp) |
| Conferir sobra de R$ 15 | 101:17619 / 101:18081 | [Saldo desktop](saldo-1360.webp) | [Saldo celular](saldo-390.webp) |
| Registrar total devolvido fora do SGI | 101:17676 / 101:18137 | [Devolução desktop](devolucao-1360.webp) | [Devolução celular](devolucao-390.webp) |
| Verificar saldo regularizado | 101:17732 / 101:18191 | [Recibo desktop](devolvida-1360.webp) | [Recibo celular](devolvida-390.webp) |
| Conferir o excedente de R$ 10 | 101:17787 / 101:18245 | [Excedente desktop](excedente-1360.webp) | [Excedente celular](excedente-390.webp) |
| Confirmar uso zero | 101:11759 / 101:17058 | [Zero desktop](zero-1360.webp) | [Zero celular](zero-390.webp) |
| Confirmar uso integral | 101:11706 / 101:17006 | [Integral desktop](integral-1360.webp) | [Integral celular](integral-390.webp) |

O cabeçalho usa a referência do pedido e a data de saída quando a pessoa também pode consultar a prestação. A escrita isolada mostra beneficiário, código da verba e total autorizado. Em lugar dos atalhos de simulação, o operador informa o valor real e só vê o complemento quando tem concessão para decidir. O Financeiro pode registrar um total devolvido parcial, corrigir a declaração e consultar as revisões conforme seus direitos. A legenda do campo informa que o valor inclui devoluções anteriores. Antes do primeiro registro, o total devolvido aparece como “Sem registro”. O uso efetivo é a única origem de custo nesse fluxo.

A fila, o seletor de referência mínima, o histórico encadeado e a recuperação de uma revisão desatualizada derivam da fila de verbas da SPEC 15 e dos padrões de interface da SPEC 10. Os quatro agrupamentos do Figma fornecidos para a 16 não têm frames próprios para esses estados. A tela de confirmação exige verba aprovada ou ajustada mesmo quando o texto ilustrativo do protótipo indica que não houve decisão.

## Verificações executadas

O [Playwright](../../../tests/e2e/settlements.spec.ts) percorreu os sete estados em cada largura, com fontes locais e API simulada. O axe não apontou violações nas verificações WCAG 2 A/AA e 2.1 AA desses estados. O campo vazio recebeu foco ao tentar enviar. O valor “85,00” e o foco do campo foram preservados em 1.199, 1.200, 1.024, 768, 767, 390 e 1.360 px. A página manteve a largura disponível. O teste confirmou o uso, alcançou a ação de devolução por toque no celular e verificou o total de R$ 15,00 seguido do saldo de R$ 0,00.

Os [testes de componentes](../../../tests/settlements-ui.test.tsx) exercitam leitura e escrita isoladas, filtros, navegação por teclado no seletor, erro de revisão com recarga e preservação da entrada, complemento real da tela da 15 com HTTP controlado, correção incompatível, revogação e repetição após falha incerta. As evidências de sessão, gravação SQL e aceite hospedado estão na [matriz da SPEC](aceite.md).

No WebKit de um iPhone 17e simulado com iOS 26.5, o XCTest abriu o campo “Uso efetivo (R$)”, confirmou a presença do teclado nativo e digitou “85”. O campo permaneceu acima do teclado e o botão “Registrar uso” ficou alcançável. O cenário passou em 21/12/2026. O ensaio não incluiu aparelho físico. [Captura do simulador](teclado-ios.webp)

No Firefox ESR em desktop de 1.360 × 900, Orca, AT-SPI e eSpeak NG percorreram a apresentação do mesmo formulário. O leitor anunciou “Registrar uso push button.”. Ao confirmar o campo vazio, anunciou “Informe o uso efetivo, inclusive quando for zero.” e “Uso efetivo (R$) entry.”. Depois de digitar “85” e prosseguir pelo teclado, anunciou “Confirmar uso? heading level 1 clickable.”. O ensaio usou dados sintéticos e saída de áudio virtual.
