# Registro veicular

Em `/workspace/vehicles`, a empresa consulta veículos ativos, filtra a frota e abre a ficha pelo UUID. A ficha reúne os projetos, documentos e o histórico de unidades. O cadastro funciona com apenas Registro Veicular habilitado. A decisão de transporte usa um seletor próprio para a matriz. [SPEC 11](./specs/SPEC_11_Frota.md) · [Evidências de aceite](evidencias/frota/aceite.md)

## Acesso e contratos

| Operação | Autorização e resposta |
| --- | --- |
| `GET /api/v1/vehicles` e `/vehicles/facets` | Registro Veicular + `fleet.read:org`. Gerente local e Gestor Geral com esse grant veem todas as unidades da sua empresa. Placa, unidade, município, projeto, cliente e interno restringem a mesma consulta usada para o total. A resposta inclui `meta.total` e `meta.next_cursor`. |
| `GET /api/v1/vehicles/{id}` e `/{id}/history` | Mesmo escopo de leitura. A ficha traz os vínculos e as versões de documento. O histórico identifica o veículo pelo UUID, inclusive depois de liberada e reaproveitada a placa. |
| `POST /api/v1/vehicles`, `PATCH /api/v1/vehicles/{id}` | Registro Veicular + `fleet.write:org`. A consulta com `?view=edit` dá ao escritor os dados necessários para editar. O acesso ao conteúdo dos documentos continua a exigir leitura. A transferência é um PATCH com a revisão e o UUID da nova unidade. |
| `POST /api/v1/vehicles/{id}/documents` | Mesmo grant de escrita. Exige revisão, arquivo da reserva, handle, nome, categoria e ano para CRLV. Sem `document_id`, abre uma série. Com o UUID da série, acrescenta uma versão no mesmo veículo. |
| `GET /api/v1/selectors/{units,projects,municipalities,vehicle-catalogs}?purpose=fleet` | O escritor busca referências para o formulário. O projeto inclui código, nome e cliente ou Interno. O formulário vincula por UUID e envia a revisão escolhida. A unidade pode fornecer município inicial. |
| `GET /api/v1/selectors/vehicles?purpose=transport` | Logística e Registro Veicular habilitados, Gestor Geral vigente e `request.review`. Busca por placa ou marca/modelo e pagina por cursor. Retorna somente `id`, `plate`, `make` e `model` de veículos ativos da empresa. |
| `GET /api/v1/notifications` e `PUT /api/v1/notifications/{id}/read` | O Gestor Geral vigente com leitura acessa os próprios avisos de frota. O PUT recebe um objeto vazio. A consulta revalida o titular, a sessão e a empresa. |

As gravações exigem cookie de sessão válido, origem, `X-SGI-Context` e `Idempotency-Key`. A edição e a inclusão de documento conferem a revisão sob trava. O replay de negócio revalida o acesso antes de devolver o recibo. Uma chave repetida com dados divergentes gera `409 IDEMPOTENCY_CONFLICT`. Placa duplicada, vigência sobreposta e revisão desatualizada também retornam 409 com códigos próprios. Uma referência indisponível retorna 404. A aplicação sinaliza campos inválidos e descarta dados de uma sessão revogada. [Contratos HTTP](../lib/fleet/http.ts)

## Identidade, vigência e transferência

A criação exige placa, marca, modelo, unidade e propriedade. O tipo e o projeto são opcionais. A placa ignora caixa, espaços e hífens para a unicidade entre ativos de cada empresa. As FKs compostas preservam a empresa de cada referência. Tipo e propriedade vêm de catálogos independentes. A alteração de uma opção preserva a outra. O município pode ser sugerido pela unidade somente na criação. O PATCH de transferência preserva o município salvo.

Cada fotografia do cadastro vale de `effective_at` inclusivo a `valid_until` exclusivo. O reaproveitamento de placa exige encerrar a vigência anterior no mesmo instante em que se libera a placa. A futura SPEC 20 deve executar esse encerramento em seu comando autorizado. `sgi.historical_vehicle_by_plate` resolve a pessoa jurídica, a placa e o instante para um único UUID. Os vínculos de projeto usam datas inclusivas no fuso de negócio de São Paulo. Dois períodos do mesmo par veículo–projeto só podem se tocar em dias consecutivos.

As SPECs 12/13 devem guardar o UUID do veículo no transporte. Na transação da decisão, devem chamar `sgi.active_transport_vehicle(provider,person,vehicle)`, que consulta o estado vigente do veículo e o mantém sob trava até o commit. O texto da placa serve à exibição. Na SPEC 19, a gravação de serviço deve chamar `sgi.require_vehicle_service_scope` no próprio commit. Esse contrato relê a unidade atual e exige Manutenção e `service.write` no escopo aplicável.

## Documentos, auditoria e avisos

O transporte usa TUS, Storage privado e inspeção da SPEC 09. Uma reserva aprovada só aparece na ficha quando o negócio vincula o arquivo. Uma versão é imutável e identifica série, nome, ano, autor, arquivo e instante. O acesso aos bytes passa por nova autorização pelo pai. Reprovação, expiração ou rollback preservam as versões anteriores. A criação pode vincular o primeiro documento no mesmo comando. [Reserva e conteúdo](arquivos.md)

Cadastro, edição, transferência e publicação de versão registram a revisão e a auditoria na mesma transação. A unidade da **conta que gravou** define o aviso. Quando a conta pertence à filial B, tanto a edição de um veículo de A quanto a transferência B→A geram um evento com as obrigações de aplicativo e e-mail. A ação da matriz fica na auditoria. Durante vacância os canais aguardam o titular elegível. Tentativas sem efeito, negadas ou revertidas preservam a contagem. [Entrega, deduplicação e conciliação](frota-avisos.md)

## Sequência de integração

1. Conferir o projeto pessoal `sgi-dev` (`voiwimgnyneiakdcksot`), o histórico anterior e o SQL revisado. Usar `supabase migration list --linked` e `supabase db push --linked --dry-run` com a conta habilitada, ou a conferência documentada pelo conector pessoal. Os quatro incrementos são `fleet_registry`, `fleet_commands`, `fleet_documents` e `fleet_change_deliveries`. Os três primeiros instalam a persistência, o gateway e o resolvedor de arquivos. O quarto cria o consumidor, trilha e agendamento dos avisos.
2. Aplicar o backend compatível, inclusive a revisão incremental de validação dos arquivos, validar o histórico e a negação de acesso direto. Publicar `fleet-notifications` e a revisão do `file-worker` que valida o conteúdo dentro do SGI. Reutilizar os buckets privados, a função de transferência, os catálogos e os grants existentes. Configurar o agendamento e o modelo de e-mail no ambiente aprovado, com destinos sintéticos. Em regressão, pausar o consumidor, manter as obrigações e corrigir com nova migration.
3. Executar o [ensaio autenticado](frota-avisos.md#ensaio-autenticado-em-dev-e-na-preview) no build da feature. Condicionar o merge à revisão, aos checks e às dependências de documentos e e-mail em Dev. Após o merge por PR em `develop`, verificar Qualidade SGI, Preview SGI, deployment imutável e smoke autenticado fixado ao SHA integrado. O aceite de envio da Brevo e a confirmação na caixa são evidências distintas.
