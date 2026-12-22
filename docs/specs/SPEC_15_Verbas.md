# Decisão financeira por beneficiário e complemento

**Stage:** 4<br>
**Depends on:** [Solicitação, correção e decisão da matriz](./SPEC_12_Solicitacoes.md)<br>
**Source:** [PRD F01](../PRD.md#f01) · [PRD § 7](../PRD.md#prd-7) · [RN03](../PRD.md#rn03), [RN04](../PRD.md#rn04), [RN11](../PRD.md#rn11) · TRD [§ 4.4](../TRD.md#sgi-4-4), [§ 5.4](../TRD.md#sgi-5-4), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.1](../TRD.md#sgi-8-1), [§ 11.1](../TRD.md#sgi-11-1), [§ 11.2](../TRD.md#sgi-11-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15045) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15035) · [Índice](./SPEC_INDEX.md#fluxo-15)

## 1. Business Rules

1. Criar uma verba em `allowances` por beneficiário participante e solicitação vigente. Exigir valor solicitado positivo sem teto de negócio adicional. Recusar linhas de verba se a opção estiver desmarcada.
2. Preservar valor solicitado, revisão positiva da matriz, decisão individual e complementos separados. Encaminhar a avaliação ao Financeiro somente quando a viagem for aprovada, inclusive na criação direta.
3. Registrar em `allowance_events` uma decisão final por avaliação. Aprovar pelo valor revisado sem motivo obrigatório, ajustar para valor positivo com motivo ou reprovar com motivo. Aprovação e ajuste exigem prestação. Reprovação não gera prestação ou custo.
4. Somar autorizações adicionais positivas de `allowance_supplements` à decisão aprovada ou ajustada. Preservar a autorização original, o autor e o instante. Um complemento não é um lançamento de uso.
5. Separar decisões pendentes, prestações pendentes, verbas reprovadas e pedidos sem verba. Informar cada decisão financeira ao solicitante por e-mail e no aplicativo. Incluir o motivo da reprovação nos dois canais e preservar a aprovação da viagem.
6. Após o mês civil da saída, avisar por e-mail às 08h de São Paulo todos os dias, inclusive fins de semana, somente avaliadores ativos e autorizados do Financeiro. Consolidar por empresa, competência, avaliador e dia e encerrar o lembrete ao resolver a última decisão pendente.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- O solicitante declara a necessidade e os beneficiários. O Gestor Geral mantém ou corrige o valor na avaliação operacional. Essas ações não concedem `allowance.decide`.
- Somente o avaliador com `allowance.decide` decide ou autoriza complemento. Limitar sua consulta ao contexto necessário e ao histórico da verba. Exigir concessões específicas para registrar uso, consultar prestações, ler relatórios ou gerir o Rateio.

## 3. Acceptance Criteria

- [ ] [**A34**](../PRD.md#a34) · Um participante sem conta pode receber verba. Outra pessoa fora da equipe, beneficiário duplicado, valor zero ou negativo ou linha com a opção desmarcada impedem o envio.
- [ ] [**A01**](../PRD.md#a01) · Para R$ 120 solicitados e R$ 100 revisados, o avaliador encontra ambos os valores e aprova R$ 100 sem motivo. A viagem continua aprovada e a prestação fica pendente.
- [ ] [**A43**](../PRD.md#a43) · Ajustar sem motivo ou para zero e reprovar sem motivo são recusados. Ajustar com motivo para R$ 85 registra esse valor e abre a prestação.
- [ ] [**A43**](../PRD.md#a43) · Reprovar com motivo encerra somente aquela verba, sem prestação, custo ou bloqueio financeiro por ela. Outra pessoa do mesmo pedido continua aguardando decisão.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Duas decisões concorrentes para a mesma revisão produzem uma única decisão final. O solicitante recebe um e-mail e um aviso interno dessa decisão.
- [ ] [**A06**](../PRD.md#a06) · Um gerente local com o grupo de avaliação decide uma verba de outra filial da mesma empresa. Remover o último grupo que concede a ação impede nova decisão.
- [ ] [**A34**](../PRD.md#a34) · O solicitante, o Gestor Geral e o membro do setor sem a concessão específica não decidem verba por simples acesso à Logística.
- [ ] [**A44**](../PRD.md#a44) · Complementar em R$ 10 uma decisão de R$ 100 mantém a decisão original e produz R$ 110 disponíveis. Repetir o mesmo comando mantém R$ 110. Recusar complemento zero, negativo ou de verba reprovada.
- [ ] [**A17**](../PRD.md#a17) · Com ida em janeiro e volta em fevereiro, a pendência de decisão após aprovação atinge janeiro. A reprovação libera essa verba. A aprovação mantém a exigência da prestação.
- [ ] [TRD § 11.2](../TRD.md#sgi-11-2) · Com duas decisões pendentes em uma competência vencida, o avaliador recebe um resumo às 08h. Resolver ambas interrompe o lembrete, mesmo restando uma prestação ou devolução.

## 4. Open Questions

None.
