# SGI · Ensaio de relatórios em Deno

**14/12/2026 · Stage 0 · Dados sintéticos · Validação hospedada pendente**

A prova local sustenta a escolha de duas Edge Functions para os formatos da amostra. O cenário de 10.000 linhas produziu um PDF de 323 páginas e uma planilha de 10.000 itens. Os dois arquivos somam R$ 4.852.410,00 cada. O p95 foi de **423,0 ms** no ensaio com fila e Storage locais. O critério de liberação continua sendo p95 de até **120 s** da confirmação ao par disponível no ambiente de destino.

## Método e resultados

Foram executadas 20 repetições por tamanho em cada ensaio. O p95 é o 19º valor em ordem crescente na série de 20. Cada repetição inicia o PDF e o XLSX em paralelo. O próximo par aguarda o anterior terminar. Cada cenário usa o mesmo conteúdo determinístico por tamanho, em centavos, com a versão `SIM-2026-11-V01`. Os dados representam três origens de custo e 12 códigos de projeto.

| Itens | Total em reais | Páginas | PDF em bytes | XLSX em bytes | Deno isolado p95 | Supabase local p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 44.308,50 | 4 | 4.803 | 5.698 | 132,9 ms | 143,0 ms |
| 500 | 239.382,50 | 17 | 18.956 | 17.164 | 117,2 ms | 126,9 ms |
| 1.000 | 482.005,00 | 33 | 36.606 | 31.194 | 130,4 ms | 134,7 ms |
| 5.000 | 2.424.945,00 | 162 | 179.029 | 144.454 | 240,3 ms | 186,8 ms |
| 10.000 | 4.852.410,00 | 323 | 356.761 | 285.988 | 210,2 ms | 423,0 ms |

**Deno isolado.** No macOS arm64, o [ensaio](../supabase/functions/tests/benchmark.ts) cronometrou a inicialização de dois processos Deno 2.9.5, a produção do par e a escrita em disco. As medições internas de CPU usam tempo de processo do início da chamada até a leitura da resposta. Para 10.000 linhas, os maiores valores foram 192,8 ms no PDF e 98,4 ms no XLSX. O maior RSS observado **ao fim** da renderização foi de 102,2 e 104,1 MiB, respectivamente. A leitura final de memória não mede o pico nem o consumo contabilizado pelo provedor.

**Supabase local.** CLI 2.106.0, Edge Runtime 1.74.1, PostgreSQL 17.6, pgmq 1.5.1, pg_cron 1.6.4, pg_net 0.20.3 e Vault 0.3.1. Ambiente temporário com 2 CPUs virtuais e 3 GiB de RAM. O [teste de integração](../supabase/functions/tests/local.ts) começou antes de publicar os dois IDs e terminou após os dois uploads e o arquivamento das mensagens. Inclui passagem pela fila, chamadas HTTP ao gateway com JWT e segredo do ensaio, geração nas funções e gravação em bucket privado. Um controlador Deno local retira os IDs via Docker e transfere os bytes ao Storage. Os workers do emulador podem ser reutilizados. Os cronômetros dos dois ensaios são independentes.

## O que foi verificado

- Comparação dos SHA-256 em reexecuções. A cada par, verificação de versão, valores e conteúdo após duas leituras concorrentes de cada arquivo. O tempo de releitura ficou fora do p95.
- Abertura independente com PyMuPDF e openpyxl das cinco duplas salvas pelo ensaio isolado. Comparação de 16.600 linhas, cinco colunas por item, datas, projetos, fontes de custo, totais em centavos e numeração de página.
- Acesso sem JWT recusado pelo gateway. Chave incorreta recusada pelas funções. Leitura pública ou anônima do objeto privado recusada.
- Falha forçada na tentativa de XLSX com PDF válido. A segunda retirada obteve somente a tarefa de planilha. O par final permaneceu íntegro. O teste unitário também injeta um erro interno de renderização e confere a resposta sem detalhes sensíveis.
- Limpeza verificada no emulador após as execuções. Nenhum objeto, bucket de prova, usuário, fila ou agendamento residual. Nenhum envio à Brevo.

## Reprodução

A partir da raiz, use as [instruções locais](../README.md#testes-com-supabase-local). O primeiro comando prepara também o cache de dependências Deno. O segundo gera arquivos locais ignorados pelo Git e substitui os resultados anteriores da mesma amostra. O último requer o Supabase local e as funções em execução.

```sh
npm run test:edge
npm run reports:bench -- 20
npm run test:local -- 20
```

Veja `artifacts/reports/summary.json` e `artifacts/reports/sgi-10000.{pdf,xlsx}` após o ensaio isolado. A amostra web de 100 linhas está em `lib/fixtures/report.json`. Atualize-a com `npm run reports:sample` ao modificar a fonte sintética ou os geradores. Nunca coloque dados de negócio nesse arquivo.

## O que falta medir na nuvem

A [referência do Supabase](https://supabase.com/docs/guides/functions/limits) informa 256 MB de memória, 2 s de CPU por worker e duração de 150 s no Free ou 400 s a partir do Pro. Um worker pode atender a mais de uma requisição. Aguardar I/O e usar CPU consomem orçamentos diferentes. Conferir novamente os limites e as métricas no projeto, inclusive inicialização e consumo acumulado. O plano pago por si só não garante a meta.

1. Implantar o fluxo real de [outbox e entrega](../architecture-decisions.md#fundacao-sgi) em `sgi-dev` com dados fictícios. Garantir revalidação do contexto de empresa, permissão e versão. Substituir o controlador de teste por acionamento autenticado após o commit, com recuperação pelo Cron. Os endpoints de prova só aceitam tamanhos conhecidos.
2. Medir desde a confirmação transacional até a disponibilidade do par privado, incluindo espera, consultas, leitura da versão congelada, gravações, verificação e retomada. Registrar p50, p95, máximos, taxas de erro e uso de CPU e memória. Exercitar acessos e confirmações concorrentes, suspensões, quedas e mensagens repetidas.
3. Repetir no plano pago para o piloto autorizado. A previsão inicial é de até 80 usuários. Manter o ensaio do [PRD § 7](../PRD.md#prd-7) com 100 simultâneos, duas empresas, 100 mil solicitações e 10 mil veículos. Reavaliar o tamanho final com o layout completo aprovado.
4. Validar em destinatários controlados a [API da Brevo](https://developers.brevo.com/reference/send-transac-email), os dois anexos, os limites de corpo e MIME e o acesso autenticado ao par quando houver excesso persistente. Separar confirmação do relatório, aceite de envio, entrega e leitura.
5. Se o tempo, a memória ou a CPU ultrapassarem o orçamento, medir escrita incremental e particionamento seguro sobre a mesma versão. Registrar a decisão antes de alterar a plataforma.
