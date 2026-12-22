# Transporte e término da viagem de Pessoas

A aprovação na fila da matriz e a criação direta usam o mesmo comando da [SPEC 12](solicitacoes.md). Em cada etapa o Gestor Geral escolhe Veículo da empresa, Aluguel, Ônibus ou Veículo particular do solicitante. Somente Veículo da empresa exige o UUID da frota ativa. O cadastro pode identificar esse veículo como Ônibus e Alugado. O tipo solicitado, a propriedade do cadastro e o transporte escolhido são independentes.

No detalhe de uma viagem aprovada em `/workspace/requests/{id}`, a situação da viagem acompanha a decisão operacional, a verba e o histórico. As ações de substituição, quilometragem e retorno abrem, respectivamente, `/transport`, `/usage` e `/return-date` sob o mesmo pedido.

| Método e recurso em `/api/v1/requests/{id}` | Acesso e contrato |
| --- | --- |
| GET `/transport` | `request.read` próprio/empresarial ou titular com a ação operacional. Inclui datas, situação, escolhas, histórico, projetos do pedido e lançamentos. A disponibilidade em outras viagens é restrita ao titular com revisão. |
| POST `/transport-replacements` | Titular + `request.review`. Recebe `revision, assignment_id, vehicle_id, effective_at, reason`. A atribuição identifica a etapa. A escolha original é preservada mesmo quando o trecho é substituído antes da partida e dura zero. |
| PUT `/usage/{day}/{vehicleId}` | Titular + `trip.usage`. Recebe `revision, entries:[{project_id,km}]`. Km viajam como texto decimal, até três casas, com ponto no JSON. Substitui o conjunto desse veículo e dia. Um dia coberto por duas etapas do mesmo veículo aceita um único conjunto. |
| PUT `/extension` e `/final-date` | Titular + `request.review`. Recebem revisão e, respectivamente, `extended_until` ou `final_date`. A antecipação exige partida ocorrida e cobertura dos usos existentes. Sem previsão, informar a data final na Logística funciona independentemente de Rateio. |

O menu **Transportes** abre o seletor de viagens aprovadas. A consulta paginada `GET /api/v1/requests/transport-options` projeta apenas data, trajeto e ações disponíveis. Para o titular com apenas `trip.usage`, o primeiro trecho de frota precisa ter começado. A mesma regra protege o acesso por UUID. Os km lançados no dia da partida exigem vigência já iniciada no relógio do servidor.

A data original permanece em `return_date`. A data efetiva prioriza término informado, prorrogação e previsão original. O dia efetivo é inclusivo em America/Sao_Paulo. A situação e a disponibilidade são derivadas também nas leituras, independentemente de job. A projeção privada `sgi.module_open_trips` atende à [proteção dos módulos](modulos.md). As obrigações de recebimento seguem o produtor da SPEC 14.

O servidor confere a sessão e o contexto, valida a origem das mutações e usa o broker privado. O banco confere empresa, grant, titularidade, estado e última revisão sob trava. Uma gravação reúne o negócio, o evento da viagem, a auditoria e o recibo de idempotência. O histórico oferece ao consumidor futuro os intervalos, o veículo, a competência de saída e a revisão correspondente. O hodômetro manual tem registro próprio. A avaliação da verba permanece independente da viagem.

A aprovação de pedido submetido continua usando o [aviso da decisão](solicitacoes-avisos.md). Os comandos posteriores da viagem não acrescentam e-mail ou aviso interno. A integração de combustível, prévia e fechamento pertence às SPECs 21–26.

## Instalação, compatibilidade e recuperação

Aplicar primeiro as migrations `trip_assignments`, `trip_commands`, `trip_options_and_elapsed_use` e `trip_read_eligibility` já conferidas e ensaiadas. O gateway original e a fotografia da SPEC 12 conservam seu formato para a aplicação anterior. `sgi.request_detail_v2` fornece a fotografia completa da escolha, inclusive sem frota. Os registros anteriores usam a fotografia original. Uma vez gravadas escolhas novas, usar um build com o leitor v2 para consultar o histórico integral.

Na regressão, interromper os testes do Dev, preservar os dados e voltar a servir uma versão compatível com v2, ou corrigir por nova migration/PR. Se o problema estiver nos editores, o leitor e os dados permanecem disponíveis durante a correção. Comparar revisão e recibo antes de repetir uma gravação de resultado incerto. A trilha dos avisos existentes segue o runbook da SPEC 12.

O roteiro `node scripts/requests-dev-check.ts --dev --transport --manager-without-request-grant` usa o servidor em 127.0.0.1:3196 ligado exclusivamente ao Dev pessoal. Na Preview usar `--preview`, SHA integrado, ID do deployment e o mecanismo de acesso do projeto. A opção do gerente corresponde à fixture hospedada de frota com leitura de pedidos ausente. O modo padrão exercita a leitura empresarial quando concedida. O roteiro verifica sessões separadas, autorização, 30/80 km, correção de A, término e verba preservada. [Matriz de aceite](evidencias/transportes/aceite.md)

Na edição de km, mudar o dia ou veículo com um preenchimento alterado abre uma confirmação. Cancelar mantém os valores em memória. Descartar carrega o conjunto do destino escolhido. Os controles da quilometragem ficam bloqueados durante a gravação. Quando uma revisão retira o veículo selecionado, o titular precisa escolher outro antes de registrar os km desse veículo.
