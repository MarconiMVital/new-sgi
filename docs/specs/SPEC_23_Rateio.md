# Prévia, distribuição por projeto e confirmação do Rateio

**Stage:** 4<br>
**Depends on:** [Importação e conciliação de abastecimentos](./SPEC_22_Combustivel.md)<br>
**Source:** [PRD F01](../PRD.md#f01) · [PRD F02](../PRD.md#f02) · [PRD F03](../PRD.md#f03) · [PRD § 7](../PRD.md#prd-7) · [RN04](../PRD.md#rn04), [RN07](../PRD.md#rn07), [RN08](../PRD.md#rn08), [RN11](../PRD.md#rn11), [RN13](../PRD.md#rn13) · TRD [§ 4.5](../TRD.md#sgi-4-5), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.6](../TRD.md#sgi-5-6), [§ 8.3](../TRD.md#sgi-8-3), [§ 11.2](../TRD.md#sgi-11-2), [§ 13.4](../TRD.md#sgi-13-4) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15051) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15041) · [Índice](./SPEC_INDEX.md#fluxo-23)

## 1. Business Rules

1. Em `previews`, selecionar fontes por data de competência. Dividir o uso efetivo de cada beneficiário igualmente entre os projetos da viagem. No serviço, usar a distribuição registrada ou dividir igualmente entre os projetos do veículo no dia da execução.
2. Para combustível com viagens identificadas, somar por veículo, dia e projeto as distâncias de todas as viagens pertinentes. Aplicar a mesma proporção a cada abastecimento desse veículo no dia. Separar veículos substituídos.
3. Somente na falta de identificação clara das viagens, dividir igualmente entre os projetos do veículo vigentes no dia. Sem vínculo, exigir atribuição na prévia. Se a viagem for conhecida e todas as distâncias somarem zero, exigir distribuição manual explícita.
4. Inferir uma única distância ausente pela diferença entre leituras consecutivas do mesmo veículo menos os km conhecidos, somente se o intervalo corresponder exatamente às viagens. Registrar os dados usados. Recusar resultado negativo ou ambíguo.
5. Em `allocation_lines`, truncar cada parcela em centavos e repartir os centavos residuais pelos projetos de peso positivo, em ordem de código normalizado e identificador imutável. Reconciliar cada fonte isoladamente. Preservar distribuição inicial, ajustes, responsável e revisão.
6. Verificar todas as pendências da § 8.3 no intervalo, inclusive sobreposição de viagem pendente ou devolvida, decisão de verba, prestação, término ausente, veículo, duplicidade, distância, projeto ou valor. Exibir a origem e a ação necessária para cada impedimento.
7. Revalidar fontes e prévia na confirmação. Havendo mudança, apresentar novo cálculo antes de confirmar. Gravar uma versão numerada e imutável, incluindo entradas, ajustes e parcelas. Fechar o mês pela união dos dias cobertos, sem somar um mesmo dia duas vezes.
8. Preservar os dados financeiros conciliados e a identificação de cada fonte na versão conforme § 4.8. A reprodução do resultado não depende da permanência do CSV bruto. Entregar a versão confirmada segundo as regras de elegibilidade da § 11.2.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Restringir edição, ajuste, conclusão de viagem associada, confirmação e exportação ao Gestor Geral com `allocation.manage`. A revisão de uma prestação continua sob responsabilidade do Financeiro.
- O leitor com `report.read` consulta somente relatórios confirmados da empresa. Ser destinatário do Financeiro não libera a prévia.

## 3. Acceptance Criteria

### Divisão e centavos

- [ ] [**A20**](../PRD.md#a20) · Com R$ 300 de uso para dois projetos, obter R$ 150 para cada. Na manutenção de R$ 900 com três projetos, obter R$ 300 para cada independentemente dos km.
- [ ] [**A20**](../PRD.md#a20) · Com 80 km em A e 20 km em B no dia, distribuir R$ 200 em R$ 160 e R$ 40. Em dois abastecimentos distintos iguais, obter R$ 320 e R$ 80 sem dobrar a distância.
- [ ] [**A12**](../PRD.md#a12) · Sem viagem identificável, usar os projetos que o veículo tinha na data. Ausentes também esses vínculos, exigir projeto e divisão na prévia antes de permitir a confirmação.
- [ ] [**A52**](../PRD.md#a52) · Dividir R$ 100,01 em três pesos iguais gera R$ 33,34, R$ 33,34 e R$ 33,33 nessa ordem. Para R$ 100,00, apenas o primeiro recebe R$ 33,34.
- [ ] [**A52**](../PRD.md#a52) · Inverter a entrada não muda a distribuição. Códigos iguais de clientes diferentes seguem o desempate pelo ID. Um quarto projeto de peso zero não recebe resíduo.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Compensar um centavo a menos de uma fonte com um a mais em outra continua bloqueando as duas. Repetir o mesmo projeto na mesma fonte também impede a confirmação.

### Quilometragem

- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Com leituras de 49.000 e 49.100 km cobrindo exatamente duas viagens e 80 km registrados em A, inferir 20 km para B e mostrar a origem do cálculo.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Com duas lacunas, intervalo incompleto ou 110 km conhecidos para uma diferença de 100 km, impedir a inferência e exigir correção dos km necessários.
- [ ] [**A52**](../PRD.md#a52) · Com viagens identificadas e todos os quilômetros conhecidos iguais a zero, bloquear até divisão manual. Um campo vazio não equivale a zero.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Com 80 e 20 km completos e leitura posterior menor ou ausente, exibir aviso e permitir avançar com a proporção preservada. Com distância necessária ausente, impedir o fechamento.

### Impedimentos e confirmação

- [ ] [**A17**](../PRD.md#a17) · Uma viagem devolvida de 30/01 a 02/02 impede ambos os meses. Com aprovação e previsão, somente janeiro fica bloqueado enquanto houver decisão ou prestação pendente. Reprovação da verba ou uso válido remove o impedimento daquela verba.
- [ ] [**A17**](../PRD.md#a17) · Sem previsão, a pendência operacional bloqueia apenas a ida. Após aprovação, falta de data final impede confirmar o intervalo da ida. Com previsão, a viagem ainda em curso não exige segunda data.
- [ ] [**A16**](../PRD.md#a16) · Para uso de R$ 85 em viagem de 30/01 a 02/02 com devolução pendente, confirmar exatamente R$ 85 em janeiro e zero em fevereiro por essa verba.
- [ ] [**A18**](../PRD.md#a18) · Cobrir 01–15/01 e 17–31/01 mantém janeiro aberto. Confirmar também o dia 16 fecha o mês. Em outro ensaio, 01–15/01 e 16–31/01 também fecham janeiro.
- [ ] [TRD § 13.4](../TRD.md#sgi-13-4) · Em duas confirmações simultâneas com uma fonte incluída durante a operação, publicar no máximo uma versão da revisão válida. Sinalizar a nova fonte segundo a competência, sem omissão silenciosa.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Uma fonte alterada após a abertura impede confirmar a prévia antiga. Ao reconferir, o total confirmado corresponde à soma das fontes da nova revisão e repetir o comando não cria versão adicional.
- [ ] [TRD § 4.8](../TRD.md#sgi-4-8) · Depois do descarte autorizado do CSV bruto, conferir na versão os mesmos abastecimentos conciliados, decisões, parcelas e valores em centavos pelos identificadores de origem.

## 4. Open Questions

None.
