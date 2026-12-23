# Recuperação de arquivos e prestações

Em 23/12/2026 a cópia dos objetos privados do Supabase local do SGI preservou 29 objetos e 120.018.950 bytes no repositório de contingência da estação. Cada objeto e o manifesto ficaram cifrados. O monitor verificou os checksums dos envelopes e a idade da cópia. A restauração em diretório novo encontrou 38 referências excluídas, privadas ou revogadas no inventário atual. Nenhuma se tornou disponível no destino. A idade do ponto foi de 1 segundo e a conciliação levou 16 ms. As duas pastas privadas de cópia e custódia estão sob `artifacts/`, fora do Git. A estação e seu disco constituem um único ponto de falha.

O teste com protocolo sintético recuperou exatamente os bytes e a versão de um PDF elegível. Outra rodada simulou exclusão posterior, revogação, versão divergente, objeto faltante, conteúdo alterado e órfão. Somente o PDF íntegro entrou no diretório de arquivos conferidos. A versão atual do banco continuou contendo cada vínculo. O teste também cobriu mudança durante a captura, cópia incompleta, idade acima de 24 h e rotação de um ponto com mais de 30 dias. [Testes de arquivos](../../../tests/storage-recovery.test.ts)

O ensaio financeiro criou duas empresas fictícias pelas fixtures e registrou uma prestação de R$ 100 autorizados, R$ 85 utilizados e devolução acumulada de R$ 10. Um dump lógico cifrado foi restaurado em outro banco descartável sem Cron, filas, credenciais de entrega nem aplicação conectada. Reaplicamos a revogação de um grupo ocorrida depois da cópia, encerramos as sessões restauradas e invalidamos desafios e tickets. Conferimos a impossibilidade de usar as sessões anteriores, a autoria, as duas revisões encadeadas, a competência de janeiro e a fonte única de R$ 85. Na resolução de um segundo do relógio, a idade do dump foi de 0 s e a restauração com conciliação levou 1 s. [Ensaio do banco](../../../scripts/recovery-database-drill.sh)

Em outro ensaio de 23/12/2026, o ponto cifrado continha dois erros técnicos com mais de 90 dias e dois acessos com mais de seis meses. Após a cópia, a origem aplicou guarda a um registro de cada categoria e expurgou os outros dois. O destino isolado conciliou os IDs e os vínculos de guarda com a origem, reaplicou os prazos e conservou exatamente os dois registros sob guarda, junto com a revogação de acesso e a prestação. A idade do ponto foi de 1 s e a restauração e conciliação terminaram no mesmo segundo do relógio. [Conciliação dos registros](../../../scripts/recovery-log-reconciliation.sql)

A suíte SQL do Supabase local também conferiu o inventário de anexos de materiais após duas devoluções. O original e a prévia do anexo retirado continuaram vinculados ao histórico do solicitante. O destinatário recebeu `NOT_FOUND` ao tentar a leitura do anexo histórico. A troca de uma solicitação Mista para Pessoas preservou a referência ao anexo do envio anterior. Os testes do executor conferiram separadamente a restauração dos bytes íntegros e a identificação dos órfãos por bucket e chave. [Teste SQL](../../../supabase/tests/shipments.sql) · [Teste do executor](../../../tests/storage-recovery.test.ts)

## Operação dos arquivos

Usar Node 24, OpenSSL 3 com CMS e um diretório privado com modo 0700. O processo de cópia recebe apenas o certificado público do destinatário. A chave privada de recuperação fica com o operador responsável pela restauração e deve ter modo 0600. No piloto, o executor diário deve gravar em um repositório independente, com credenciais e região autorizadas. A rotina também aceita diretório privado local para contingência. [Implementação](../../../scripts/storage-recovery.ts)

