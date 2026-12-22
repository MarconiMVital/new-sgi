# Prestação de contas, saldo e devolução externa

**Stage:** 4<br>
**Depends on:** [Decisão financeira por beneficiário e complemento](./SPEC_15_Verbas.md)<br>
**Source:** [PRD F01](../PRD.md#f01) · [PRD F03](../PRD.md#f03) · [PRD § 7](../PRD.md#prd-7) · [RN04](../PRD.md#rn04), [RN08](../PRD.md#rn08), [RN11](../PRD.md#rn11) · TRD [§ 4.4](../TRD.md#sgi-4-4), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.4](../TRD.md#sgi-5-4), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.1](../TRD.md#sgi-8-1), [§ 8.3](../TRD.md#sgi-8-3), [§ 11.2](../TRD.md#sgi-11-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=101-17559) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=101-18023) · [Índice](./SPEC_INDEX.md#fluxo-16)

## 1. Business Rules

1. Exigir uma prestação vigente por verba aprovada ou ajustada, mesmo com uso integral ou igual a zero. Manter as revisões encadeadas em `allowance_settlements`. Cabe ao Financeiro manter os valores consistentes.
2. Considerar autorizado o valor decidido mais os complementos vigentes. Recusar uso negativo ou acima da cobertura. No excedente, informar quanto falta e exigir complemento antes de gravar o novo uso.
3. Levar ao Rateio exclusivamente `allowance_settlements.used_cents` da revisão vigente na competência da saída. Corrigir o uso gera nova revisão e sinaliza cada relatório afetado conforme § 8.3.
4. Calcular a sobra pelo total autorizado menos o utilizado. O Financeiro efetua a devolução fora do SGI e registra o ocorrido. Deduzir da sobra apenas o total já devolvido. Uma pendência de devolução permite fechar a competência.
5. Aplicar o contrato proposto de valor acumulado de `returned_cents`. Omitir esse dado conserva o total anterior. Sem registro de devolução, mostrar a sobra integral sem criar um evento fictício. Recusar inconsistência entre uso, devolução e autorização.
6. Aplicar os prazos fiscais e contábeis aos registros de verbas, comprovantes e prestações. Manter as evidências de cada revisão durante o prazo correspondente. Uma prestação pendente sem decisão em aberto não gera o resumo de decisões.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- O Admin concede `settlement.read` e `settlement.write` de modo independente a grupos da empresa. A leitura abre a fila e o histórico. A escrita isolada mostra no seletor apenas referência, beneficiário, revisão e totais necessários.
- Exigir `settlement.write` para declarar, corrigir e registrar devolução. `allowance.decide`, `report.read` e vínculo com o setor não autorizam a operação. Somente o avaliador autorizado complementa.

## 3. Acceptance Criteria

O [contrato implementado](../prestacoes.md) e a [matriz por ambiente](../evidencias/prestacoes/aceite.md) identificam as provas da prestação. A confirmação de custos e relatórios depende das SPECs 21, 23 e 24.

### Prestação e saldo

- [ ] [**A43**](../PRD.md#a43) · Com R$ 100 autorizados, deixar o uso vazio mantém a pendência. Registrar R$ 100 encerra a prestação sem sobra. Em outra verba, registrar zero encerra a prestação com R$ 100 de sobra.
- [ ] [**A43**](../PRD.md#a43) · Com R$ 100 autorizados e R$ 85 usados, exibir R$ 15 por devolver. Fechar sem outra pendência incorpora somente R$ 85 ao custo.
- [ ] [**A44**](../PRD.md#a44) · Informar R$ 110 para R$ 100 autorizados exige R$ 10 adicionais e mantém o lançamento sem efetivação. Após o complemento, o uso de R$ 110 é aceito uma única vez.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Em uma verba de R$ 150 com uso de R$ 120, registrar R$ 10 devolvidos deixa R$ 20 pendentes. Omitir o total na revisão seguinte conserva os R$ 10. Repetir a gravação não acumula valores.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Atualizar o total devolvido para R$ 30 zera o saldo e mantém R$ 120 no Rateio. Nenhuma transferência bancária ou revisão de relatório resulta apenas dessa devolução.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Com R$ 30 já devolvidos nessa verba, elevar o uso para R$ 130 sem conciliar o total é recusado. A prestação anterior e o respectivo saldo permanecem consultáveis.

### Correção e acesso

- [ ] [**A44**](../PRD.md#a44) · Corrigir uso coberto por duas confirmações mantém a revisão anterior e identifica ambos os relatórios para revisão. A prévia considera somente o uso corrigido.
- [ ] [**A16**](../PRD.md#a16) · Na saída de 30/01 com volta em 02/02, o valor usado informado em fevereiro entra uma única vez em janeiro.
- [ ] [TRD § 6.2](../TRD.md#sgi-6-2) · A conta com leitura isolada consulta e não grava. A conta só com escrita registra por referência autorizada e não lista fila nem histórico. O avaliador sem essas concessões não realiza nenhuma dessas ações.
- [ ] [TRD § 4.8](../TRD.md#sgi-4-8) · No expurgo de erros técnicos após 90 dias, conservar a prestação, a decisão e a auditoria cujo prazo financeiro permanece vigente.
- [ ] [TRD § 11.2](../TRD.md#sgi-11-2) · Às 08h de São Paulo do primeiro dia do mês seguinte, uma verba já decidida, com prestação ou devolução pendente, não entra no resumo de decisões.

## 4. Open Questions

None.
