# Evidência local da SPEC 08

O ensaio percorre Cadastros com Auth e PostgreSQL do emulador, cookie de sessão do SGI e OTP administrativo entregue ao Mailpit. A empresa A tem um Admin e uma pessoa com gestão de projetos. A mesma identidade comum entra na empresa B com gestão de clientes em outra sessão Chromium. Os módulos de RH, Frota e Logística estão desligados nas empresas sintéticas.

## Referência visual

Cada comparação coloca o frame oficial à esquerda e a aplicação à direita. Os arquivos PNG preservam a captura original. O protótipo usa Diego Ramos e uma empresa demonstrativa. O ensaio usa a pessoa e a empresa da sessão autenticada.

| Tela | Comparações no emulador | Referências no Figma |
| --- | --- | --- |
| Cadastros da empresa | [Desktop](comparacao-cadastros-1360.webp) · [Celular](comparacao-cadastros-390.webp) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-15640) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-14908) |
| Novo projeto externo | [Desktop](comparacao-novo-projeto-1360.webp) · [Celular](comparacao-novo-projeto-390.webp) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-15786) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-15045) |
| Tipos e propriedade | [Desktop](comparacao-tipos-e-propriedade-1360.webp) · [Celular](comparacao-tipos-e-propriedade-390.webp) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-16125) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-15369) |
| Município por nome e UF | [Desktop](comparacao-municipio-por-nome-1360.webp) · [Celular](comparacao-municipio-por-nome-390.webp) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-16224) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-15463) |

O hub substitui o atalho demonstrativo P-104 pela consulta de projetos e oferece a consulta de clientes para manutenção. A personalização veicular usa os exemplos inéditos Furgão e Consórcio. A pesquisa municipal apresenta os homônimos devolvidos pela base do IBGE e permite restringi-los por UF.

## Reprodução

Com o emulador, a função local de autenticação, a allowlist de caixas sintéticas e o servidor Next preparados conforme o [guia de autenticação](../../autenticacao.md), executar o comando na raiz com a mesma origem usada pelo Next.

```sh
SGI_APP_ORIGIN=http://127.0.0.1:3188 node scripts/directory-check.ts --catalogs
```

O roteiro recusa origens diferentes do loopback e suspende as duas empresas sintéticas ao terminar. Medições de largura e capturas de Chromium não verificam dispositivo físico, teclado virtual de sistema ou anúncio por leitor de tela. Essas três verificações requerem uma sessão própria.

## Resultado de 21/12/2026

O roteiro terminou com código 0. No Chromium, cinco estados passaram em 390, 767, 768, 1.024, 1.199, 1.200 e 1.360 px. As dez análises axe nos dois extremos terminaram sem violações. O ensaio mediu transbordamento e alvos dos botões a cada largura e verificou hover e cursor no desktop. No primeiro ensaio do novo projeto, axe apontou divergência entre a cópia visível e o nome acessível de “Verificar código”. O botão passou a usar seu texto completo e o segundo ensaio passou nas duas larguras. [Duplicidade em 1.360 px](codigo-duplicado-1360.png) · [Duplicidade em 390 px](codigo-duplicado-390.png)

| Verificação | Resultado observado |
| --- | --- |
| Escopo de empresa e grant | O Admin de A e a gestora de clientes de B receberam 404 ao abrir o cliente alheio. Em A, o gestor de projetos recebeu 403 na lista administrativa de clientes e na gestão veicular. Em B, houve 403 na lista de projetos e na consulta municipal com finalidade de unidade. A referência a um cliente de B no projeto de A recebeu 422. |
| Identidade do projeto | O gestor gravou P-104 para Vale, Renova e Interno. Os três IDs retornados foram distintos. O código normalizado repetido em Vale recebeu 409. Marcar Interno limpou e desabilitou cliente. Ao desmarcar e tentar salvar, o foco voltou ao cliente obrigatório. |
| Opções veiculares | O Admin salvou Furgão e Consórcio, confirmou a desativação de Furgão e conferiu a indicação Inativa. A lista ofereceu os dois catálogos separadamente. |
| Municípios | A pesquisa encontrou Bom Jesus, aplicou os filtros PI e RS, selecionou pelos controles de teclado e mostrou os códigos 2201903 e 4302303. A conclusão retornou aos cadastros. |

O botão de busca do cliente amplia o controle de seleção do Figma. A consulta de municípios inclui filtro de UF e código para desambiguação. O painel de apoio descreve a consulta do catálogo da empresa. A futura sugestão municipal por unidade pertence à SPEC 11. As capturas registram essa adaptação e a lista real de opções na área de personalização.
