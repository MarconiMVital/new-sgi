# Registro de manutenção executada e de seu custo

**Stage:** 4<br>
**Depends on:** [Ciclo preventivo e alertas por serviço](./SPEC_18_Planos.md)<br>
**Source:** [PRD F02](../PRD.md#f02) · [PRD F03](../PRD.md#f03) · [PRD § 7](../PRD.md#prd-7) · [RN05](../PRD.md#rn05), [RN06](../PRD.md#rn06), [RN07](../PRD.md#rn07), [RN08](../PRD.md#rn08), [RN10](../PRD.md#rn10), [RN14](../PRD.md#rn14) · TRD [§ 4.3](../TRD.md#sgi-4-3), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.5](../TRD.md#sgi-5-5), [§ 8.2](../TRD.md#sgi-8-2), [§ 8.3](../TRD.md#sgi-8-3), [§ 12.1](../TRD.md#sgi-12-1), [§ 12.2](../TRD.md#sgi-12-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=102-17082) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=102-17485) · [Índice](./SPEC_INDEX.md#fluxo-19)

## 1. Business Rules

1. Registrar em `services` o serviço executado, veículo, tipo, descrição, data efetiva, fornecedor, identificação da nota e custo final. Sugerir o dia atual e recusar futuro. O arquivo da nota é opcional.
2. Na preventiva, exigir plano do veículo e km efetivo. Na corretiva, manter o plano ausente e registrar depois da execução. Exigir km ou aplicar integralmente a exceção da § 8.2, inclusive na edição.
3. Na exceção, recomendar que a leitura seja informada e explicar o risco para a previsão de outras manutenções. Exigir justificativa, aceite explícito e versão vigente do aviso. Conservar autor e instante. Manter a leitura desconhecida.
4. Lançar um único custo sem aprovação intermediária. Se discriminado, conferir mão de obra mais peças. Se houver `service_shares`, exigir pesos não negativos e distribuição integral. Aceitar ausência de projeto e resolver a divisão antes da confirmação do Rateio.
5. Aplicar a janela de datas da § 8.3. Ao editar, preservar histórico, recalcular apenas o ciclo pertinente e identificar os relatórios atingidos pela mudança. Não alterar o hodômetro.
6. Inspecionar o arquivo opcional da nota em quarentena conforme § 12.2. Vincular apenas após aprovação. Preservar o original e aplicar a guarda dos comprovantes financeiros.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Com `service.read`, consultar o histórico da empresa. Exigir `service.write` na empresa para o Gestor Geral ou na filial atual para o gerente local. Reavaliar o veículo ao concluir a gravação.
- A permissão de gravação não autoriza exclusão, correção do hodômetro ou confirmação de relatório. A falta de Rateio ativo não impede o registro do serviço.

## 3. Acceptance Criteria

### Execução e custo

- [ ] [**A32**](../PRD.md#a32) · Com Manutenção e Registro Veicular ativos e sem Logística, registrar uma preventiva no plano do veículo e uma corretiva já realizada. Ambas aparecem no histórico.
- [ ] [**A46**](../PRD.md#a46) · Salvar com referência da nota e sem arquivo é aceito. Omitir qualquer campo obrigatório ou informar data futura impede a gravação.
- [ ] [TRD § 8.2](../TRD.md#sgi-8-2) · Para R$ 900, aceitar R$ 300 de mão de obra e R$ 600 em peças. Com R$ 599,99 em peças, identificar divergência e não lançar o custo.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Um serviço sem projeto é salvo uma vez. O custo sem distribuição permanece na prévia e impede a confirmação até receber projeto.
- [ ] [**A04**](../PRD.md#a04) · A gravação local só funciona na filial atual. A transferência durante a edição impede o salvamento pela filial anterior sem retirar sua consulta ao histórico.

### Quilometragem e efeitos

- [ ] [**A46**](../PRD.md#a46) · Preventiva sem leitura ou com plano de outro veículo é recusada mesmo com justificativa. A corretiva sem leitura mostra o alerta da § 8.2 com aceite desmarcado.
- [ ] [**A46**](../PRD.md#a46) · “Informar quilometragem” volta ao campo. Se faltar justificativa ou aceite ou se o aviso estiver desatualizado, a gravação sem km é recusada, inclusive em chamada direta e ao apagar uma leitura existente.
- [ ] [**A46**](../PRD.md#a46) · “Salvar sem quilometragem” com aceite e justificativa mantém a distância ausente, preserva autor, instante e versão e não modifica hodômetro nem ciclos preventivos.
- [ ] [**A47**](../PRD.md#a47) · Informar posteriormente a leitura de uma corretiva mantém o aceite anterior no histórico de auditoria e grava os valores antes e depois.
- [ ] [**A09**](../PRD.md#a09) · A atualização válida pela filial gera os dois avisos ao Gestor Geral. Uma tentativa negada não gera comunicado de alteração.
- [ ] [**A51**](../PRD.md#a51) · Gravar serviço no dia 12 em mês parcialmente aberto identifica cada relatório vigente que contém o dia, sem substituir valores já confirmados.
- [ ] [**A54**](../PRD.md#a54) · Arquivo de nota com formato incompatível não é anexado. É possível remover a seleção e registrar o serviço com os demais campos válidos, pois o arquivo é opcional.

## 4. Open Questions

None.
