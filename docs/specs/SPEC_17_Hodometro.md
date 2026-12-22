# Leitura manual e correção do hodômetro

**Stage:** 4<br>
**Depends on:** [Cadastro, transferência e documentos de veículos](./SPEC_11_Frota.md)<br>
**Source:** [PRD F02](../PRD.md#f02) · [PRD F03](../PRD.md#f03) · [PRD § 7](../PRD.md#prd-7) · [RN05](../PRD.md#rn05), [RN06](../PRD.md#rn06), [RN07](../PRD.md#rn07), [RN14](../PRD.md#rn14) · TRD [§ 4.3](../TRD.md#sgi-4-3), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.5](../TRD.md#sgi-5-5), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.2](../TRD.md#sgi-8-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=102-17358) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=102-17752) · [Índice](./SPEC_INDEX.md#fluxo-17)

## 1. Business Rules

1. Listar por veículo a última leitura aceita de `meter_entries` e seu histórico. Distinguir ausência de leitura de uma leitura manual de zero. Gravar somente linhas alteradas com valores não negativos.
2. Manter a sequência normal sem redução. Para reduzir, mostrar valores anterior e novo e exigir vínculo com leitura do mesmo veículo, justificativa e confirmação explícita. Conservar o original e acrescentar o evento de correção.
3. Reavaliar os alertas dos planos do veículo após cada mudança na leitura atual. Preservar execuções, intervalos, abastecimentos e usos de viagens.
4. Preservar o histórico de leituras, os vínculos das correções e a auditoria durante o contrato e o prazo legal aplicável à frota. Manter essas evidências separadas do arquivo bruto de abastecimentos.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Restringir a seção de leitura manual e correção a `meter.write` do Gestor Geral vigente. Conferir empresa e titularidade ao gravar cada atualização.
- `service.write`, `plan.write`, `fleet.write` e administração da empresa não conferem acesso ao lançamento. Uma alteração em outro módulo não substitui a ação manual.

## 3. Acceptance Criteria

- [ ] [TRD § 8.2](../TRD.md#sgi-8-2) · Um veículo sem leitura aparece como desconhecido. Um primeiro lançamento de zero é exibido como zero. Um valor negativo é recusado.
- [ ] [TRD § 8.2](../TRD.md#sgi-8-2) · Em uma lista com três veículos, alterar um e confirmar cria um evento somente para o veículo alterado.
- [ ] [**A45**](../PRD.md#a45) · Após leitura de 150.000 km, tentar lançar normalmente 105.000 km é recusado. Abrir a correção mostra os dois valores antes do aceite.
- [ ] [**A45**](../PRD.md#a45) · Repetir sem origem, com origem de outro veículo, sem motivo ou sem confirmação mantém 150.000 km e não cria correção.
- [ ] [**A45**](../PRD.md#a45) · Corrigir com todos os dados registra 105.000 km como leitura atual, mantém o original, registra autor, horário e motivo e permite consultar o vínculo.
- [ ] [**A11**](../PRD.md#a11) · Aumentar manualmente a leitura reduzindo o saldo de 1.200 para 850 km aciona o alerta padrão. Corrigir para fora da faixa recalcula a condição e não altera o km da execução.
- [ ] [TRD § 8.2](../TRD.md#sgi-8-2) · Registrar uma manutenção, importar leitura de abastecimento e lançar distância de viagem deixam inalterados o valor corrente e a quantidade de leituras manuais.
- [ ] [TRD § 6.2](../TRD.md#sgi-6-2) · Um gerente local e um ex-titular com a seção aberta não conseguem gravar ao perder ou não possuir a atribuição exclusiva.
- [ ] [TRD § 4.8](../TRD.md#sgi-4-8) · Após o descarte do CSV bruto de combustível já conciliado, a consulta do hodômetro mostra a leitura manual original, a correção, o autor, a data e o motivo. A leitura atual permanece inalterada.

## 4. Open Questions

None.
