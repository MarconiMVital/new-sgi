# Atribuição de transporte, uso por projeto e término da viagem

**Stage:** 4<br>
**Depends on:** [Solicitação, correção e decisão da matriz](./SPEC_12_Solicitacoes.md)<br>
**Source:** [PRD F01](../PRD.md#f01) · [PRD F03](../PRD.md#f03) · [PRD § 7](../PRD.md#prd-7) · [RN03](../PRD.md#rn03), [RN05](../PRD.md#rn05), [RN07](../PRD.md#rn07), [RN08](../PRD.md#rn08), [RN11](../PRD.md#rn11) · TRD [§ 4.4](../TRD.md#sgi-4-4), [§ 5.4](../TRD.md#sgi-5-4), [§ 5.6](../TRD.md#sgi-5-6), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.0](../TRD.md#sgi-8-0), [§ 8.1](../TRD.md#sgi-8-1), [§ 8.3](../TRD.md#sgi-8-3) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-16409) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-17066) · [Índice](./SPEC_INDEX.md#fluxo-13)

## 1. Business Rules

1. Registrar em `transport_assignments` um transporte comum ou o par deslocamento e execução. Aceitar veículo da empresa, aluguel, ônibus ou veículo particular do solicitante. Para veículo da empresa, exigir seleção na frota ativa.
2. Antes ou durante a viagem aprovada, trocar o veículo da etapa com motivo, autor e instante efetivo. Preservar a atribuição anterior sem inventar uso. Revalidar usos e vínculos de abastecimento e atualizar prévias afetadas.
3. Em `usage_entries`, registrar os quilômetros de cada projeto da viagem por veículo atribuído e dia de vigência. Ao corrigir, substituir o conjunto daquele veículo e dia. Preservar os demais veículos e o hodômetro atual.
4. Aplicar a última data válida de retorno até o final do dia de São Paulo. Prorrogar ou antecipar preservando previsão inicial e revisões. Sem previsão, exigir término explícito. Liberar o veículo apenas na ausência de outra atribuição vigente ou futura.
5. Tratar o transporte da etapa e o cadastro do veículo como dados distintos. Um veículo da frota pode ter qualquer combinação ativa de tipo e propriedade. A modalidade de propriedade não altera automaticamente o transporte selecionado.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Exigir o Gestor Geral da empresa com `request.review` para atribuir, substituir, prorrogar, antecipar ou concluir pela Logística. Exigir `trip.usage` para lançar os km por projeto.
- Na prévia do Rateio, `allocation.manage` permite ao mesmo titular preencher a data ausente da viagem vinculada à competência de saída. Nenhum desses direitos se transfere ao solicitante.

## 3. Acceptance Criteria

O [contrato de transporte](../transportes.md) descreve as operações entregues no recorte de Pessoas. A [matriz de evidências](../evidencias/transportes/aceite.md) identifica o ambiente e as partes adiadas de cada cenário.

### Transporte e uso

- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Aprovar separadamente as quatro opções de transporte. Veículo da empresa sem cadastro ativo é recusado. O par de etapas aceita veículos diferentes e não deixa uma etapa sem resposta.
- [ ] [**A41**](../PRD.md#a41) · Substituir antes da partida conserva a escolha original sem km fictícios. Sem instante, etapa ou motivo, a troca é recusada.
- [ ] [**A41**](../PRD.md#a41) · Trocar durante a viagem preserva 30 km em A e 80 km em B para o mesmo dia e projeto. Corrigir o lançamento de A mantém os 80 km de B.
- [ ] [**A41**](../PRD.md#a41) · A troca preserva aprovação, decisões de verba, ID do protocolo e histórico do envio. O abastecimento afetado volta a ser avaliado na prévia.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Projeto alheio ao pedido, veículo sem atribuição naquele dia e uso além da vigência são recusados. Nenhum lançamento por projeto altera a leitura corrente.

### Encerramento

- [ ] [**A42**](../PRD.md#a42) · Às 23h59 do retorno, a viagem continua em curso. Na virada, encerra-se e libera o veículo sem outra atribuição. Uma reserva futura impede a respectiva liberação.
- [ ] [**A42**](../PRD.md#a42) · Prorrogar altera a data efetiva mantendo a original. Antecipar antes da partida ou deixando uso fora do intervalo é recusado. Antecipação válida muda o último dia.
- [ ] [**A42**](../PRD.md#a42) · Sem previsão, informar o término pela Logística funciona com Rateio desativado. Com ambos ativos, concluir por uma das telas reflete na outra e impede sobrescrita por uma revisão antiga.
- [ ] [**A17**](../PRD.md#a17) · Em uma viagem sem retorno previsto e ainda devolvida, a avaliação bloqueia somente a ida. Com retorno previsto de 30/01 a 02/02, essa pendência atinge os dois meses.
- [ ] [**A49**](../PRD.md#a49) · Tentar prorrogar de forma a reativar uma atribuição de veículo já excluído é recusado.
- [ ] [**A39**](../PRD.md#a39) · Selecionar na frota um veículo cadastrado como Ônibus e Alugado preserva o vínculo com o veículo e seus dados. O tipo e a modalidade não substituem a opção escolhida para a etapa.

## 4. Open Questions

None.
