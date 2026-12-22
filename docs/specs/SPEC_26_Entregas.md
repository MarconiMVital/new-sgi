# Consulta, exportação e entrega protegida do par de relatórios

**Stage:** 4<br>
**Depends on:** [Revisão de relatórios sobrepostos e preservação das versões](./SPEC_24_Revisoes.md), [Confirmação do endereço corporativo do Financeiro](./SPEC_25_Destino_Corporativo.md)<br>
**Source:** [PRD F03](../PRD.md#f03) · [PRD F05](../PRD.md#f05) · [PRD § 6](../PRD.md#prd-6) · [PRD § 7](../PRD.md#prd-7) · [RN08](../PRD.md#rn08), [RN09](../PRD.md#rn09), [RN11](../PRD.md#rn11) · TRD [§ 4.5](../TRD.md#sgi-4-5), [§ 4.6](../TRD.md#sgi-4-6), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.6](../TRD.md#sgi-5-6), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.3](../TRD.md#sgi-8-3), [§ 9.2](../TRD.md#sgi-9-2), [§ 11.2](../TRD.md#sgi-11-2), [§ 12.2](../TRD.md#sgi-12-2), [§ 12.3](../TRD.md#sgi-12-3), [§ 18.11](../TRD.md#sgi-18-11) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-20121) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-20818) · [Índice](./SPEC_INDEX.md#fluxo-26)

## 1. Business Rules

1. Exibir período, identificação e versão do relatório, moeda, situação, valores por projeto e totais. Gerar o PDF e o XLSX do mesmo conteúdo congelado, com os mesmos centavos da prévia confirmada. Verificar os dois arquivos antes da entrega.
2. Em cada confirmação e revisão do SGI, registrar uma obrigação por pessoa elegível e versão em `deliveries`. Verificar o vínculo com setor marcado como Financeiro e a conta ativa, verificada e habilitada ao login na própria empresa. Dispensar sessão aberta.
3. Usar somente o e-mail corporativo verificado. Reavaliar os vínculos e a revisão do endereço antes de enviar ou repetir. Agrupar por empresa, versão e destino, preservando autorizações individuais em `report_delivery_access`. Sinalizar falta de endereço, verificação ou destinatário.
4. Na espera pela confirmação do endereço, aplicar a confirmação por OTP próprio da § 7.6, sem anexos, link ou tentativa consumida. Encerrar a obrigação na perda de elegibilidade. Não redirecionar entregas concluídas.
5. Enviar os dois anexos juntos. Somente se o par exceder o limite após compactação sem perda, emitir acesso temporário autenticado ao mesmo par. Exigir ambos íntegros e autorização vigente ao abrir, baixar qualquer formato ou retomar.
6. Conservar falhas e resultados separados da confirmação. No acompanhamento da versão, mostrar o modo, a situação agregada e a integridade do par. Registrar tentativas, aberturas, downloads e negativas sem expor segredos.
7. Aplicar limites de ensaio de 3.500.000 bytes em cada arquivo e 18.000.000 bytes na mensagem MIME completa após codificação. Verificar na API HTTPS da Brevo e na mensagem entregue o menor limite aplicável por dimensão. Se o excesso persistir após compactação sem perda, enviar somente o link para o par íntegro. Outra falha não autoriza essa exceção.
8. Fixar a validade em 7 dias (168 horas) desde a emissão, sem renovar por uso ou reenvio. Exigir login do titular e elegibilidade atual em toda abertura, download e intervalo de bytes. Informar expiração e recusar no instante do vencimento ou antes, se revogado.
9. Enviar pelo remetente comum verificado no gratuito somente para testes isolados. Usar `relatorios@` apenas após contratar o plano pago. Conservar a versão e os dois originais pelo prazo de guarda, independentemente da validade do acesso excepcional.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- O Admin pode conceder `report.read` a grupos de qualquer setor. Sinalizar contas do Financeiro sem leitura. Somente o Gestor Geral com `allocation.manage` exporta pelo módulo e acompanha a distribuição.
- Participar da distribuição independe de `report.read` e `allowance.decide`. O acesso excepcional do destinatário autenticado limita-se aos dois arquivos da entrega e não abre a consulta geral.

## 3. Acceptance Criteria

### Versão e seleção dos destinatários

- [ ] [**A16**](../PRD.md#a16) · Para a confirmação e para uma revisão, comparar na tela, no PDF e no XLSX todos os projetos, parcelas, totais, período e versão. Alterações posteriores do cadastro não afetam os arquivos anteriores.
- [ ] [TRD § 18.11](../TRD.md#sgi-18-11) · Em relatório com quebra de página, o PDF mantém cabeçalhos, moeda e situação textual sem cortar valores. No XLSX, texto de usuário que começa por sinal de igual continua sendo dado e não fórmula.
- [ ] [**A27**](../PRD.md#a27) · Uma conta de outro setor com `report.read` abre o relatório confirmado sem entrar na lista de envio. Ela não consegue exportar nem acompanhar a entrega pelo módulo.
- [ ] [**A27**](../PRD.md#a27) · Com conta ativa e verificada do Financeiro em A, endereço confirmado, sem sessão e sem permissão de leitura, a pessoa recebe o par da versão de A mesmo assim.
- [ ] [**A27**](../PRD.md#a27) · Excluir colaborador sem conta, login inativo ou não verificado, conta apenas de B e leitor de outro setor. Não usar e-mail de acesso como alternativa ao destino ausente ou pendente.
- [ ] [**A27**](../PRD.md#a27) · Com duas contas elegíveis no mesmo destino verificado, enviar uma mensagem por versão e preservar os dois vínculos. Mudar o setor de uma antes da nova tentativa retira somente essa autorização.
- [ ] [**A27**](../PRD.md#a27) · Se ninguém estiver elegível, a versão permanece confirmada e o acompanhamento indica ausência de destinatário, sem envio alternativo. A leitura comum não abre a lista de endereços nem os estados internos.
- [ ] [**A23**](../PRD.md#a23) · A consulta de histórico autorizada exibe o fechamento preservado. A migração não dispara distribuição nem recalcula arquivos.

### Falhas e limite de transporte

- [ ] [TRD § 12.2](../TRD.md#sgi-12-2) · Falha ao gerar um formato impede qualquer envio, inclusive link. Ao recuperar, usar a mesma versão e verificar os dois resumos de integridade antes de liberar o par.
- [ ] [**A53**](../PRD.md#a53) · Se compactar bastar, continuar com anexos. Se exceder a capacidade mesmo depois, registrar o motivo e enviar um link autenticado para somente PDF e XLSX daquela versão.
- [ ] [**A53**](../PRD.md#a53) · Um destinatário elegível sem `report.read` entra no SGI, baixa os dois arquivos permitidos e não consegue trocar versão, relatório ou formato. Um terceiro com o link é recusado.
- [ ] [**A53**](../PRD.md#a53) · Link vencido, mudança de endereço, saída do setor e perda de acesso impedem a próxima abertura e a continuação de transferência. Cada resultado é registrado sem o segredo.
- [ ] [**A53**](../PRD.md#a53) · Se o XLSX estiver indisponível, a abertura do PDF pelo link também é bloqueada. A íntegra do mesmo par precisa ser restabelecida antes da retomada.
- [ ] [**A26**](../PRD.md#a26) · Um leitor de B não abre nenhuma versão interna de A. O Gestor Geral de A consulta os estados agregados da própria versão sem expor dados individuais.

### Tamanho, validade e revogação

- [ ] [TRD § 12.3](../TRD.md#sgi-12-3) · Validar PDF e XLSX separadamente no teto de 3.500.000 bytes e um byte acima. No ensaio isolado do MIME já codificado, validar 18.000.000 e 18.000.001 bytes. Com os dois limites atendidos e aceitos pela rota, usar anexos.
- [ ] [**A53**](../PRD.md#a53) · Simular excesso em um único arquivo e, separadamente, no MIME. Se persistir após compactação, entregar por link restrito ao par, sem anexo parcial. Uma falha de envio de outra natureza mantém a entrega para tratamento.
- [ ] [**A53**](../PRD.md#a53) · Abrir o link um segundo antes de completar 168 h não renova a validade. Na expiração, o download e o próximo intervalo de bytes falham. Revogar antes também nega acesso. Os arquivos continuam íntegros no histórico autorizado.

## 4. Open Questions

None.
