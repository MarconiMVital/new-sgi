# Aceite da SPEC 13 em viagens de Pessoas

| Critério | Cenário local e resultado | Fronteira |
| --- | --- | --- |
| Transporte e A39 | Aprovação e criação direta usaram cada uma das quatro escolhas, etapa comum ou par completo. Veículo da empresa preservou UUID, tipo Ônibus e propriedade Alugado. Cadastro inativo e etapa ausente foram recusados. | Leitor legado validado com os contratos estritos da SPEC 12. A projeção v2 devolveu as escolhas completas, inclusive na fotografia de uma aprovação sem placa. |
| A41 | Troca antes da saída preservou a escolha anterior sem trecho percorrido. No mesmo projeto/dia, 30 km em A e 80 em B passaram para 35,125 em A e 80 em B. Duplicidade, valor inválido, referência alheia e troca que deixaria uso sem cobertura foram recusados. | Histórico, decisão operacional e verba em avaliação preservados. Protocolo cabe à 14. Decisão financeira e prestação reais cabem a 15/16. Hodômetro manual cabe à 17. |
| A42 | A viagem prosseguiu às 23h59 de São Paulo e encerrou à virada. Outra atribuição futura impediu a liberação. Sem previsão e com Rateio desligado, a Logística informou o fim. Em duas conexões, prorrogação e antecipação concorrentes produziram um vencedor. | Datas original e efetiva continuam identificáveis. A segunda interface, na prévia, depende das SPECs 21/23. |
| A17 e A49 | Pedido devolvido sem previsão afeta o dia da ida. De 30/01 a 02/02 inclui os dois meses. Antecipação que cortaria uso e prorrogação que reativaria veículo excluído foram recusadas. | O bloqueio financeiro do fechamento depende de 21/23. A exclusão operacional e sua corrida com atribuição pertencem à 20. A identificação temporal do abastecimento e o recálculo real pertencem a 22–24. |
| Escopo, concorrência e tentativas | Sessões controladas por empresa e papel, concessão isolada de uso, encerramento de sessão, recibo idempotente, conflito, rollback e acesso direto bloqueado. O histórico da decisão operacional e as obrigações de entrega não se multiplicaram. | O evento de aprovação continua na outbox da SPEC 12. Entrega pelo provedor e recebimento na caixa têm evidências próprias. |
| Desativação da Logística | A projeção real de viagens futuras, em curso ou sem previsão substituiu a fixture de `module_open_trips`. A virada ou o término explícito atualizam a pendência sem cron. | A ausência do produtor de protocolos da 14 ainda pode impedir a desativação completa. |

[SQL da SPEC 13](../../../supabase/tests/trips.sql) · [Disputa em conexões independentes](../../../supabase/tests/concurrency/trips.sql) · [Contrato e recuperação](../../transportes.md)

## Ambientes

A verificação local usa PostgreSQL e Supabase em Docker. O Vitest também usa PGlite para os contratos de autenticação, testes de componentes e HTTP controlado. O resultado de autorização e vigência da SPEC 13 vem do PostgreSQL. As capturas de interface com dados controlados não atestam persistência ou chegada de e-mails.

O relatório autenticado é produzido por `scripts/requests-dev-check.ts` com `--transport`. Cada tentativa tem um identificador de ensaio. Em Dev, usar a conta e as empresas de teste. Na Preview, conferir o SHA, alias e deployment antes e depois da sessão. O registro de release no PR reúne o resultado do Dev e o resultado do SHA integrado.

Na candidata da feature, a atualização do emulador passou das 53 migrations de origem às 57 da SPEC 13. Outro contêiner instalou as 57 desde zero e executou a suíte da viagem com duas empresas. A execução integral no emulador atualizado passou por 21 arquivos SQL e 10 roteiros de concorrência, inclusive as recusas de uso antes da partida e de replay fora do escopo. O Vitest executou 413 testes, com 88,55% de cobertura geral de ramos e 98,22% em `lib/requests`. A suíte Deno passou nos 47 testes existentes. O build Next e os 32 cenários Playwright passaram, incluindo os estados de transporte nos dois formatos. [Comparações de interface e acessibilidade](interface.md)
