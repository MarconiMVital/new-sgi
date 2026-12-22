# Revisão de relatórios sobrepostos e preservação das versões

**Stage:** 4<br>
**Depends on:** [Exclusão lógica e consulta à auditoria da frota](./SPEC_20_Exclusoes_Auditoria.md), [Prévia, distribuição por projeto e confirmação do Rateio](./SPEC_23_Rateio.md)<br>
**Source:** [PRD F03](../PRD.md#f03) · [PRD F05](../PRD.md#f05) · [PRD § 7](../PRD.md#prd-7) · [RN04](../PRD.md#rn04), [RN08](../PRD.md#rn08), [RN09](../PRD.md#rn09), [RN11](../PRD.md#rn11) · TRD [§ 4.5](../TRD.md#sgi-4-5), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.6](../TRD.md#sgi-5-6), [§ 8.3](../TRD.md#sgi-8-3), [§ 11.2](../TRD.md#sgi-11-2), [§ 12.3](../TRD.md#sgi-12-3) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-20122) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-20819) · [Índice](./SPEC_INDEX.md#fluxo-24)

## 1. Business Rules

1. Manter uma versão vigente independente em `reports` para cada relatório e conservar todas as `report_versions`. Identificar dias sobrepostos e diferenças de valor por dia, categoria e projeto, incluindo entradas e saídas de linhas. A sobreposição sozinha permite confirmar.
2. Em `report_revision_requirements`, relacionar a mudança a cada relatório vigente do SGI afetado, tanto pela origem como pelo destino. Incluir revisão do uso, alteração de data, custo ou divisão de manutenção, exclusão e serviço novo em dia coberto de mês parcialmente aberto.
3. Invalidar as prévias afetadas e indicar “Revisão necessária” até nova confirmação de cada relatório. Agrupar pendências da mesma alteração sem duplicar o relatório. Resolver somente as pendências incorporadas à versão confirmada.
4. Na criação direta de viagem retroativa depois do fechamento, avisar o titular e manter a inclusão opcional. Se ele escolher revisar, considerar uma vez o uso elegível. Mudança cadastral sem impacto financeiro e registro isolado de devolução não exigem revisão.
5. Comparar a versão vigente com o novo resultado, validar concorrência e obter nova confirmação. Preservar fontes originais, versões e distribuição de cada publicação. Manter os fechamentos originais do Bubble em leitura.
6. Cada confirmação de revisão conserva os dois arquivos da versão anterior pelo prazo de guarda e gera uma distribuição da nova versão para os destinatários elegíveis. O link excepcional de sete dias permanece restrito à versão que o originou, sujeito a revogação e elegibilidade.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Somente o Gestor Geral atual com `allocation.manage` gera e confirma revisões. A pessoa autorizada a corrigir o custo ou a prestação não ganha direitos sobre o relatório.
- `report.read` permite consultar versões da empresa sem alterar, confirmar ou exportar. O histórico importado permanece imutável também para o Gestor Geral.

## 3. Acceptance Criteria

- [ ] [**A18**](../PRD.md#a18) · Confirmar 01–15/01, 16–31/01 e depois 10–20/01 mostra os dias comuns e eventuais diferenças. Ao final, consultar três referências vigentes independentes.
- [ ] [**A51**](../PRD.md#a51) · Em outro ensaio, confirmar somente 01–15/01 e 10–20/01. Registrar manutenção de 12/01 gera duas pendências, mesmo sem existir o serviço nas versões originais.
- [ ] [**A51**](../PRD.md#a51) · Confirmar a revisão do primeiro relatório remove apenas sua indicação. O segundo mantém “Revisão necessária” até a confirmação própria. As duas versões anteriores continuam disponíveis.
- [ ] [**A51**](../PRD.md#a51) · Corrigir o custo e em seguida excluir o serviço em ensaios sucessivos exige revisões em ambos. Mover a data de 05/01 para 18/01 mostra a retirada no primeiro e a inclusão no segundo.
- [ ] [**A44**](../PRD.md#a44) · Alterar o uso de R$ 100 para R$ 85 com R$ 15 ainda por devolver exige revisão de cada relatório afetado e permite confirmar R$ 85. Registrar a devolução depois não cria nova pendência.
- [ ] [**A19**](../PRD.md#a19) · Criar diretamente uma viagem em janeiro fechado apresenta aviso. Ignorar a revisão opcional mantém a versão anterior. Ao revisar com prestação válida, o uso aparece uma vez.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Alterar uma fonte entre comparação e confirmação exige nova prévia. Tentar confirmar de novo uma base já substituída não cria outra versão.
- [ ] [**A16**](../PRD.md#a16) · Cada confirmação produz PDF e XLSX da respectiva versão. Falha na distribuição preserva a versão vigente e permite acompanhar o envio independentemente.
- [ ] [**A23**](../PRD.md#a23) · Uma correção atual não recalcula, redistribui ou envia um fechamento histórico do Bubble.
- [ ] [**A53**](../PRD.md#a53) · Um link emitido para a primeira versão não abre o par da revisão seguinte nem ganha prazo adicional. O vencimento desse link não elimina nenhuma versão do histórico autorizado.

## 4. Open Questions

None.
