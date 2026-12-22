# Confirmação do endereço corporativo do Financeiro

**Stage:** 4<br>
**Depends on:** [Contas de acesso e troca de e-mail de login](./SPEC_06_Contas.md), [Navegação, formulários e estados acessíveis](./SPEC_10_Interface.md)<br>
**Source:** [PRD F03](../PRD.md#f03) · [PRD F04](../PRD.md#f04) · [PRD § 7](../PRD.md#prd-7) · [RN01](../PRD.md#rn01), [RN11](../PRD.md#rn11) · TRD [§ 4.2](../TRD.md#sgi-4-2), [§ 5.2](../TRD.md#sgi-5-2), [§ 7.5](../TRD.md#sgi-7-5), [§ 7.6](../TRD.md#sgi-7-6), [§ 11.2](../TRD.md#sgi-11-2), [§ 17.1](../TRD.md#sgi-17-1) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21680) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-22016) · [Índice](./SPEC_INDEX.md#fluxo-25)

## 1. Business Rules

1. Separar a verificação do destino de relatórios da verificação do login. Cadastrar o colaborador não inicia envio. Usar o endereço corporativo vigente da própria pessoa na empresa, sem aceitar troca de destinatário na confirmação.
2. Vincular a confirmação à revisão do endereço. Ao alterar o cadastro, cancelar a validade de códigos e autorizações de download anteriores. Em caixa compartilhada, exigir confirmação de cada vínculo separadamente.
3. O próprio titular autenticado solicita um OTP de 6 dígitos enviado ao endereço corporativo atual. Usar finalidade própria, validade de 10 minutos, até 5 tentativas, reenvio após 60 segundos e uso único (§ 7.5).
4. Depois da confirmação, reavaliar apenas entregas devidas. Uma verificação não cria sessão, conta, redistribuição histórica ou permissão e não muda o login ou a senha.
5. A empresa deve restringir a caixa compartilhada aos titulares elegíveis. O acesso externo à caixa não substitui a verificação individual no SGI. Identificar o endereço mascarado na tela de confirmação.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Permitir a ação ao titular da conta interna ativa, verificada, habilitada para login e vinculada ao Financeiro da empresa em sessão, mesmo sem `report.read` ou `allowance.decide`.
- RH e Admin mantêm o cadastro segundo a § 6, sem confirmar por outra pessoa. Conferir acesso, setor e endereço desde a solicitação até a conclusão. Não enviar código a quem não possui acesso ao sistema nessa empresa.

## 3. Acceptance Criteria

### Elegibilidade e vínculo

- [ ] [**A27**](../PRD.md#a27) · Um colaborador do Financeiro sem conta, com acesso inativo ou somente em outra empresa não recebe mensagem. A falta de endereço na própria conta elegível indica correção cadastral.
- [ ] [**A27**](../PRD.md#a27) · Uma conta elegível sem concessão de leitura consegue confirmar o próprio endereço. A consulta aos relatórios do módulo continua negada e o e-mail de login permanece inalterado.
- [ ] [**A27**](../PRD.md#a27) · Duas pessoas compartilham o endereço. Confirmá-lo para uma não confirma o vínculo da segunda, inclusive se ambas pertencerem à mesma empresa.
- [ ] [**A53**](../PRD.md#a53) · Trocar o endereço invalida a autorização do link anterior. Revalidar a nova revisão só libera a avaliação das entregas que permanecem devidas.

### Confirmação por OTP próprio (S5)

- [ ] [TRD § 7.6](../TRD.md#sgi-7-6) · Uma sessão válida solicita o código para o destino cadastrado. Manipular o endereço, a empresa, o colaborador ou a conta não redireciona o envio. Repetir o mesmo comando não envia outra mensagem.
- [ ] [TRD § 7.6](../TRD.md#sgi-7-6) · Uma solicitação sem sessão ou de outro setor não inicia a verificação. O código só é enviado ao endereço cadastrado em sua revisão vigente.
- [ ] [TRD § 7.5](../TRD.md#sgi-7-5) · Aceitar código de seis dígitos com zero inicial. Reenvio aos 59 segundos é recusado e aos 60 é permitido, invalidando o anterior. Aos 10 minutos ou após cinco erros o código já não confirma.
- [ ] [TRD § 7.6](../TRD.md#sgi-7-6) · Recusar código administrativo, da recuperação, já usado ou vinculado à revisão antiga. Com duas confirmações simultâneas válidas, somente uma consome o código.
- [ ] [TRD § 7.6](../TRD.md#sgi-7-6) · A saída do Financeiro entre pedido e validação impede concluir. Na auditoria, conferir vínculo, revisão, instante, responsável e resultado sem registrar o código ou endereço em claro.
- [ ] [**A27**](../PRD.md#a27) · Na sequência de alteração de A para B e de volta a A, recusar os códigos de revisões antigas. Confirmar a revisão atual não redistribui o histórico nem altera a verificação de outro titular da mesma caixa.

## 4. Open Questions

None.
