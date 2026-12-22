# Envio de materiais, protocolo e recebimento

**Stage:** 4<br>
**Depends on:** [Solicitação, correção e decisão da matriz](./SPEC_12_Solicitacoes.md)<br>
**Source:** [PRD F01](../PRD.md#f01) · [PRD § 7](../PRD.md#prd-7) · [RN02](../PRD.md#rn02), [RN03](../PRD.md#rn03), [RN11](../PRD.md#rn11) · TRD [§ 4.4](../TRD.md#sgi-4-4), [§ 5.4](../TRD.md#sgi-5-4), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.1](../TRD.md#sgi-8-1), [§ 11.1](../TRD.md#sgi-11-1), [§ 12.1](../TRD.md#sgi-12-1), [§ 12.2](../TRD.md#sgi-12-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-16805) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-17448) · [Índice](./SPEC_INDEX.md#fluxo-14)

## 1. Business Rules

1. Conservar em `shipments` um remetente, um destinatário ativo da empresa e a necessidade de transporte. Registrar descrição e quantidade inteira positiva por item em `shipment_items`. Observações e anexos são opcionais.
2. Usar a conta de criação como remetente. Em criação direta, permitir outro remetente ativo da empresa. Preservar a identificação “Criado pelo Gestor Geral” na logística e no protocolo, com o nome do autor original.
3. Gerar exatamente um registro em `protocols` por envio aprovado, inclusive na criação direta. Preservar o conteúdo aprovado e os anexos específicos mesmo ao repetir a geração do documento ou trocar o veículo.
4. No envio direto, avisar cada parte uma vez em cada canal, excluindo o autor. Registrar o recebimento uma única vez com conta autenticada e instante do servidor.
5. No envio, permitir apenas a associação de anexos aprovados conforme § 12.2. Não incorporar ao protocolo um item pendente, recusado ou vencido.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Exigir `protocol.read` e participação como remetente ou destinatário para abrir protocolo e anexos pela tela de envios. Exigir `protocol.receive` e identidade de destinatário para confirmar.
- O cargo, a autoria, a condição de passageiro ou o vínculo com a viagem não substituem a relação exigida. O protocolo não abre outros arquivos, a logística completa ou valores financeiros.

## 3. Acceptance Criteria

- [ ] [**A02**](../PRD.md#a02) · Em Materiais e no pedido misto, envio, correção e reenvio deixam o protocolo ausente. Aprovação com verba pendente já disponibiliza o protocolo único.
- [ ] [**A02**](../PRD.md#a02) · Uma solicitação apenas de Pessoas não gera protocolo. Reprovar Materiais também não gera.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Nova tentativa após falha ao gerar o documento preserva o identificador e o conteúdo do envio aprovado, sem nova confirmação ou notificação duplicada.
- [ ] [**A40**](../PRD.md#a40) · O solicitante comum não substitui o remetente. Na criação direta, indicar outra conta ativa mantém o Gestor Geral identificado nos dois registros.
- [ ] [**A40**](../PRD.md#a40) · Com três pessoas diferentes, as duas partes recebem e-mail e aviso no aplicativo. Se o autor for uma das partes, apenas a outra é avisada. A mesma pessoa nos dois papéis recebe uma cópia por canal se não for o autor.
- [ ] [**A03**](../PRD.md#a03) · As partes com acesso visualizam documento e anexos específicos sem dados financeiros, anexos de outro envio ou acesso automático à solicitação.
- [ ] [**A03**](../PRD.md#a03) · Remetente que não é destinatário, passageiro sem vínculo e gestor que só criou o envio não conseguem confirmar.
- [ ] [**A03**](../PRD.md#a03) · Duas confirmações simultâneas do destinatário resultam em um único recebimento com o mesmo autor e horário.
- [ ] [**A26**](../PRD.md#a26) · Uma conta de outra empresa não aparece no seletor, não pode ser indicada diretamente e não abre o documento.
- [ ] [**A54**](../PRD.md#a54) · O protocolo não dá acesso a arquivo em quarentena ou reprovado. Após aprovação e vínculo ao envio autorizado, somente as partes com o direito aplicável abrem o anexo pelo protocolo.

## 4. Open Questions

None.
