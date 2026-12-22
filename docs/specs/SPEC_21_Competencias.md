# Primeiro mês do Rateio e datas de competência

**Stage:** 4<br>
**Depends on:** [Atribuição de transporte, uso por projeto e término da viagem](./SPEC_13_Transportes.md), [Prestação de contas, saldo e devolução externa](./SPEC_16_Prestacoes.md), [Registro de manutenção executada e de seu custo](./SPEC_19_Manutencoes.md)<br>
**Source:** [PRD F01](../PRD.md#f01) · [PRD F02](../PRD.md#f02) · [PRD F03](../PRD.md#f03) · [PRD § 7](../PRD.md#prd-7) · [RN04](../PRD.md#rn04), [RN08](../PRD.md#rn08), [RN11](../PRD.md#rn11), [RN13](../PRD.md#rn13) · TRD [§ 4.5](../TRD.md#sgi-4-5), [§ 5.6](../TRD.md#sgi-5-6), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.0](../TRD.md#sgi-8-0), [§ 8.3](../TRD.md#sgi-8-3), [§ 11.2](../TRD.md#sgi-11-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-18614) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-19384) · [Índice](./SPEC_INDEX.md#fluxo-21)

## 1. Business Rules

1. Exigir Registro Veicular e Financeiro para ativar Rateio. Usar somente as fontes disponíveis. Sem módulo ativo ou sem primeiro mês configurado, permitir registrar manutenção realizada em qualquer data válida até hoje, inclusive na vacância.
2. Antes da primeira prévia, exigir o primeiro mês aberto em `allocation_settings`, uma configuração por empresa. Havendo manutenção anterior ao mês escolhido, indicar intervalo, quantidade e custo total excluído. Permitir alterar a escolha ou aceitar a exclusão do cálculo.
3. Exigir aceite explícito e atualizado das fontes excluídas. Registrar mês, conjunto identificado, total, contagem, autor e horário. Conservar as manutenções anteriores no histórico, fora dos novos cálculos.
4. Depois de configurar, permitir novos lançamentos de serviços desde o primeiro dia do mês civil mais antigo ainda aberto. Aceitar um dia já coberto de mês parcialmente aberto e exigir as revisões pertinentes. Aplicar a regra de correção própria aos custos já contabilizados.
5. Usar mês civil por padrão e aceitar intervalo personalizado inclusivo com início até o fim. Operar no dia de São Paulo e determinar a competência da verba pela saída, do serviço pela execução e do combustível pelo abastecimento.
6. Para o lembrete de decisões, usar o fim do mês civil da saída em São Paulo. Um intervalo personalizado do Rateio ou a configuração do primeiro mês aberto não muda esse marco.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Somente o Gestor Geral com `allocation.manage` simula e confirma a configuração da própria empresa. A permissão de leitura de relatório não permite abrir a prévia de trabalho.
- Manter o direito de registrar serviços sob `service.write` no escopo atual. A configuração do Rateio não concede esse direito nem altera a unidade dos veículos.

## 3. Acceptance Criteria

- [ ] [**A60**](../PRD.md#a60) · Ativar apenas Rateio em empresa sem outros módulos ativa Registro Veicular e Financeiro. Sem Logística e Manutenção, a prévia não cria linhas fictícias dessas fontes.
- [ ] [**A50**](../PRD.md#a50) · Registrar serviço anterior a hoje com Rateio inativo e repetir com Rateio ativo ainda sem mês são permitidos. Antes da configuração, abrir a primeira prévia é impedido.
- [ ] [**A50**](../PRD.md#a50) · Com R$ 100 em janeiro e R$ 250 em fevereiro, escolher março mostra dois serviços, período anterior e R$ 350 excluídos. Sem aceite não há confirmação.
- [ ] [**A50**](../PRD.md#a50) · Alterar a escolha para fevereiro recalcula um serviço e R$ 100. Escolher janeiro, sem custo anterior, não exige aceite de exclusão.
- [ ] [**A50**](../PRD.md#a50) · Se uma despesa mudar antes do envio, a confirmação antiga é recusada mesmo quando a quantidade continua igual. O novo resumo exige novo aceite.
- [ ] [**A50**](../PRD.md#a50) · Confirmar março com o aceite correto conserva os dois registros históricos e o responsável pela decisão. Os R$ 350 não entram em novo cálculo.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Com janeiro integralmente coberto e fevereiro parcialmente aberto, um novo serviço em 31/01 é recusado e outro em 01/02 é aceito. Uma correção de custo de janeiro segue o fluxo de revisão.
- [ ] [**A51**](../PRD.md#a51) · Se 01/02 estiver coberto no mês parcialmente aberto, identificar todas as versões vigentes atingidas pelo novo serviço.
- [ ] [TRD § 8.3](../TRD.md#sgi-8-3) · Em fevereiro de 2028, o período padrão inclui o dia 29. Um único dia é um intervalo válido. Inverter as datas impede a prévia.
- [ ] [**A17**](../PRD.md#a17) · Uma viagem aprovada sem previsão não assume retorno na ida. A prévia que contém a partida exige data final, aceita a mesma conclusão da Logística e revalida as prévias afetadas.
- [ ] [TRD § 11.2](../TRD.md#sgi-11-2) · Com decisão de janeiro pendente e fechamento parcial até 15/01, não enviar o lembrete em 16/01. Iniciar às 08h de 01/02 em São Paulo se a decisão permanecer pendente.

## 4. Open Questions

None.
