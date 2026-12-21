# Solicitações de viagens de Pessoas

O solicitante abre **Minhas solicitações** para acompanhar suas viagens e criar um pedido. Informa os municípios IBGE, a data e o horário de saída, os projetos, a equipe e suas necessidades de transporte, hospedagem e verba. Um participante pode ser colaborador sem conta. A verba é individual e usa centavos inteiros. O pedido pode ter um tipo de veículo comum ou tipos distintos para deslocamento e execução. A solicitação de tipo usa o catálogo ativo da empresa. A escolha do veículo concreto cabe à matriz.

| Quem atua | Direito e resultado |
| --- | --- |
| Solicitante com Logística e `request.create` | Envia em nome próprio. A sessão determina a conta, o autor e a unidade. Corrige exclusivamente pedidos seus devolvidos. |
| Solicitante com `request.read` próprio | Consulta detalhe, histórico e lista dos seus pedidos. Período de saída, logística e situação da verba restringem itens e total pelo mesmo conjunto. |
| Gerente local com `request.read` empresarial | Consulta pedidos das filiais da própria empresa, inclusive de outra unidade. |
| Titular da matriz com `request.review` | Analisa a revisão pendente, devolve com motivo, reprova com motivo ou aprova com atribuição e valores revisados. Com criação direta autorizada, registra também viagens retroativas já aprovadas e identificadas com sua autoria. |
| Passageiro ou integrante do Financeiro | O vínculo de participação e o setor, por si sós, não concedem acesso ao pedido completo. A decisão por beneficiário pertence ao fluxo financeiro. |

## Interface e comandos

A entrada é `/workspace/requests`. O formulário em `/new`, a fila em `/queue` e a correção em `/{id}/correct` usam esse prefixo. O servidor autentica cada leitura e cada escrita. Os contratos Zod validam a entrada antes de acionar o gateway privado `sgi.request_command` pelo broker. O gateway resolve empresa, unidade, direitos, titular vigente e vínculo com o pedido. As tabelas têm RLS e acesso direto revogado. A API responde com cache privado desativado. [Contratos](../lib/requests/contracts.ts) · [API](../lib/requests/http.ts)

| Método e caminho em `/api/v1` | Contrato |
| --- | --- |
| `GET /requests` e `GET /requests/{id}` | Lista paginada e detalhe com autoria, eventos e revisões. O cursor assinado está vinculado à sessão e aos filtros. |
| `POST /requests` | Criação comum pendente. A criação direta do titular registra uma única revisão aprovada, com suas atribuições e verbas. |
| `POST /requests/{id}/resubmissions` | Recebe a revisão devolvida e o formulário corrigido. Preserva o ID e as fotografias anteriores. Um pedido legado sem projeto exige seleção antes do reenvio. |
| `POST /requests/{id}/decisions` | Aceita uma decisão por revisão pendente. Aprovação confirma veículo ativo da empresa e valor positivo de cada beneficiário. |
| `GET /selectors/projects?purpose=request&with_revision=true` | Projeta as opções autorizadas com a revisão do projeto. Se ele mudar, a pessoa pode selecioná-lo novamente e conservar o preenchimento. |

Os comandos usam a origem, o contexto de sessão e uma chave de idempotência. O recibo vincula intenção, autor e conteúdo. A gravação reúne revisão, fotografia, auditoria e obrigações de aviso em uma transação. Decisões concorrentes sobre a mesma revisão têm um único resultado de negócio. Devolução e reprovação conservam o motivo no histórico. A reprovação encerra a viagem sem criar atribuição, custo ou avaliação financeira. [Avisos, entrega e conciliação](solicitacoes-avisos.md)

## Contratos das próximas etapas

- **SPEC 13.** A aprovação grava `transport_assignments` com veículo, etapa, autor e início de vigência calculado pela partida em `America/Sao_Paulo`. A SPEC 13 usa essa atribuição para substituição, quilometragem e término.
- **SPECs 15 e 16.** `allowances` conserva o valor solicitado e o revisto pela matriz. A aprovação inicia `awaiting_finance` por beneficiário. O valor final, a decisão financeira individual, os complementos e a prestação pelo uso real têm seus próprios comandos posteriores.
- **SPEC 14.** Materiais, Pessoas e Materiais, arquivos do envio, protocolo, recebimento e seus avisos aguardam essa integração. O formulário da SPEC 12 oferece somente Pessoas. A SPEC 09 e os documentos da frota conservam seus caminhos próprios.
