# Contas de acesso e troca de e-mail de login

**Stage:** 2<br>
**Depends on:** [Primeiro acesso, login e recuperação de senha](./SPEC_02_Autenticacao.md), [Unidades, setores e colaboradores](./SPEC_05_Colaboradores.md)<br>
**Source:** [PRD F04](../PRD.md#f04) · [PRD § 4](../PRD.md#prd-4) · [RN01](../PRD.md#rn01), [RN11](../PRD.md#rn11) · TRD [§ 4.2](../TRD.md#sgi-4-2), [§ 5.3](../TRD.md#sgi-5-3), [§ 7.2](../TRD.md#sgi-7-2), [§ 7.6](../TRD.md#sgi-7-6), [§ 8.4](../TRD.md#sgi-8-4), [§ 11.2](../TRD.md#sgi-11-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21494) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-21837) · [Índice](./SPEC_INDEX.md#fluxo-06)

## 1. Business Rules

1. Vincular `accounts` a um único colaborador e à identidade correta na empresa. Uma mesma identidade pode ter contas distintas em empresas diferentes. Impedir uma segunda conta da pessoa ou da mesma identidade na empresa.
2. Depois da configuração inicial, criar usuários somente pelo fluxo administrativo. Não associar pessoas por mera coincidência de nome ou de e-mail do legado.
3. Manter uma troca de login pendente por conta em `account_identity_changes`. Preservar o vínculo antigo até a verificação do novo endereço pelo próprio titular. Se a identidade de destino for nova, concluir a definição de senha.
4. Ao efetivar a troca, manter o identificador da conta, o colaborador, os grupos, o histórico, a autoria e o e-mail corporativo. Encerrar somente as sessões da conta alterada. Expiração ou conflito preserva o vínculo anterior.
5. Sinalizar ao Admin as contas do Financeiro sem direito de consulta a relatórios. O aviso não concede o direito automaticamente.
6. A confirmação do login não verifica o e-mail corporativo. No Financeiro, somente o próprio titular autenticado confirma o destino vigente por OTP independente. A alteração desse destino invalida sua confirmação e as autorizações da revisão anterior.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- O Admin da própria empresa cria, ativa e desativa contas e inicia a troca. Proteger o último Admin. RH e Superadmin não possuem essa gestão no funcionamento corrente.
- O titular confirma o novo destino de login. O Admin acompanha a situação sem receber o código do titular.

## 3. Acceptance Criteria

- [ ] [**A05**](../PRD.md#a05) · Duas tentativas de conceder acesso à mesma pessoa geram no máximo uma conta na empresa. Uma conta inativa não autoriza criar uma segunda para contornar o vínculo.
- [ ] [**A25**](../PRD.md#a25) · Ao cadastrar em B o mesmo login já associado a A, exigir verificação em B e manter os vínculos e a senha de A.
- [ ] [**A35**](../PRD.md#a35) · Um colaborador cadastrado pelo RH só consegue iniciar a ativação depois que o Admin criar a conta correspondente.
- [ ] [**A56**](../PRD.md#a56) · Iniciar a troca em A sem concluir a confirmação mantém o acesso anterior. A tentativa de confirmar depois de expirar não altera a conta.
- [ ] [**A56**](../PRD.md#a56) · Confirmar a troca em A invalida a sessão antiga de A, preserva a de B e conserva autorias, permissões e endereço corporativo.
- [ ] [TRD § 7.6](../TRD.md#sgi-7-6) · Uma identidade já vinculada a outra conta da mesma empresa não pode substituir o login. A recusa não revela vínculos em outras empresas.
- [ ] [TRD § 5.3](../TRD.md#sgi-5-3) · O Admin enxerga o aviso de ausência de consulta no Financeiro. A conta permanece sem `report.read` até receber a permissão por grupo.
- [ ] [**A27**](../PRD.md#a27) · Mesmo com login verificado, o titular com destino corporativo pendente não recebe o par de arquivos até a confirmação específica. Confirmar o login de outra empresa não altera esse estado.

## 4. Open Questions

None.
