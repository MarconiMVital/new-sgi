# Verbas individuais

A aprovação da viagem pela matriz encaminha cada verba ao Financeiro. O mesmo vale para a criação direta de uma viagem já aprovada. O participante pode ser um colaborador sem conta. A revisão da verba acompanha o beneficiário e independe da revisão do transporte. A viagem mantém sua aprovação quando a pessoa recebe uma decisão financeira. [SPEC 15](./specs/SPEC_15_Verbas.md) · [Solicitações](solicitacoes.md)

## Uso e permissões

O painel em `/workspace/finance` leva à fila em `/workspace/allowances`. A seção Controle de Gastos de Logística e a concessão empresarial `allowance.decide` habilitam essas entradas. Um gerente local com essa concessão pode avaliar outra filial da mesma empresa. A fila exibe quatro categorias. As três primeiras contam pessoas com verba e a categoria “Sem verba” conta pedidos aprovados que dispensam verba.

| Ação | Autorização original | Prestação |
|---|---|---|
| Aprovar | Copia integralmente o valor revisto pela matriz. Motivo opcional. | Pendente |
| Ajustar | Registra um valor positivo e a justificativa. | Pendente |
| Reprovar | Encerra a avaliação com motivo, sem valor autorizado. | Dispensada |
| Complementar | Acrescenta uma autorização positiva, identificada por autor e instante. | Mantém a obrigação existente |

O solicitante recebe a decisão individual no aplicativo e por e-mail. A reprovação inclui o motivo nos dois canais. O titular de uma concessão de prestação ou de leitura de relatórios precisa de concessão própria para decidir. [Avisos e operação](verbas-avisos.md)

## API e contrato da prestação

No painel, “Em avaliação” conta as decisões pendentes de todas as competências. “Valor em análise” soma os valores revisados da competência atual. Se as seis pendências forem de meses anteriores, o painel apresenta 6 e R$ 0,00. [Regressão de interface](evidencias/verbas/regressao-integrada.md)

Os quatro endpoints ficam sob `/api/v1/allowances`. O GET na coleção recebe categoria e paginação, retorna itens e inclui total, contagens, soma das decisões pendentes em centavos da competência atual em São Paulo e cursor no envelope. O GET por ID traz histórico e totais. Os comandos são `POST /{id}/decisions` com `revision`, `decision`, `reason` e `final_cents` conforme a ação, e `POST /{id}/supplements` com `revision` e `amount_cents`. Ambos exigem o contexto atual da sessão, origem autorizada e `Idempotency-Key`. No JSON, valores monetários são strings decimais de centavos. No banco são inteiros de 64 bits. A soma da fila usa precisão suficiente para agregar várias verbas. [Contrato](../lib/allowances/contracts.ts)

A SPEC 16 recebe a verba, a revisão, a data civil da saída, a autorização original, cada complemento, o total e o estado da obrigação. Somente a declaração de uso pela 16 poderá produzir custo. A 15 disponibiliza `sgi.module_open_decisions` para a guarda da SPEC 04. A 16 entrega a origem das prestações abertas; a 21 e a 23 usarão a competência no fechamento.

As fotografias históricas de pedidos continuam legíveis. O leitor atual permite consultar estados diferentes no mesmo pedido e filtrar pela existência de uma verba na categoria. A aplicação solicita a leitura atual com `X-SGI-Request-View: 3`. Abas anteriores recebem o formato original, com totais e páginas dos pedidos que conseguem exibir. O detalhe de um pedido que já recebeu decisão financeira informa conflito a essas abas. [Evidências e limites](evidencias/verbas/aceite.md)
