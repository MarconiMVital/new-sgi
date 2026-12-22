# Diálogo de documento · SPEC 09

Em 21/12/2026, o Chromium local abriu o componente da aplicação em uma montagem exclusiva de teste. Os links mostram o diálogo do Figma à esquerda e o componente renderizado à direita. A comparação usa um título e um nome de arquivo longo sintéticos. O texto de formatos e limite, a seleção visível e o foco do campo atendem A54. O nome pode ocupar mais de uma linha e ampliar o diálogo.

| Formato | Referência | Evidência |
| --- | --- | --- |
| Desktop, 1.360 × 900 | [Diálogo no Figma](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=38-11379) | [Comparação desktop](./comparacao-dialogo-1360.webp) |
| Celular, 390 × 844 | [Diálogo no Figma](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=38-15479) | [Comparação celular](./comparacao-dialogo-390.webp) |

O [teste Playwright](../../../tests/e2e/files.spec.ts) abre o seletor com Enter, preenche o título, escolhe o arquivo e atravessa 1.360, 1.199, 1.200, 1.024, 768, 767 e 390 px com foco e seleção preservados. Em todas as larguras verificou o cancelamento acessível na área visível e o alvo de ao menos 44 px. Em 1.360 e 390 px o axe retornou zero violações. O teste também verificou o progresso, a inspeção pendente, a consulta seguinte e a entrega da referência aprovada ao formulário, além do retorno do foco ao fechar por Esc.

A montagem intercepta as respostas da API e da transferência com dados sintéticos. Mede o comportamento do componente no navegador. O teste com Auth, Storage e inspeção reais tem evidência própria. A ficha veicular, a lista de documentos e o histórico entram na SPEC 11. O uso de leitor de tela, dispositivo físico e teclado virtual permanece não verificado nesta execução.


## Revalidação de acesso · regressão integrada de 22/12/2026

| SPEC e prioridade | Cenário | Antes | Depois | Ambiente e evidência |
| --- | --- | --- | --- | --- |
| 09 e 11 · P1 | Devolver o foco com upload parcial ou inspeção pendente | A revalidação cancelou a reserva nos dois casos. Uma resposta de reserva recebida depois da pausa também não chegou ao formulário. Três regressões falharam no Vitest sobre a base da SPEC 16. | O modal fecha durante a checagem. Após reautorizar, um arquivo retoma do offset confirmado de 6 MiB e outro volta à consulta de inspeção com a chave anterior. Uma reserva e uma referência por anexo, zero cancelamentos. | [Workspace e diálogo no Vitest](../../../tests/files-ui.test.tsx) e [Chromium local](../../../tests/e2e/files.spec.ts) em 1.360 × 900 e 390 × 844. Transporte, inspeção, visibilidade da aba e resposta de autorização simulados. Rede offline/online pelo contexto Playwright. |
| 09 e 11 · regressão | Perda de direitos e cancelamento | A desmontagem já cancelava a tentativa. | Revogação, logout e troca de empresa encerram a reserva pendente. Cancelar durante a reserva invalida a resposta tardia. Uma checagem antes de reservar preserva a seleção e devolve o foco ao campo após verificar o acesso. | [Vitest com serviços simulados](../../../tests/files-ui.test.tsx). |
| 09 · regressão visual | Abrir pelo teclado, escolher arquivo, atravessar limites de layout e fechar por Esc | Comportamento já coberto na SPEC 09. | O teste anterior passou em 1.360, 1.200, 1.199, 1.024, 768, 767 e 390 px, com retorno de foco, sem overflow de página e sem violações do axe nas duas larguras principais. | [Montagem Playwright](../../../tests/e2e/files.spec.ts) local. O percurso novo também usa ponteiro no desktop e toque em 390 px. |

No reteste de 390 px, o XHR do último PATCH recebeu erro antes do evento de rede offline. O primeiro ajuste mantinha o botão “Tentar novamente”, mas deixava o anexo parado após a checagem de acesso. O teste no Chromium e o de componente falharam nessa ordem. Após a correção, a tentativa guarda a falha de conexão e aguarda a próxima autorização antes de consultar o offset real. Uma resposta de limite de chamadas continua aguardando a ação do usuário.

O ensaio acima usou o código do workspace e do diálogo da aplicação. A referência de base é o merge `8ea6d8f`. O ambiente hospedado tem recibo próprio. A diferença entre a versão da Edge usada em uma execução histórica e a versão ativa no inventário exige conferir o código ou seu checksum para avaliar equivalência. As leituras das duas versões, o método de validação interna e a chegada dos avisos de frota em Dev constam na [matriz da SPEC 11](../frota/aceite.md). O aparelho físico e o leitor de tela ficaram sem ensaio nesta montagem.


### Build local autenticado com Supabase local

Em 22/12/2026, `node scripts/files-local.ts --content --resume` passou na worktree da regressão, baseada em `8ea6d8f`. O script criou uma empresa, uma conta de frota e um veículo sintéticos no Supabase local do Colima. O Chromium abriu a ficha servida pelo build Next.js em loopback. O teste encaminhou as chamadas TUS ao handler Deno executado para esse ensaio. O BFF, Auth, PostgreSQL, Storage, a validação interna e a vinculação executaram seus contratos reais. A matriz integrada registra o SHA da candidata.

| SPEC e status | Cenário e resultado observado |
| --- | --- |
| 09/11 · P1 · corrigido | No desktop 1.360 × 900, o Storage aceitou a primeira parte de 6 MiB de um PNG de 10.000.000 bytes. Na repetição com o build final, o teste reteve a segunda requisição antes de enviá-la ao handler, interrompeu o PATCH e aguardou o botão “Tentar novamente”. Só então desligou a rede do navegador, reproduzindo o erro de transporte anterior ao evento offline. A ficha ocultou o diálogo. De volta à rede, o HEAD retornou 6 MiB e o cliente concluiu somente os bytes restantes. O worker aprovou o arquivo e o escritor vinculou o documento na mesma ficha. Uma reserva, zero cancelamentos e uma associação. |
| 09/11 · P1 · corrigido | No celular emulado 390 × 844, outro anexo recebeu 202. A rede do navegador ficou offline, o modal fechou e o worker aprovou o PNG. Ao voltar a conexão, a mesma sessão revalidou o acesso e retomou a conclusão. Um HEAD inicial, um PATCH, uma reserva, zero cancelamentos e uma associação. |
| 09/11 · regressão · confirmado sem mudança | O veículo foi transferido com o mesmo município. A tentativa de substituir o certificado por texto renomeado para PNG foi recusada. A versão seguinte, válida, preservou os bytes e metadados da anterior. O BFF entregou HEAD 200, faixas de até 2 MiB com 206 e prévia PNG após autorização. O digest do original foi preservado. A revogação da leitura e o logout bloquearam os acessos seguintes. |

Os [passos de TUS, inspeção e vínculo](../../../scripts/files-local.ts) e o [percurso do navegador com interrupção controlada](../../../scripts/files-resume-local.ts) usam somente destinos locais. Este ensaio não emite recibo de `sgi-dev`, Preview hospedada ou aparelho físico.
