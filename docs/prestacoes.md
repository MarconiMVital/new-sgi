# Prestação de contas de verba individual

Depois da decisão de aprovação ou ajuste, a verba fica disponível para prestação. O Financeiro informa o uso integral, parcial ou zero. Com R$ 100 autorizados e R$ 85 utilizados, a obrigação de prestar contas está cumprida e o saldo por devolver é R$ 15. Enquanto o campo de uso está vazio, a prestação segue pendente. A devolução ocorre fora do SGI. O Financeiro registra somente o total que já devolveu. [SPEC 16](./specs/SPEC_16_Prestacoes.md)

## Acesso e endpoints

O Admin da empresa concede `settlement.read:org` e `settlement.write:org` separadamente. Ambos dependem da seção Controle de Gastos de Logística do Financeiro. O setor, a participação na viagem e as permissões de avaliar verba ou consultar relatórios têm finalidades próprias. A entrada de consulta é `/workspace/settlements`. A escrita isolada usa `/workspace/settlements/new` e um seletor de referências elegíveis.

| Recurso sob `/api/v1` | Permissão | Resultado |
|---|---|---|
| GET `/settlements` | Leitura | Fila de verbas elegíveis da empresa, total e cursor. Filtros opcionais por estado, competência da saída e beneficiário/referência. |
| GET `/allowances/{id}/settlements` | Leitura | Decisão original, complementos, totais atuais e histórico por ordem de revisão, com autor e instante. |
| GET `/selectors/allowances?purpose=settlement` | Escrita | Referência, beneficiário, revisão e totais necessários. Permite pesquisar ou recuperar uma referência; a resposta omite o total geral e o histórico. |
| POST `/allowances/{id}/settlements` | Escrita | Declara, corrige ou registra devolução. Devolve apenas a referência e os totais do lançamento. Exige origem, contexto de sessão e `Idempotency-Key`. |

No POST, informar a última `revision` da verba e `used_cents`. Os valores monetários são strings de centavos inteiros. Por exemplo, `{"revision":2,"used_cents":"8500"}`. O campo opcional `returned_cents` representa o total acumulado até a revisão. Omiti-lo conserva o total anterior. A ausência de registro fica identificável no histórico. Usar a nota opcional `return_note` para contextualizar uma devolução registrada. [Contrato da API](../lib/settlements/contracts.ts)

## Revisão, saldo e retenção

O gateway privado `sgi.settlement_command` revalida a sessão, a empresa, o módulo e as concessões antes de atender leitura, escrita ou repetição. A gravação trava a mesma verba usada para autorizar complementos. Recalcula a cobertura a partir da decisão e dos complementos vigentes e confere que uso e devolução cabem no autorizado. Um excedente devolve `409 SUPPLEMENT_REQUIRED` com a diferença em `error.missing_cents`. Somente o avaliador com `allowance.decide` pode autorizar o valor adicional pelo fluxo da SPEC 15. É preciso confirmar o uso depois da autorização.

A revisão liga-se à anterior em `sgi.allowance_settlements`. O ponteiro vigente pertence à própria verba. Uma alteração registra, no mesmo commit, sua autoria, auditoria de uso e/ou devolução e a identidade do comando. Após um conflito, “Atualizar valores” relê a verba pelo seletor de escrita. Na devolução, a tela descarta o total e a observação do rascunho, anuncia a mudança e foca o acumulado vigente. O escritor pode então digitar uma correção deliberada. No uso, uma alteração concorrente do valor utilizado carrega o uso vigente. Quando só a cobertura muda, o valor digitado segue em edição e precisa passar novamente pela conferência e confirmação. [Regressão de interface](evidencias/prestacoes/regressao-integrada.md) Um comando repetido com a mesma chave e conteúdo recupera o recibo após nova autorização. Conteúdo divergente para a mesma chave retorna conflito. O terceiro campo do saldo é o acumulado já devolvido: `saldo = autorizado atual − utilizado − devolvido`.

A projeção privada `sgi.module_open_settlements` informa uma pendência até o registro do uso, inclusive quando o uso declarado é zero. `sgi.settlement_cost_sources` identifica verba, versão financeira do uso, dia da saída, projetos e valor utilizado. `sgi.settlement_usage_corrections` preserva a relação entre versões do uso alterado para os consumidores do Rateio. A devolução isolada mantém a versão financeira. A confirmação de relatórios sobrepostos, a distribuição de parcelas e os arquivos pertencem às SPECs 21–26.

A guarda da decisão, dos comprovantes vinculados, das revisões de uso e de devolução e da auditoria acompanha os prazos fiscais e contábeis aplicáveis. A exclusão de recibos técnicos ou o vencimento de logs de erro após 90 dias preserva a evidência financeira. A validação dos prazos específicos para dados reais segue o TRD § 4.8. A SPEC 16 não adiciona upload, transferência bancária ou comunicação operacional. A fila e as agendas de avisos já existentes continuam atendendo as decisões da 12 e da 15. [Retenção](./TRD.md#sgi-4-8) · [Avisos financeiros](verbas-avisos.md)

## Implantação e recuperação em Dev

Aplicar em ordem as migrations de histórico, comandos e compatibilidade após conferir o histórico do projeto pessoal `voiwimgnyneiakdcksot`. O aplicativo usa `X-SGI-Allowance-View: 2` para verbas e `X-SGI-Request-View: 4` na leitura dos pedidos. Leitores anteriores conservam suas categorias e recebem conflito se o detalhe contiver uma prestação que não conseguem representar. A fila antiga exclui os registros incompatíveis da contagem e da paginação. Um complemento via cliente antigo para uma verba já prestada termina sem efeito quando a resposta não é representável.

A recuperação preserva os lançamentos e seus recibos. Interromper novas operações da candidata, confirmar a última revisão e servir uma versão compatível com o leitor atual. Corrigir por migration incremental e PR. O registro de uso ou devolução dispensa deploy de Edge, cron, nova política de Storage, modelo de e-mail ou segredo. [Matriz de aceite e ensaio autenticado](evidencias/prestacoes/aceite.md)