| Configuração do executor | Finalidade |
| --- | --- |
| `SGI_RECOVERY_REPOSITORY` | Diretório de cópias cifradas com acesso separado. |
| `SGI_RECOVERY_ENVIRONMENT` | `sgi-dev` para o projeto pessoal ou `local-synthetic` para o emulador do SGI. Usar um diretório por ambiente. |
| `SGI_RECOVERY_DATABASE_URL` | Conexão privada de leitura das tabelas de referências e de metadados do Storage. Na restauração, usar um inventário reconciliado com as exclusões e revogações correntes. |
| `SGI_RECOVERY_STORAGE_ORIGIN` e `SGI_RECOVERY_STORAGE_KEY` | Origem do Storage do mesmo ambiente e credencial de leitura privada. Usadas somente para a cópia. |
| `SGI_RECOVERY_CERTIFICATE` | Caminho do certificado público para cifrar. |
| `SGI_RECOVERY_PRIVATE_KEY` | Caminho da chave de abertura para restaurar em ambiente isolado. |
| `SGI_RECOVERY_OPENSSL` | Caminho opcional do executável OpenSSL 3, quando o binário padrão é diferente. |

Com o ambiente carregado de um gerenciador privado, o executor usa os comandos abaixo. O primeiro deve rodar diariamente, com margem para repetição antes de 24 h. O segundo pode ser agendado de hora em hora. Falha do executor e saída 2 do monitor são incidentes. O nome devolvido pela cópia identifica o ponto para a restauração.

```sh
node scripts/storage-recovery.ts backup
node scripts/storage-recovery.ts status
node scripts/storage-recovery.ts restore "$SGI_RECOVERY_COPY" "$SGI_RECOVERY_NEW_PRIVATE_DIRECTORY"
```

A consulta parte das referências da aplicação e dos metadados do Storage. Inclui original, versão do documento veicular, prévia, staging, legado e PDF de protocolo, com ID de empresa e entidade, ID e versão do objeto, tamanho e SHA-256. Objetos de buckets privados sem referência ficam classificados como órfãos. A cópia verifica os bytes, relê o inventário, protege o manifesto e publica o diretório completo por rename. Uma cópia bem-sucedida remove pontos anteriores à janela móvel de 30 dias. [Consulta de inventário](../../../scripts/recovery-inventory.sql)

Para restaurar, usar destino novo em stack isolado com os consumidores e as entregas pausados. A rotina confere IDs, versão, tamanho, digest e situação vigente. O manifesto de saída enumera somente os bytes íntegros que passaram na conciliação. O JSON privado de conciliação identifica falhas por referência. O operador mantém bloqueados os vínculos com lacunas até dispor de outra cópia conferida. O ambiente isolado só pode receber tráfego depois da reaplicação dos descartes e revogações e da validação de acesso. A rotina de arquivos termina antes dessa liberação.

## Repetição do ensaio financeiro

```sh
DOCKER_CONTEXT=colima bash scripts/recovery-database-drill.sh
```

O roteiro verifica o socket local, usa o contêiner `supabase_db_new-sgi` e cria origem e destino com nomes aleatórios. Importa DDL e catálogos para a origem, cria os dados fictícios pelos gateways e cifra o dump desses dados. A limpeza final remove apenas os dois bancos do ensaio e o diretório temporário de sua chave. No piloto, permanecem a configuração do destino independente autorizado, o agendamento persistente nesse executor, a validação do PITR no plano pago e a medição de RPO e RTO com volume representativo. Repetir a restauração isolada antes da liberação e a cada trimestre. [TRD, continuidade](../../TRD.md#sgi-10-4)

Para reconciliar os registros de retenção em um destino isolado, o inventário corrente deve estar completo e ter a mesma origem do ponto restaurado. Consultar erros técnicos e eventos de admissão em uma única leitura consistente, incluindo o ID e a referência vigente de guarda. Em caso de perda do inventário corrente, manter o destino fechado até obter uma referência que permita reaplicar os descartes. [Roteiro executável](../../../scripts/recovery-database-drill.sh)
