# Exclusão lógica e consulta à auditoria da frota

**Stage:** 4<br>
**Depends on:** [Atribuição de transporte, uso por projeto e término da viagem](./SPEC_13_Transportes.md), [Registro de manutenção executada e de seu custo](./SPEC_19_Manutencoes.md)<br>
**Source:** [PRD F02](../PRD.md#f02) · [PRD F04](../PRD.md#f04) · [PRD § 7](../PRD.md#prd-7) · [RN05](../PRD.md#rn05), [RN10](../PRD.md#rn10), [RN11](../PRD.md#rn11), [RN14](../PRD.md#rn14) · TRD [§ 4.3](../TRD.md#sgi-4-3), [§ 4.6](../TRD.md#sgi-4-6), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.3](../TRD.md#sgi-5-3), [§ 5.5](../TRD.md#sgi-5-5), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.2](../TRD.md#sgi-8-2), [§ 11.2](../TRD.md#sgi-11-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-12180) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-17991) · [Índice](./SPEC_INDEX.md#fluxo-20)

## 1. Business Rules

1. Conservar em `audit_events` toda criação, edição e exclusão veicular ou de manutenção. Incluir documentos, placas, unidades, projetos, serviços, custos, planos, limites e leituras. Registrar empresa, usuário, ação, alvo, veículo, antes e depois, revisão, motivo aplicável e instante real.
2. Para exclusão lógica, identificar alvo e consequências, exigir motivo, confirmação e revisão atual. Retirar o registro da operação corrente e preservar histórico, vínculos, documentos, versões e trilha de auditoria.
3. Impedir exclusão de veículo alocado a viagem futura aprovada ou em andamento até a substituição ou liberação. A exclusão não cancela manutenções anteriores. Excluir manutenção recalcula o ciclo pertinente e sinaliza as revisões financeiras devidas.
4. Na exclusão por terceiro, notificar o Gestor Geral em ambos os canais, inclusive na matriz. Unificar com o evento de alteração local. Quando o próprio titular excluir, manter a auditoria sem autoaviso. Na vacância, conservar entregas pendentes.
5. Manter a auditoria pelo mesmo prazo do registro auditado. Conservar frota e serviços durante o contrato e pelo prazo legal aplicável. Preservar as evidências sob guarda e aplicar a regra fiscal ou contábil aos comprovantes vinculados.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Exigir `fleet.delete` na empresa para excluir veículo e `service.delete` na empresa ou filial atual para excluir manutenção. Os grupos recebem cada direito separadamente. Inicialmente ambos pertencem ao grupo do Gestor Geral.
- Apenas `company.admin` ou `audit.read` permitem consultar o log completo da empresa. Leitura de histórico ou gravação comum não substitui autorização de auditoria ou exclusão.

## 3. Acceptance Criteria

### Proteções

- [ ] [**A48**](../PRD.md#a48) · Conceder somente exclusão veicular permite excluir veículo livre e não permite excluir manutenção. Repetir com apenas exclusão de serviço produz o resultado inverso.
- [ ] [**A48**](../PRD.md#a48) · Com exclusão de serviço restrita à filial, transferir o veículo antes da confirmação impede excluir pela filial anterior. A ausência de motivo ou revisão vencida também impede a operação.
- [ ] [**A49**](../PRD.md#a49) · Em viagem aprovada futura ou em curso, impedir exclusão e indicar substituição ou liberação. Depois de resolver a última atribuição, excluir retira o veículo dos seletores e preserva os serviços e documentos.
- [ ] [**A49**](../PRD.md#a49) · Se atribuição e exclusão concorrerem, o resultado nunca contém uma nova atribuição vigente ou futura para um veículo excluído.
- [ ] [**A51**](../PRD.md#a51) · Excluir uma manutenção que participa de dois relatórios sinaliza as duas revisões, conserva as versões anteriores e recupera a base válida do plano.

### Rastreabilidade

- [ ] [**A47**](../PRD.md#a47) · Para veículo e manutenção, criar, editar e excluir permite conferir os três eventos por autor, alvo, ação e período, inclusive diferenças entre valores. Um serviço retroativo mostra data de execução e instante real da ação.
- [ ] [**A47**](../PRD.md#a47) · Um gerente com leitura comum vê o histórico e recebe negativa ao abrir o log. O Admin e a conta com `audit.read` veem somente os eventos da própria empresa.
- [ ] [**A48**](../PRD.md#a48) · Excluir como terceiro na matriz ou na filial registra uma ação, um e-mail e uma notificação interna para o titular. Repetir o comando não duplica nenhum deles.
- [ ] [**A48**](../PRD.md#a48) · A exclusão pelo próprio Gestor Geral conserva o log sem recado ao autor. Cancelamento ou negativa não produzem evento de exclusão concluída nem aviso de sucesso.
- [ ] [**A37**](../PRD.md#a37) · Excluir como delegado durante vacância deixa os dois avisos pendentes para o próximo titular. O Admin não recebe o papel operacional por substituição automática.
- [ ] [TRD § 4.8](../TRD.md#sgi-4-8) · Excluir logicamente ou suspender a empresa não apaga o registro ou a auditoria. O prazo de 90 dias dos erros técnicos não se aplica à trilha de auditoria da frota.

## 4. Open Questions

None.
