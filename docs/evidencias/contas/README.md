# Contas e troca de e-mail

As capturas mostram dados sintéticos em Chromium local a 1.360 × 900 e 390 × 844. A tabela alinha cada estado à sua referência no Figma.

| Estado | Desktop | Celular | Figma |
| --- | --- | --- | --- |
| Usuários da empresa | [Captura](usuarios-1360.png) | [Captura](usuarios-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-18886) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-31061) |
| Detalhe da conta | [Captura](detalhe-da-conta-1360.png) | [Captura](detalhe-da-conta-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-18974) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-31096) |
| Vincular conta | [Captura](vincular-conta-1360.png) | [Captura](vincular-conta-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-19150) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-31190) |
| Criar pelo colaborador | [Captura](criar-conta-1360.png) | [Captura](criar-conta-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=98-10857) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=98-15265) |
| Conta vinculada | [Captura](conta-vinculada-1360.png) | [Captura](conta-vinculada-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-19238) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-31237) |
| Alterar e-mail de acesso | [Captura](alterar-email-1360.png) | [Captura](alterar-email-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21494) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21837) |
| Verificação solicitada | [Captura](verificacao-solicitada-1360.png) | [Captura](verificacao-solicitada-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21544) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21884) |
| Confirmar novo e-mail | [Captura](confirmar-endereco-1360.png) | [Captura](confirmar-endereco-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21591) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21929) |
| E-mail verificado | [Captura](email-verificado-1360.png) | [Captura](email-verificado-390.png) | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21642) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21979) |

## Percursos

Com a sessão de Admin, o Chromium navegou pela lista e pelo detalhe, selecionou um colaborador para vínculo e criou uma conta a partir de um cadastro existente. A confirmação aparece depois que o provisionamento termina. O mesmo percurso abriu a conta de outra pessoa, solicitou a troca e verificou que apenas o endereço mascarado aparece na confirmação administrativa. O servidor Next.js, o Supabase, o Auth, a Edge Function e o Mailpit executaram no emulador. O roteiro mede alvos de toque dos botões, hover, cursor e largura da página, e roda axe nos dois tamanhos de referência. [Roteiro administrativo](../../../scripts/accounts-visual.ts)

Na tela do titular, o teste manteve a digitação ao redimensionar a janela, submeteu o código pelo teclado e passou pela definição de senha até o estado verificado. As respostas de Auth e o código da captura são sintéticos. O teste também acessou a rota administrativa sem sessão e verificou o redirecionamento e a resposta 401 da API real. [Teste do titular](../../../tests/e2e/accounts.spec.ts)

As medidas de responsividade abrangem 390, 767, 768, 1.024, 1.199, 1.200 e 1.360 px. O navegador verificou ausência de rolagem horizontal e o axe concluiu suas verificações sem violações nas telas administrativas e na confirmação do titular. A verificação em aparelho físico e a escuta por leitor de tela continuam pendentes.

## Comparação com o Figma

A lista usa tabela no desktop e registros empilhados no celular, com os atalhos administrativos depois da lista. Os formulários administrativos e a confirmação pública colocam a explicação complementar ao lado no desktop e abaixo das ações no celular. O campo único do titular agrupa os seis algarismos e aceita colagem.

As telas usam a navegação dos módulos disponíveis no SGI e exibem os colaboradores e grupos da empresa de teste. A lista inclui filtros e paginação quando houver outra página. A confirmação pública informa o prazo e oferece reenvio. A decisão de pedir senha vem do resultado da verificação do código. O texto público não antecipa detalhes da conta ou da empresa presentes na ilustração do Figma.
