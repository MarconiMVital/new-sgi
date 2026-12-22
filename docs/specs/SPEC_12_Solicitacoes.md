# Solicitação, correção e decisão da matriz

**Stage:** 4<br>
**Depends on:** [Cadastro, transferência e documentos de veículos](./SPEC_11_Frota.md)<br>
**Source:** [PRD F01](../PRD.md#f01) · [PRD F04](../PRD.md#f04) · [PRD § 7](../PRD.md#prd-7) · [RN01](../PRD.md#rn01), [RN02](../PRD.md#rn02), [RN03](../PRD.md#rn03), [RN04](../PRD.md#rn04), [RN05](../PRD.md#rn05), [RN11](../PRD.md#rn11) · TRD [§ 4.4](../TRD.md#sgi-4-4), [§ 5.4](../TRD.md#sgi-5-4), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.1](../TRD.md#sgi-8-1), [§ 11.1](../TRD.md#sgi-11-1), [§ 12.2](../TRD.md#sgi-12-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15030) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15070) · [Índice](./SPEC_INDEX.md#fluxo-12)

## 1. Business Rules

1. Em `requests`, determinar autor, solicitante e unidade pela sessão. Exigir cidades do catálogo, data e horário da saída e ao menos um projeto distinto em `request_projects`. Se informado, o retorno deve ser na data da ida ou depois.
2. Em Pessoas, exigir ao menos um colaborador elegível em `participants`, a mobilização, a necessidade de veículo comum ou por etapa e as respostas sobre hospedagem e verba. Exigir tipo de hospedagem somente quando necessária. A mobilização refere-se ao veículo usado no local.
3. Em Materiais, exigir necessidade de transporte, itens descritos com quantidades inteiras positivas e destinatário elegível. Em Pessoas e Materiais, conferir ambos os conjuntos na mesma solicitação.
4. Revisar somente respostas aplicáveis, observações e valor de cada participante beneficiado. Remover campos abandonados ao trocar o tipo antes de enviar.
5. Criar a primeira revisão pendente para o solicitante comum. Permitir a devolução, o reenvio do mesmo pedido, a reprovação ou a aprovação conforme § 8.1. Conservar `request_events`, anexos anteriores e autorias. Aplicar o motivo proposto para devolução e reprovação.
6. Ao aprovar, confirmar o transporte, manter ou corrigir para um valor positivo cada verba e comunicar a decisão. Reservar ao Financeiro a reprovação individual. Reprovar a viagem encerra o fluxo sem protocolo, custo ou avaliação financeira.
7. Na criação direta pelo Gestor Geral, aprovar de imediato, inclusive em registro retroativo. Exibir “Criado pelo Gestor Geral” e identificar a pessoa. Gerar as mesmas pendências financeiras e o mesmo protocolo aplicável à aprovação comum.
8. Nos pedidos de materiais, manter cada anexo novo em quarentena até aprovação da inspeção e confirmação do vínculo. Um reenvio conserva os anexos válidos das revisões anteriores.
9. Na solicitação, indicar o tipo necessário pelo catálogo ativo da empresa para o transporte comum ou por etapa, sem exigir modalidade de propriedade.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Exigir `request.create` para enviar. Somente o solicitante original reenvia o pedido devolvido. O titular da matriz segue a criação direta mesmo quando também possui o grupo básico.
- Usar `request.read` no próprio pedido para o solicitante e em toda a empresa para gerentes locais e Gestor Geral com o escopo correspondente. Restringir `request.review` ao Gestor Geral da matriz.
- Participação na viagem, setor Financeiro e acesso ao protocolo não concedem por si sós acesso ao pedido completo.

## 3. Acceptance Criteria

O recorte de Pessoas cobre veículo da empresa, atribuição inicial e verba individual até a entrada em avaliação. A [matriz de aceite](../evidencias/solicitacoes/aceite.md) registra a parte exercitada de cada critério, os ambientes e as integrações que dependem das SPECs 13 a 16. O [contrato de solicitações](../solicitacoes.md) descreve a autoria, os comandos e as fronteiras com transporte e finanças.

### Preenchimento

- [ ] [**A34**](../PRD.md#a34) · Enviar Pessoas com um colaborador sem conta e verba válida cria um pedido pendente. O passageiro não recebe acesso ao pedido.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Para cada tipo, inclusive na criação direta, omitir cidade, saída ou projeto ou escolher retorno anterior à partida impede a gravação e identifica o campo.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Selecionar veículos distintos exige os tipos para deslocamento e execução. Solicitar hospedagem sem tipo bloqueia a etapa. Desmarcar a necessidade dispensa o tipo.
- [ ] [**A02**](../PRD.md#a02) · Materiais sem item ou com quantidade zero não segue. Pessoas e Materiais sem equipe também não segue. A combinação válida gera um pedido único.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Mudar de Pessoas e Materiais para Materiais antes de enviar retira participantes, hospedagem e verbas da revisão e do registro enviado.
- [ ] [**A26**](../PRD.md#a26) · Tentar selecionar um colaborador ou um projeto de outra empresa é recusado. Os seletores não dão acesso ao cadastro completo.

### Revisão e histórico

- [ ] [**A03**](../PRD.md#a03) · Filtrar por período, estado da logística e estado da verba mostra apenas os pedidos do solicitante básico. Outro passageiro sem direito próprio não os abre.
- [ ] [**A04**](../PRD.md#a04) · Um gerente local consulta pedido de outra filial da empresa, mas não aprova, devolve ou reprova sem ser o titular da matriz.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · Devolver e reenviar duas vezes mantém o ID, as respostas e anexos das revisões anteriores. Somente o solicitante efetua a correção. Uma decisão sobre revisão anterior é recusada.
- [ ] [**A21**](../PRD.md#a21) · Ao reenviar pedido devolvido migrado sem projeto, a falta é apontada. Selecionar o projeto permite enviar o mesmo pedido à matriz com histórico.
- [ ] [**A01**](../PRD.md#a01) · Aprovar uma viagem com verba coloca a viagem em aprovada e a verba em avaliação. A decisão individual posterior não reabre a viagem.
- [ ] [**A02**](../PRD.md#a02) · A devolução e a reprovação não criam protocolo. A reprovação encerra o pedido sem custo ou avaliação pendente. Cada decisão avisa por e-mail. A devolução inclui acesso à correção no aplicativo.
- [ ] [**A40**](../PRD.md#a40) · Com os dois grupos, o Gestor Geral cria uma solicitação mista aprovada, com autor identificado e um protocolo. A verba permanece na fila do Financeiro.
- [ ] [**A54**](../PRD.md#a54) · Um novo anexo com inspeção pendente ou recusada não fica acessível pelo pedido nem substitui o anexo aprovado da revisão anterior. Após a aprovação, a mesma tentativa não duplica o vínculo.
- [ ] [TRD § 8.1](../TRD.md#sgi-8-1) · O solicitante seleciona um tipo ativo para cada etapa sem escolher propriedade. O tipo continua disponível mesmo que a frota tenha veículos desse tipo em modalidades diferentes.

## 4. Open Questions

None.
