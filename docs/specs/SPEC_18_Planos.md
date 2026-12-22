# Ciclo preventivo e alertas por serviço

**Stage:** 4<br>
**Depends on:** [Leitura manual e correção do hodômetro](./SPEC_17_Hodometro.md)<br>
**Source:** [PRD F02](../PRD.md#f02) · [PRD § 7](../PRD.md#prd-7) · [RN05](../PRD.md#rn05), [RN06](../PRD.md#rn06), [RN07](../PRD.md#rn07), [RN10](../PRD.md#rn10), [RN14](../PRD.md#rn14) · TRD [§ 4.3](../TRD.md#sgi-4-3), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.5](../TRD.md#sgi-5-5), [§ 8.2](../TRD.md#sgi-8-2), [§ 11.1](../TRD.md#sgi-11-1) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=102-17250) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=102-17647) · [Índice](./SPEC_INDEX.md#fluxo-18)

## 1. Business Rules

1. Manter um ciclo em `preventive_plans` para cada combinação de veículo e serviço. Exigir intervalos positivos em meses inteiros e km. Usar data e km da execução preventiva válida mais recente daquele ciclo.
2. Sem execução válida, exigir o par manual de data e km de referência. Após correção ou exclusão, buscar a execução válida anterior ou a referência manual. Se ambas faltarem, solicitar o par antes de concluir o recálculo.
3. Somar à base 30 dias corridos por mês e, separadamente, a distância do intervalo. Usar o primeiro limite alcançado. Distinguir vencimento no limite de atraso depois dele.
4. Avaliar a antecedência por veículo, inicialmente 30 dias ou 1.000 km. Permitir valores não negativos. Alertar ao atingir qualquer limite de antecedência conhecido. Manter o controle temporal mesmo sem leitura atual.
5. Reavaliar ao mudar serviço, plano, configuração ou leitura e na virada do dia. Manter uma indicação por plano e condição vigente. Diferenciar o alerta de prazo do aviso de alteração feita por gerente local.
6. Manter as referências, execuções e alterações do plano pelo prazo de guarda da manutenção. Um alerta superado pode deixar de aparecer sem eliminar os registros usados no cálculo.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Permitir `plan.write` ao Gestor Geral na empresa e ao gerente local nos veículos da filial atual. Aplicar `service.read` ao histórico.
- Somente o Gestor Geral tem `preventive.settings` e `preventive.alert`. O direito de alterar o intervalo de serviço não autoriza mudar os limites de aviso ou acessar os alertas do titular.

## 3. Acceptance Criteria

### Cálculo e histórico

- [ ] [**A45**](../PRD.md#a45) · Sem execução válida, omitir data ou km impede salvar o plano mesmo com hodômetro atual preenchido. Informar ambos libera o cálculo.
- [ ] [**A45**](../PRD.md#a45) · A partir de 31/01/2026, um mês vence em 02/03/2026. A partir de 31/01/2028, vence em 01/03/2028. Doze meses correspondem a 360 dias.
- [ ] [**A10**](../PRD.md#a10) · Óleo realizado em 10/06/2026 aos 49.000 km com seis meses e 10.000 km vence em 07/12/2026 ou aos 59.000 km. O plano de freios permanece inalterado.
- [ ] [**A10**](../PRD.md#a10) · Com o outro saldo fora da faixa, 06/11 e 57.999 km ainda não disparam pelo respectivo limite. Em 07/11 ou aos 58.000 km, o primeiro dos limites dispara.
- [ ] [TRD § 8.2](../TRD.md#sgi-8-2) · Lançar execução mais antiga depois de uma recente não substitui a base mais recente. Excluir a recente recupera a anterior. Excluir a última remanescente retorna ao par manual ou exige sua informação.

### Alertas e escopo

- [ ] [**A11**](../PRD.md#a11) · Sem hodômetro atual, o dia de vencimento ainda é indicado e o dia seguinte mostra atraso. Sem mudança de data, atingir o km limite também indica vencimento.
- [ ] [**A11**](../PRD.md#a11) · Um plano de um mês com aviso de 30 dias já sinaliza a condição na execução. Reavaliar a mesma condição não duplica o alerta e não envia e-mail de vencimento.
- [ ] [**A11**](../PRD.md#a11) · Com limites de 10 dias e 500 km, faltando 11 dias e 501 km não há aviso. Ao atingir qualquer um dos dois limites o Gestor Geral recebe a indicação. Zero é permitido e valor negativo é recusado.
- [ ] [**A09**](../PRD.md#a09) · Ao mudar o intervalo da própria filial, o gerente local gera e-mail e notificação interna ao Gestor Geral. Em outra filial a gravação é recusada e nenhum aviso é criado.
- [ ] [TRD § 6.2](../TRD.md#sgi-6-2) · O gerente local consegue ajustar o intervalo autorizado e não acessa a configuração de antecedência ou o alerta exclusivo do Gestor Geral.
- [ ] [TRD § 4.8](../TRD.md#sgi-4-8) · Em um ciclo de seis meses, o descarte dos erros técnicos aos 90 dias não retira a execução de referência, sua auditoria nem a previsão para 180 dias corridos.

## 4. Open Questions

None.
