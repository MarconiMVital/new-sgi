# Diálogo de documento · SPEC 09

Em 21/12/2026, o Chromium local abriu o componente da aplicação em uma montagem exclusiva de teste. Os links mostram o diálogo do Figma à esquerda e o componente renderizado à direita. A comparação usa um título e um nome de arquivo longo sintéticos. O texto de formatos e limite, a seleção visível e o foco do campo atendem A54. O nome pode ocupar mais de uma linha e ampliar o diálogo.

| Formato | Referência | Evidência |
| --- | --- | --- |
| Desktop, 1.360 × 900 | [Diálogo no Figma](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=38-11379) | [Comparação desktop](./comparacao-dialogo-1360.webp) |
| Celular, 390 × 844 | [Diálogo no Figma](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=38-15479) | [Comparação celular](./comparacao-dialogo-390.webp) |

O [teste Playwright](../../../tests/e2e/files.spec.ts) abre o seletor com Enter, preenche o título, escolhe o arquivo e atravessa 1.360, 1.199, 1.200, 1.024, 768, 767 e 390 px com foco e seleção preservados. Em todas as larguras verificou o cancelamento acessível na área visível e o alvo de ao menos 44 px. Em 1.360 e 390 px o axe retornou zero violações. O teste também verificou o progresso, a inspeção pendente, a consulta seguinte e a entrega da referência aprovada ao formulário, além do retorno do foco ao fechar por Esc.

A montagem intercepta as respostas da API e da transferência com dados sintéticos. Mede o comportamento do componente no navegador. O teste com Auth, Storage e inspeção reais tem evidência própria. A ficha veicular, a lista de documentos e o histórico entram na SPEC 11. O uso de leitor de tela, dispositivo físico e teclado virtual permanece não verificado nesta execução.
