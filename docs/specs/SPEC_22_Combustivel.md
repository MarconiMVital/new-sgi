# Importação e conciliação de abastecimentos

**Stage:** 4<br>
**Depends on:** [Atribuição de transporte, uso por projeto e término da viagem](./SPEC_13_Transportes.md), [Primeiro mês do Rateio e datas de competência](./SPEC_21_Competencias.md)<br>
**Source:** [PRD F03](../PRD.md#f03) · [PRD § 7](../PRD.md#prd-7) · [PRD § 10](../PRD.md#prd-10) · [RN07](../PRD.md#rn07), [RN08](../PRD.md#rn08), [RN11](../PRD.md#rn11) · TRD [§ 4.5](../TRD.md#sgi-4-5), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.6](../TRD.md#sgi-5-6), [§ 8.3](../TRD.md#sgi-8-3), [§ 12.1](../TRD.md#sgi-12-1), [§ 17.1](../TRD.md#sgi-17-1) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15048) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15038) · [Índice](./SPEC_INDEX.md#fluxo-22)

## 1. Business Rules

1. Em `fuel_imports` e `fuel_rows`, preservar a referência ao arquivo, posição, versão de leitura, placa, instante, fuso, valor e leitura do motorista quando disponível. Rejeitar valores e datas ambíguos sem arredondar. Exibir a linha e a falha.
2. Retomar a importação da mesma empresa quando o conteúdo original for idêntico. Preservar correções de veículo, decisões sobre repetição e ajustes da prévia.
3. Buscar em `vehicle_history` a placa normalizada vigente no instante do abastecimento. Sinalizar ausência ou ambiguidade e permitir vínculo manual com veículo elegível, inclusive histórico. Recalcular a distribuição no dia correto e conservar a placa original.
4. Comparar arquivos diferentes com o critério de ensaio da § 8.3 enquanto a amostra D1 não estiver disponível. Exibir as duas origens, instantes, valores e leituras. Em `fuel_matches`, registrar a decisão de mesma ocorrência com linha canônica ou de eventos distintos. Reavaliar a comparação se o veículo mudar.
5. Contabilizar em `fills` apenas eventos conciliados. Uma suspeita permanece pendente. Permitir resolver veículo e duplicidade em qualquer ordem. A leitura do motorista não substitui o hodômetro.
6. Adotar o CSV real do fornecedor da AGF quando o formato existir. Até lá, trabalhar com dados sintéticos para testar a lógica. Só fechar o leitor físico e a comparação entre arquivos após analisar o cabeçalho e ao menos duas linhas anonimizadas. Preferir também dois arquivos com sobreposição conhecida.
7. Guardar o CSV bruto e o texto original das linhas por 90 dias após a conciliação, respeitando as exceções da § 4.8. Manter o digest, a procedência, os valores normalizados e o histórico de decisões para reconhecer o arquivo após o descarte.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Exigir `allocation.manage` e titularidade atual do Gestor Geral para enviar o CSV, consultar as linhas, associar o veículo e decidir duplicidades. Recusar vínculo, comparação e consulta entre empresas.
- `report.read`, `fleet.read` ou participação no Financeiro não liberam o arquivo nem a edição. A seleção usa somente veículos da empresa autorizada.

## 3. Acceptance Criteria

### Leitura e vínculo

- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Na amostra homologada, localizar uma linha válida pelo arquivo e posição e conferir dia de São Paulo, valor em centavos e texto bruto. Uma data ambígua e um valor malformado são identificados separadamente.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Um abastecimento registrado em 01/02/2026 às 01h30 UTC entra em 31/01/2026 às 22h30 em São Paulo. O horário original permanece disponível.
- [ ] [**A49**](../PRD.md#a49) · Um arquivo tardio com dois eventos no mesmo dia, antes e depois da reutilização da placa, aponta os dois veículos corretos, inclusive o inativo.
- [ ] [**A13**](../PRD.md#a13) · A placa desconhecida bloqueia a confirmação. Ao selecionar o veículo correto, a mesma prévia recalcula os projetos sem nova importação e conserva os demais ajustes compatíveis.
- [ ] [**A14**](../PRD.md#a14) · Reenviar os mesmos bytes sob outro nome mantém o vínculo corrigido, o número de linhas e o único custo. A repetição em empresa diferente não reutiliza dados da primeira.

### Duplicidades

- [ ] [**A15**](../PRD.md#a15) · Dois arquivos com mesmo veículo ou placa, horário igual na precisão comum e valor de R$ 200 mostram uma suspeita no ensaio sintético da § 8.3. Antes da decisão, a confirmação permanece impedida.
- [ ] [**A15**](../PRD.md#a15) · Confirmar ocorrência única exige escolher a linha canônica, conserva as duas origens e contabiliza R$ 200. Marcar eventos distintos contabiliza R$ 400.
- [ ] [**A15**](../PRD.md#a15) · Repetir os dois resultados corrigindo a placa antes e depois da decisão preserva a escolha aplicável. Um novo vínculo força nova conferência dos candidatos afetados.
- [ ] [**A14**](../PRD.md#a14) · Reenviar o arquivo original após a conciliação não reaplica o custo nem desfaz ajustes manuais válidos.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Importar uma leitura menor ou ausente sinaliza a condição e não altera o hodômetro. O impedimento de distribuição depende da disponibilidade dos km por projeto.

### Formato e retenção

- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Quando chegar a amostra anonimizada com cabeçalho e pelo menos duas linhas, documentar versão, cabeçalhos, codificação, delimitadores, aspas, fuso, precisão, decimais, placa, instante, custo, leitura e eventual ID de evento. Validar sobreposição e eventos distintos antes da homologação.
- [ ] [TRD § 4.8](../TRD.md#sgi-4-8) · Um lote sem conciliação concluída não tem o prazo do bruto iniciado. Com 90 dias após conciliação e sem exceção de guarda, retirar o bruto e preservar a rastreabilidade.
- [ ] [**A14**](../PRD.md#a14) · Reimportar os mesmos bytes depois do descarte do bruto preserva vínculos, contagem, correções, versão e centavos sem recarregar custos.

## 4. Open Questions

None.
