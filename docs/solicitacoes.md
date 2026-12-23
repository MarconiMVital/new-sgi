# Solicitações de logística

O solicitante abre **Minhas solicitações** para acompanhar as solicitações e criar um pedido de Pessoas, Materiais ou Pessoas e materiais. No transporte de pessoas, percorre o trajeto, a equipe e as necessidades da viagem. Informa os municípios do IBGE, a data e o horário de saída, os projetos, a equipe e suas necessidades de transporte, hospedagem e verba. Um participante pode ser colaborador sem conta. A verba é individual e usa centavos inteiros. O pedido pode ter um tipo de veículo comum ou tipos distintos para deslocamento e execução. A solicitação de tipo usa o catálogo ativo da empresa. A escolha do veículo concreto cabe à matriz.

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
| `GET /requests/shipment-parties` | Pesquisa paginada das contas elegíveis da empresa para o envio. Cada opção contém o identificador da conta e o nome do colaborador. |
| `POST /requests` | Criação comum pendente. A criação direta do titular registra uma única revisão aprovada, com suas atribuições e verbas. |
| `POST /requests/{id}/resubmissions` | Recebe a revisão devolvida e o formulário corrigido. Preserva o ID e as fotografias anteriores. Um pedido legado sem projeto exige seleção antes do reenvio. |
| `POST /requests/{id}/decisions` | Aceita uma decisão por revisão pendente. Aprovação confirma veículo ativo da empresa e valor positivo de cada beneficiário. |
| `GET /selectors/projects?purpose=request&with_revision=true` | Projeta as opções autorizadas com a revisão do projeto. Se ele mudar, a pessoa pode selecioná-lo novamente e conservar o preenchimento. |

Os comandos usam a origem, o contexto de sessão e uma chave de idempotência. O recibo vincula intenção, autor e conteúdo. A gravação reúne revisão, fotografia, auditoria e obrigações de aviso em uma transação. Decisões concorrentes sobre a mesma revisão têm um único resultado de negócio. Devolução e reprovação conservam o motivo no histórico. A reprovação encerra a viagem sem criar atribuição, custo ou avaliação financeira. [Avisos, entrega e conciliação](solicitacoes-avisos.md)

## Envio de materiais

A aplicação usa `X-SGI-Request-View: 5` nas leituras e mutações de solicitações. Clientes das versões anteriores continuam com a representação de Pessoas. O seletor de modalidade determina a sequência do formulário. Materiais tem três etapas, Pessoas quatro e a modalidade mista cinco. Ao mudar de modalidade, o formulário descarta os dados das etapas removidas.

O pedido de Materiais exige necessidade de transporte, ao menos um item com descrição e quantidade inteira positiva e destinatário ativo. O remetente vem da sessão. Na criação direta, o Gestor Geral pode indicar outro remetente elegível. A modalidade mista valida a equipe e o envio na mesma solicitação. Cada anexo novo passa pela reserva e inspeção de arquivos. O comando de gravação recebe a referência do rascunho, encaminha seu digest ao banco e mantém o vínculo com o envio. A correção preserva a fotografia das revisões anteriores.

A aprovação comum e a criação direta de materiais geram um protocolo com conteúdo congelado. A entrega do arquivo e do aviso ocorre após a confirmação da transação. Na criação direta, a comunicação às partes identifica a autoria. O feed de avisos `workspace-v3` apresenta o número do protocolo e a pessoa que criou a solicitação.

O roteiro de aceitação usa `node scripts/requests-dev-check.ts --dev --materials` em loopback com a aplicação ligada a `sgi-dev`, ou `--preview --materials` com o SHA e deployment da branch. O cenário solicita material, devolve e corrige a quantidade, confere o histórico, aprova, repete o comando e cria uma solicitação mista direta com verba. [Matriz dos critérios](evidencias/auditoria-specs-01-16.md)

## Integrações com as demais especificações

- **SPEC 13.** A aprovação grava `transport_assignments` com veículo, etapa, autor e início de vigência calculado pela partida em `America/Sao_Paulo`. A SPEC 13 usa essa atribuição para substituição, quilometragem e término.
- **SPECs 15 e 16.** `allowances` conserva o valor solicitado e o revisto pela matriz. A aprovação inicia `awaiting_finance` por beneficiário. O valor final, a decisão financeira individual, os complementos e a prestação pelo uso real têm seus próprios comandos posteriores.
- **SPEC 14.** A consulta própria das partes e a confirmação de recebimento constituem o fluxo posterior do protocolo. O pedido de materiais, seus anexos, a emissão e a autoria pertencem à solicitação.

### Retomar um documento de protocolo no Dev

O renderizador reserva o mesmo protocolo até seis vezes. O operador do banco consulta a situação e a última retomada no inventário.

```sql
select org_id, protocol_id, revision, attempts, available_at, state, last_recovery_at
from sgi.protocol_render_inventory
where state in ('exhausted', 'ineligible', 'missing_job')
order by issued_at;
```

Para uma linha `exhausted`, confirme a recuperação do Storage, da Edge ou do agendador. No SQL do operador, use o UUID do protocolo identificado no inventário e um UUID novo para essa intervenção. Guarde a chave para repetir a mesma tentativa se a resposta for perdida.

```sql
select sgi.retry_protocol_render(:'protocol_id'::uuid, 'renderer_restored', :'command_id'::uuid);
```

No exemplo, os nomes precedidos por dois-pontos são variáveis do psql. Os motivos aceitos são `storage_restored`, `renderer_restored` e `worker_restored`. A agenda existente recolhe o job pelo mesmo ID. Consulte o inventário até `rendered` e confira o motivo, o horário e o operador em `sgi.protocol_render_recoveries`. O conteúdo e a revisão vêm da aprovação original. Uma empresa suspensa ou de outra geração exige conciliação do contexto. Um lease em vigor deve terminar ou expirar antes da retomada.
