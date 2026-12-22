# Busca nacional de municípios · 22/12/2026

O Chromium abriu o build local da candidata contra Auth, API e PostgreSQL do Supabase em Colima. O Mailpit local recebeu o OTP administrativo. O percurso usou duas empresas sintéticas, uma sessão de Admin e duas sessões da mesma identidade com concessões de gestão diferentes. O catálogo continha 5.571 códigos IBGE.

| Cenário | Resultado observado |
| --- | --- |
| Ordem nacional para “Bom Jesus” | O listbox mostrou PI, RN, PB, SC e RS, nessa ordem. Comparamos as cinco primeiras posições e verificamos que o sexto nome era parcial em 1.360, 1.199, 1.200, 1.024, 767, 768 e 390 px. |
| Seleção por UF | PI e RS puderam ser filtrados e selecionados pelo teclado. A consulta mostrou os códigos 2201903 e 4302303, respectivamente. |
| Gravação em 390 × 844 | O Admin abriu duas vezes o formulário de filial. Em cada busca nacional escolheu um homônimo, salvou a unidade e consultou o registro em nova requisição autenticada. Os dois códigos gravados corresponderam às escolhas. |
| Empresas e escopo de projeto | Os três destinos do projeto, dois clientes diferentes e o catálogo interno, aceitaram o mesmo código. A repetição normalizada no mesmo cliente recebeu 409. As duas empresas obtiveram 404 ao consultar o cliente alheio. Os gestores exerceram apenas as ações concedidas. |

A base da rodada é `8ea6d8fb84e2409c19d6ab3c1ea04db43a0b5cef`. As duas capturas mostram a candidata no emulador. O teste de SQL cobre ordenação, cursores e páginas sucessivas. A pesquisa nacional anterior por código IBGE retornava 1501576 primeiro. [Desktop](bom-jesus-regressao-1360.webp) · [Celular simulado](bom-jesus-regressao-390.webp) · [SQL](../../../supabase/tests/municipality_relevance.sql)

Para repetir com as fixtures locais, usar o build da candidata na origem de loopback, o emulador e a função Auth com as caixas sintéticas do projeto. Executar `SGI_APP_ORIGIN=http://127.0.0.1:3188 node scripts/directory-check.ts --catalogs --regression`. As capturas desta execução ficam em `artifacts/regressao-08-16/cadastros-local/`. [Roteiro de interface](../../../scripts/catalogs-visual.ts)
