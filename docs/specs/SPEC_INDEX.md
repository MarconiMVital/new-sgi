# SGI v1 · Guia das especificações de desenvolvimento

**Revisão 0.4 · 13/12/2026 · Produto, engenharia e QA**

[Fluxos](#fluxos) · [Regras](#regras) · [Cenários por suíte](#cenarios) · [Análise do PRD](#produto) · [Lacunas de UX](#ux) · [Revisão técnica](#tecnica) · [19 decisões consolidadas](#decisoes)

As **30 especificações** reúnem **375 critérios de aceite**. Cada critério aponta para o cenário de produto ou para a subseção técnica que estabelece o resultado. As caixas indicam testes a executar pela equipe. As 19 questões de decisão foram respondidas. A [matriz de decisões](#decisoes) identifica o que depende de dados e medições futuras. Os 60 cenários do PRD e do TRD conservam a mesma numeração nas dez suítes.

| Para consultar | Referência |
| --- | --- |
| Escopo e decisões | [PRD](../PRD.md) · [13 rodadas](../TRD.md#sgi-17-2) · [Registro de arquitetura](../../architecture-decisions.md#sgi-04) · [Itens adiados](../TRD.md#sgi-17-3) |
| Fundação de 14/12/2026 | [Decisões atualizadas](../../architecture-decisions.md#fundacao-sgi) · [Etapas e pendências](../../implementation.md) · [Prova de relatórios](../relatorios.md) |
| Regras técnicas | [Entidades](../TRD.md#sgi-4) · [Operações](../TRD.md#sgi-5) · [Permissões](../TRD.md#sgi-6-2) · [Funcionalidades](../TRD.md#sgi-8) |
| Interface | [Biblioteca SGI](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-59) · [Design System](../TRD.md#sgi-18) · [Propriedades CSS](../TRD.md#sgi-18-10) · [Componentes](../TRD.md#sgi-18-11) |
| Percurso do protótipo | [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13037) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19569) · [Índice das 54 seções por formato](../TRD.md#sgi-16-3) |
| Validação | [Suítes e testes de contrato](../TRD.md#sgi-13-2) · [Critérios de liberação](../TRD.md#sgi-14-1) · [Decisões no TRD](../TRD.md#sgi-17-1) |

Para desenvolver um fluxo, abrir a especificação, verificar os pré-requisitos e conferir a matriz de permissões antes das ações. Para testar um cenário, localizar seu ID na [matriz de aceitação](#cenarios) e executar os critérios de todas as especificações indicadas, inclusive os de acesso negado. Por exemplo, [A27](../PRD.md#a27) reúne confirmação do endereço, composição da lista de envio e proteção dos relatórios.

<a name="fluxos"></a>

## Especificações por fluxo

As etapas de 0 a 6 são uma proposta de sequência baseada nos títulos do [plano de implementação](../../implementation.md). A numeração não representa avanço do desenvolvimento. A coluna de dependências indica quais contratos preparar primeiro. Para determinar quais módulos uma empresa deve ativar, usar a [matriz de produto](../PRD.md#prd-2). Assim, o Rateio pode operar sem Logística mesmo que sua implementação também precise ser testada com viagens.

Os cabeçalhos das especificações seguem o modelo SDD. As regras descrevem o comportamento, as permissões delimitam os atores, a lista de aceite orienta QA e a seção de questões em aberto registra `None.` quando o fluxo já tem todas as definições. Os números da última coluna apontam para a decisão correspondente nesta revisão. Há referências de desktop e celular em 27 arquivos. As especificações 01, 29 e 30 tratam de contratos e operação sem tela própria.

| ID | Etapa | Fluxo | Depende de | Critérios | Decisões de 0.4 |
| --- | --- | --- | --- | --- | --- |
| <a name="fluxo-01"></a>01 | 0 · Fundação | [Isolamento de empresas e integridade das operações](./SPEC_01_Isolamento.md) | Nenhuma | 13 | [03](#pendencia-privacy), [04](#pendencia-infra), [05](#pendencia-auth), [13](#pendencia-restore), [18](#pendencia-domain) |
| <a name="fluxo-02"></a>02 | 1 · Identidade e acesso | [Primeiro acesso, login e recuperação de senha](./SPEC_02_Autenticacao.md) | [01](./SPEC_01_Isolamento.md) | 13 | [04](#pendencia-infra), [05](#pendencia-auth) |
| <a name="fluxo-03"></a>03 | 2 · Cadastros e operações comuns | [Cadastro global, primeiro Admin e suspensão](./SPEC_03_Empresas.md) | [01](./SPEC_01_Isolamento.md), [02](./SPEC_02_Autenticacao.md) | 12 | [06](#pendencia-departments), [07](#pendencia-catalog), [15](#pendencia-storage) |
| <a name="fluxo-04"></a>04 | 2 · Cadastros e operações comuns | [Ativação de módulos e proteção das operações pendentes](./SPEC_04_Modulos.md) | [03](./SPEC_03_Empresas.md) | 8 | [06](#pendencia-departments), [07](#pendencia-catalog) |
| <a name="fluxo-05"></a>05 | 2 · Cadastros e operações comuns | [Unidades, setores e colaboradores](./SPEC_05_Colaboradores.md) | [04](./SPEC_04_Modulos.md) | 13 | [06](#pendencia-departments), [10](#pendencia-otp) |
| <a name="fluxo-06"></a>06 | 2 · Cadastros e operações comuns | [Contas de acesso e troca de e-mail de login](./SPEC_06_Contas.md) | [02](./SPEC_02_Autenticacao.md), [05](./SPEC_05_Colaboradores.md) | 8 | [10](#pendencia-otp) |
| <a name="fluxo-07"></a>07 | 2 · Cadastros e operações comuns | [Grupos, bloco do Admin e designação do Gestor Geral](./SPEC_07_Permissoes.md) | [06](./SPEC_06_Contas.md) | 15 | [06](#pendencia-departments) |
| <a name="fluxo-08"></a>08 | 2 · Cadastros e operações comuns | [Clientes, projetos, municípios e catálogos veiculares](./SPEC_08_Cadastros.md) | [07](./SPEC_07_Permissoes.md) | 10 | [07](#pendencia-catalog) |
| <a name="fluxo-09"></a>09 | 2 · Cadastros e operações comuns | [Anexos privados de materiais, veículos e manutenções](./SPEC_09_Arquivos.md) | [07](./SPEC_07_Permissoes.md) | 13 | [03](#pendencia-privacy), [08](#pendencia-media) |
| <a name="fluxo-10"></a>10 | 3 · Interface | [Navegação, formulários e estados acessíveis](./SPEC_10_Interface.md) | [02](./SPEC_02_Autenticacao.md), [07](./SPEC_07_Permissoes.md) | 19 | [08](#pendencia-media), [09](#pendencia-design), [14](#pendencia-expiry), [15](#pendencia-storage) |
| <a name="fluxo-11"></a>11 | 4 · Fluxos de negócio | [Cadastro, transferência e documentos de veículos](./SPEC_11_Frota.md) | [08](./SPEC_08_Cadastros.md), [09](./SPEC_09_Arquivos.md), [10](./SPEC_10_Interface.md) | 12 | [07](#pendencia-catalog), [08](#pendencia-media) |
| <a name="fluxo-12"></a>12 | 4 · Fluxos de negócio | [Solicitação, correção e decisão da matriz](./SPEC_12_Solicitacoes.md) | [11](./SPEC_11_Frota.md) | 15 | [07](#pendencia-catalog), [08](#pendencia-media) |
| <a name="fluxo-13"></a>13 | 4 · Fluxos de negócio | [Atribuição de transporte, uso por projeto e término da viagem](./SPEC_13_Transportes.md) | [12](./SPEC_12_Solicitacoes.md) | 11 | [07](#pendencia-catalog) |
| <a name="fluxo-14"></a>14 | 4 · Fluxos de negócio | [Envio de materiais, protocolo e recebimento](./SPEC_14_Protocolos.md) | [12](./SPEC_12_Solicitacoes.md) | 10 | [08](#pendencia-media) |
| <a name="fluxo-15"></a>15 | 4 · Fluxos de negócio | [Decisão financeira por beneficiário e complemento](./SPEC_15_Verbas.md) | [12](./SPEC_12_Solicitacoes.md) | 10 | [16](#pendencia-time) |
| <a name="fluxo-16"></a>16 | 4 · Fluxos de negócio | [Prestação de contas, saldo e devolução externa](./SPEC_16_Prestacoes.md) | [15](./SPEC_15_Verbas.md) | 11 | [03](#pendencia-privacy), [16](#pendencia-time) |
| <a name="fluxo-17"></a>17 | 4 · Fluxos de negócio | [Leitura manual e correção do hodômetro](./SPEC_17_Hodometro.md) | [11](./SPEC_11_Frota.md) | 9 | [03](#pendencia-privacy) |
| <a name="fluxo-18"></a>18 | 4 · Fluxos de negócio | [Ciclo preventivo e alertas por serviço](./SPEC_18_Planos.md) | [17](./SPEC_17_Hodometro.md) | 11 | [03](#pendencia-privacy) |
| <a name="fluxo-19"></a>19 | 4 · Fluxos de negócio | [Registro de manutenção executada e de seu custo](./SPEC_19_Manutencoes.md) | [18](./SPEC_18_Planos.md) | 12 | [03](#pendencia-privacy), [08](#pendencia-media) |
| <a name="fluxo-20"></a>20 | 4 · Fluxos de negócio | [Exclusão lógica e consulta à auditoria da frota](./SPEC_20_Exclusoes_Auditoria.md) | [13](./SPEC_13_Transportes.md), [19](./SPEC_19_Manutencoes.md) | 11 | [03](#pendencia-privacy) |
| <a name="fluxo-21"></a>21 | 4 · Fluxos de negócio | [Primeiro mês do Rateio e datas de competência](./SPEC_21_Competencias.md) | [13](./SPEC_13_Transportes.md), [16](./SPEC_16_Prestacoes.md), [19](./SPEC_19_Manutencoes.md) | 11 | [16](#pendencia-time) |
| <a name="fluxo-22"></a>22 | 4 · Fluxos de negócio | [Importação e conciliação de abastecimentos](./SPEC_22_Combustivel.md) | [13](./SPEC_13_Transportes.md), [21](./SPEC_21_Competencias.md) | 13 | [01](#pendencia-csv), [03](#pendencia-privacy) |
| <a name="fluxo-23"></a>23 | 4 · Fluxos de negócio | [Prévia, distribuição por projeto e confirmação do Rateio](./SPEC_23_Rateio.md) | [22](./SPEC_22_Combustivel.md) | 17 | [03](#pendencia-privacy) |
| <a name="fluxo-24"></a>24 | 4 · Fluxos de negócio | [Revisão de relatórios sobrepostos e preservação das versões](./SPEC_24_Revisoes.md) | [20](./SPEC_20_Exclusoes_Auditoria.md), [23](./SPEC_23_Rateio.md) | 10 | [03](#pendencia-privacy), [14](#pendencia-expiry) |
| <a name="fluxo-25"></a>25 | 4 · Fluxos de negócio | [Confirmação do endereço corporativo do Financeiro](./SPEC_25_Destino_Corporativo.md) | [06](./SPEC_06_Contas.md), [10](./SPEC_10_Interface.md) | 10 | [10](#pendencia-otp), [14](#pendencia-expiry) |
| <a name="fluxo-26"></a>26 | 4 · Fluxos de negócio | [Consulta, exportação e entrega protegida do par de relatórios](./SPEC_26_Entregas.md) | [24](./SPEC_24_Revisoes.md), [25](./SPEC_25_Destino_Corporativo.md) | 17 | [03](#pendencia-privacy), [10](#pendencia-otp), [11](#pendencia-transport), [12](#pendencia-mail), [14](#pendencia-expiry) |
| <a name="fluxo-27"></a>27 | 4 · Fluxos de negócio | [Central de notificações, lembretes e novas tentativas](./SPEC_27_Notificacoes.md) | [07](./SPEC_07_Permissoes.md), [14](./SPEC_14_Protocolos.md), [15](./SPEC_15_Verbas.md), [20](./SPEC_20_Exclusoes_Auditoria.md), [26](./SPEC_26_Entregas.md) | 17 | [04](#pendencia-infra), [11](#pendencia-transport), [12](#pendencia-mail), [15](#pendencia-storage), [16](#pendencia-time), [18](#pendencia-domain) |
| <a name="fluxo-28"></a>28 | 5 · Homologação e recuperação | [Migração integral da AGF e retomada das operações do Bubble](./SPEC_28_Migracao.md) | [26](./SPEC_26_Entregas.md), [27](./SPEC_27_Notificacoes.md) | 14 | [02](#pendencia-legacy), [03](#pendencia-privacy), [06](#pendencia-departments), [07](#pendencia-catalog), [19](#pendencia-launch) |
| <a name="fluxo-29"></a>29 | 5 · Homologação e recuperação | [Carga, continuidade e restauração de banco e arquivos](./SPEC_29_Operacao.md) | [26](./SPEC_26_Entregas.md), [27](./SPEC_27_Notificacoes.md) | 16 | [03](#pendencia-privacy), [04](#pendencia-infra), [13](#pendencia-restore), [17](#pendencia-telemetry), [18](#pendencia-domain) |
| <a name="fluxo-30"></a>30 | 6 · Entrada em produção | [Homologação, entrada em produção e reversão](./SPEC_30_Transicao.md) | [28](./SPEC_28_Migracao.md), [29](./SPEC_29_Operacao.md) | 14 | [02](#pendencia-legacy), [04](#pendencia-infra), [12](#pendencia-mail), [13](#pendencia-restore), [18](#pendencia-domain), [19](#pendencia-launch) |

<a name="regras"></a>

## Regras de negócio e fluxos que as aplicam

| Regra | Assunto | Especificações |
| --- | --- | --- |
| [RN01](../PRD.md#rn01) | Colaborador, usuário e conta opcional | [02](./SPEC_02_Autenticacao.md), [03](./SPEC_03_Empresas.md), [05](./SPEC_05_Colaboradores.md), [06](./SPEC_06_Contas.md), [07](./SPEC_07_Permissoes.md), [12](./SPEC_12_Solicitacoes.md), [25](./SPEC_25_Destino_Corporativo.md), [28](./SPEC_28_Migracao.md) |
| [RN02](../PRD.md#rn02) | Pedido, autoria e acesso das partes ao envio | [09](./SPEC_09_Arquivos.md), [12](./SPEC_12_Solicitacoes.md), [14](./SPEC_14_Protocolos.md) |
| [RN03](../PRD.md#rn03) | Decisão da matriz e reenvio | [12](./SPEC_12_Solicitacoes.md), [13](./SPEC_13_Transportes.md), [14](./SPEC_14_Protocolos.md), [15](./SPEC_15_Verbas.md), [27](./SPEC_27_Notificacoes.md) |
| [RN04](../PRD.md#rn04) | Decisão financeira, uso efetivo e devolução externa | [12](./SPEC_12_Solicitacoes.md), [15](./SPEC_15_Verbas.md), [16](./SPEC_16_Prestacoes.md), [21](./SPEC_21_Competencias.md), [23](./SPEC_23_Rateio.md), [24](./SPEC_24_Revisoes.md), [27](./SPEC_27_Notificacoes.md) |
| [RN05](../PRD.md#rn05) | Alcance local e poderes do Gestor Geral | [05](./SPEC_05_Colaboradores.md), [07](./SPEC_07_Permissoes.md), [08](./SPEC_08_Cadastros.md), [09](./SPEC_09_Arquivos.md), [11](./SPEC_11_Frota.md), [12](./SPEC_12_Solicitacoes.md), [13](./SPEC_13_Transportes.md), [17](./SPEC_17_Hodometro.md), [18](./SPEC_18_Planos.md), [19](./SPEC_19_Manutencoes.md), [20](./SPEC_20_Exclusoes_Auditoria.md) |
| [RN06](../PRD.md#rn06) | Ciclo preventivo por tempo e quilometragem | [17](./SPEC_17_Hodometro.md), [18](./SPEC_18_Planos.md), [19](./SPEC_19_Manutencoes.md), [28](./SPEC_28_Migracao.md) |
| [RN07](../PRD.md#rn07) | Hodômetro manual independente dos km por projeto | [13](./SPEC_13_Transportes.md), [17](./SPEC_17_Hodometro.md), [18](./SPEC_18_Planos.md), [19](./SPEC_19_Manutencoes.md), [22](./SPEC_22_Combustivel.md), [23](./SPEC_23_Rateio.md) |
| [RN08](../PRD.md#rn08) | Competência, fechamento e versões dos relatórios | [13](./SPEC_13_Transportes.md), [16](./SPEC_16_Prestacoes.md), [19](./SPEC_19_Manutencoes.md), [21](./SPEC_21_Competencias.md), [22](./SPEC_22_Combustivel.md), [23](./SPEC_23_Rateio.md), [24](./SPEC_24_Revisoes.md), [26](./SPEC_26_Entregas.md), [29](./SPEC_29_Operacao.md) |
| [RN09](../PRD.md#rn09) | Rastreabilidade do legado | [24](./SPEC_24_Revisoes.md), [26](./SPEC_26_Entregas.md), [28](./SPEC_28_Migracao.md), [29](./SPEC_29_Operacao.md), [30](./SPEC_30_Transicao.md) |
| [RN10](../PRD.md#rn10) | Avisos de alteração, exclusão e vencimento | [07](./SPEC_07_Permissoes.md), [11](./SPEC_11_Frota.md), [18](./SPEC_18_Planos.md), [19](./SPEC_19_Manutencoes.md), [20](./SPEC_20_Exclusoes_Auditoria.md), [27](./SPEC_27_Notificacoes.md) |
| [RN11](../PRD.md#rn11) | Isolamento por empresa | [01](./SPEC_01_Isolamento.md), [02](./SPEC_02_Autenticacao.md), [03](./SPEC_03_Empresas.md), [04](./SPEC_04_Modulos.md), [05](./SPEC_05_Colaboradores.md), [06](./SPEC_06_Contas.md), [07](./SPEC_07_Permissoes.md), [08](./SPEC_08_Cadastros.md), [09](./SPEC_09_Arquivos.md), [10](./SPEC_10_Interface.md), [11](./SPEC_11_Frota.md), [12](./SPEC_12_Solicitacoes.md), [13](./SPEC_13_Transportes.md), [14](./SPEC_14_Protocolos.md), [15](./SPEC_15_Verbas.md), [16](./SPEC_16_Prestacoes.md), [20](./SPEC_20_Exclusoes_Auditoria.md), [21](./SPEC_21_Competencias.md), [22](./SPEC_22_Combustivel.md), [23](./SPEC_23_Rateio.md), [24](./SPEC_24_Revisoes.md), [25](./SPEC_25_Destino_Corporativo.md), [26](./SPEC_26_Entregas.md), [27](./SPEC_27_Notificacoes.md), [28](./SPEC_28_Migracao.md), [29](./SPEC_29_Operacao.md), [30](./SPEC_30_Transicao.md) |
| [RN12](../PRD.md#rn12) | Administração global e suspensão | [01](./SPEC_01_Isolamento.md), [02](./SPEC_02_Autenticacao.md), [03](./SPEC_03_Empresas.md), [04](./SPEC_04_Modulos.md), [10](./SPEC_10_Interface.md), [27](./SPEC_27_Notificacoes.md), [29](./SPEC_29_Operacao.md), [30](./SPEC_30_Transicao.md) |
| [RN13](../PRD.md#rn13) | Ativação e desativação dos módulos | [04](./SPEC_04_Modulos.md), [21](./SPEC_21_Competencias.md), [23](./SPEC_23_Rateio.md) |
| [RN14](../PRD.md#rn14) | Auditoria e exclusões lógicas | [11](./SPEC_11_Frota.md), [17](./SPEC_17_Hodometro.md), [18](./SPEC_18_Planos.md), [19](./SPEC_19_Manutencoes.md), [20](./SPEC_20_Exclusoes_Auditoria.md) |

<a name="cenarios"></a>

## Matriz de aceitação por suíte

Os links de produto e de contrato abrem a linha do cenário em cada documento. Os números da última coluna abrem as respectivas especificações. Os testes adicionais, identificados pela seção do TRD nas listas, cobrem casos como concorrência, falha de envio e reservas de arquivos.

### 1. Solicitações, transporte e materiais

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A01](../PRD.md#a01) | Logística aprovada e verba pendente | [A01](../TRD.md#a01) | [12](./SPEC_12_Solicitacoes.md), [15](./SPEC_15_Verbas.md) |
| [A02](../PRD.md#a02) | Geração do protocolo na aprovação | [A02](../TRD.md#a02) | [12](./SPEC_12_Solicitacoes.md), [14](./SPEC_14_Protocolos.md) |
| [A03](../PRD.md#a03) | Solicitante, passageiro, remetente e destinatário | [A03](../TRD.md#a03) | [09](./SPEC_09_Arquivos.md), [12](./SPEC_12_Solicitacoes.md), [14](./SPEC_14_Protocolos.md) |
| [A40](../PRD.md#a40) | Autoria e protocolo | [A40](../TRD.md#a40) | [12](./SPEC_12_Solicitacoes.md), [14](./SPEC_14_Protocolos.md), [27](./SPEC_27_Notificacoes.md) |
| [A41](../PRD.md#a41) | Veículos por etapa | [A41](../TRD.md#a41) | [13](./SPEC_13_Transportes.md) |
| [A42](../PRD.md#a42) | Fim da viagem | [A42](../TRD.md#a42) | [13](./SPEC_13_Transportes.md) |

### 2. Escopo por unidade, auditoria e exclusões

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A04](../PRD.md#a04) | Consulta e manutenção entre filiais da mesma empresa | [A04](../TRD.md#a04) | [11](./SPEC_11_Frota.md), [12](./SPEC_12_Solicitacoes.md), [19](./SPEC_19_Manutencoes.md) |
| [A09](../PRD.md#a09) | Alteração veicular pelo gerente local | [A09](../TRD.md#a09) | [18](./SPEC_18_Planos.md), [19](./SPEC_19_Manutencoes.md), [27](./SPEC_27_Notificacoes.md) |
| [A47](../PRD.md#a47) | Trilha de alterações | [A47](../TRD.md#a47) | [11](./SPEC_11_Frota.md), [19](./SPEC_19_Manutencoes.md), [20](./SPEC_20_Exclusoes_Auditoria.md) |
| [A48](../PRD.md#a48) | Exclusão delegada | [A48](../TRD.md#a48) | [20](./SPEC_20_Exclusoes_Auditoria.md), [27](./SPEC_27_Notificacoes.md) |
| [A49](../PRD.md#a49) | Veículo atribuído | [A49](../TRD.md#a49) | [11](./SPEC_11_Frota.md), [13](./SPEC_13_Transportes.md), [20](./SPEC_20_Exclusoes_Auditoria.md), [22](./SPEC_22_Combustivel.md) |

### 3. Contas, grupos, vacância e catálogos

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A05](../PRD.md#a05) | Conta opcional e única por colaborador | [A05](../TRD.md#a05) | [05](./SPEC_05_Colaboradores.md), [06](./SPEC_06_Contas.md) |
| [A06](../PRD.md#a06) | Conta com dois grupos | [A06](../TRD.md#a06) | [07](./SPEC_07_Permissoes.md), [15](./SPEC_15_Verbas.md) |
| [A07](../PRD.md#a07) | Concessão e revogação de acesso | [A07](../TRD.md#a07) | [07](./SPEC_07_Permissoes.md) |
| [A08](../PRD.md#a08) | Configuração de um grupo | [A08](../TRD.md#a08) | [07](./SPEC_07_Permissoes.md) |
| [A35](../PRD.md#a35) | RH e Admin | [A35](../TRD.md#a35) | [04](./SPEC_04_Modulos.md), [05](./SPEC_05_Colaboradores.md), [06](./SPEC_06_Contas.md) |
| [A36](../PRD.md#a36) | Administração protegida | [A36](../TRD.md#a36) | [07](./SPEC_07_Permissoes.md) |
| [A37](../PRD.md#a37) | Vacância | [A37](../TRD.md#a37) | [07](./SPEC_07_Permissoes.md), [20](./SPEC_20_Exclusoes_Auditoria.md), [27](./SPEC_27_Notificacoes.md) |
| [A38](../PRD.md#a38) | Classificação de projetos | [A38](../TRD.md#a38) | [08](./SPEC_08_Cadastros.md), [11](./SPEC_11_Frota.md) |
| [A39](../PRD.md#a39) | Localidades e catálogos | [A39](../TRD.md#a39) | [08](./SPEC_08_Cadastros.md), [11](./SPEC_11_Frota.md), [13](./SPEC_13_Transportes.md) |

### 4. Ciclos preventivos, corretivas e hodômetro

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A10](../PRD.md#a10) | Reinício de um serviço preventivo | [A10](../TRD.md#a10) | [18](./SPEC_18_Planos.md) |
| [A11](../PRD.md#a11) | Preventiva por km, data e configuração | [A11](../TRD.md#a11) | [17](./SPEC_17_Hodometro.md), [18](./SPEC_18_Planos.md), [27](./SPEC_27_Notificacoes.md) |
| [A45](../PRD.md#a45) | Referência e correção | [A45](../TRD.md#a45) | [17](./SPEC_17_Hodometro.md), [18](./SPEC_18_Planos.md) |
| [A46](../PRD.md#a46) | Corretiva sem km | [A46](../TRD.md#a46) | [19](./SPEC_19_Manutencoes.md) |

### 5. Abastecimentos, duplicidades e distribuição

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A12](../PRD.md#a12) | Abastecimento sem projeto | [A12](../TRD.md#a12) | [23](./SPEC_23_Rateio.md) |
| [A13](../PRD.md#a13) | Placa desconhecida no CSV | [A13](../TRD.md#a13) | [22](./SPEC_22_Combustivel.md) |
| [A14](../PRD.md#a14) | Reimportação do mesmo CSV | [A14](../TRD.md#a14) | [22](./SPEC_22_Combustivel.md) |
| [A15](../PRD.md#a15) | Possível duplicidade entre arquivos | [A15](../TRD.md#a15) | [22](./SPEC_22_Combustivel.md) |
| [A52](../PRD.md#a52) | Pesos e centavos | [A52](../TRD.md#a52) | [23](./SPEC_23_Rateio.md) |

### 6. Prestação, fechamento e revisões

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A16](../PRD.md#a16) | Competência e relatórios | [A16](../TRD.md#a16) | [16](./SPEC_16_Prestacoes.md), [23](./SPEC_23_Rateio.md), [24](./SPEC_24_Revisoes.md), [26](./SPEC_26_Entregas.md) |
| [A17](../PRD.md#a17) | Fechamento entre meses | [A17](../TRD.md#a17) | [13](./SPEC_13_Transportes.md), [15](./SPEC_15_Verbas.md), [21](./SPEC_21_Competencias.md), [23](./SPEC_23_Rateio.md) |
| [A18](../PRD.md#a18) | Relatórios parciais e sobrepostos | [A18](../TRD.md#a18) | [23](./SPEC_23_Rateio.md), [24](./SPEC_24_Revisoes.md) |
| [A19](../PRD.md#a19) | Verba retroativa | [A19](../TRD.md#a19) | [24](./SPEC_24_Revisoes.md) |
| [A20](../PRD.md#a20) | Distribuição por projeto | [A20](../TRD.md#a20) | [23](./SPEC_23_Rateio.md) |
| [A43](../PRD.md#a43) | Prestação por beneficiário | [A43](../TRD.md#a43) | [15](./SPEC_15_Verbas.md), [16](./SPEC_16_Prestacoes.md) |
| [A44](../PRD.md#a44) | Complemento e correção | [A44](../TRD.md#a44) | [15](./SPEC_15_Verbas.md), [16](./SPEC_16_Prestacoes.md), [24](./SPEC_24_Revisoes.md) |
| [A50](../PRD.md#a50) | Primeiro mês | [A50](../TRD.md#a50) | [21](./SPEC_21_Competencias.md) |
| [A51](../PRD.md#a51) | Revisão sobreposta | [A51](../TRD.md#a51) | [19](./SPEC_19_Manutencoes.md), [20](./SPEC_20_Exclusoes_Auditoria.md), [21](./SPEC_21_Competencias.md), [24](./SPEC_24_Revisoes.md) |

### 7. Migração, vínculo original e transição

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A21](../PRD.md#a21) | Retomada de pedido migrado | [A21](../TRD.md#a21) | [12](./SPEC_12_Solicitacoes.md), [28](./SPEC_28_Migracao.md) |
| [A22](../PRD.md#a22) | Migração de registros e anexos para uma empresa | [A22](../TRD.md#a22) | [09](./SPEC_09_Arquivos.md), [28](./SPEC_28_Migracao.md), [30](./SPEC_30_Transicao.md) |
| [A23](../PRD.md#a23) | Consulta a um rateio fechado no legado | [A23](../TRD.md#a23) | [24](./SPEC_24_Revisoes.md), [26](./SPEC_26_Entregas.md), [28](./SPEC_28_Migracao.md) |
| [A57](../PRD.md#a57) | Acervo aberto | [A57](../TRD.md#a57) | [28](./SPEC_28_Migracao.md) |
| [A59](../PRD.md#a59) | Transição | [A59](../TRD.md#a59) | [28](./SPEC_28_Migracao.md), [30](./SPEC_30_Transicao.md) |

### 8. Isolamento, arquivos e comunicação

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A24](../PRD.md#a24) | Empresa com matriz e duas filiais | [A24](../TRD.md#a24) | [01](./SPEC_01_Isolamento.md), [03](./SPEC_03_Empresas.md), [05](./SPEC_05_Colaboradores.md) |
| [A25](../PRD.md#a25) | Conta e grupos em empresas distintas | [A25](../TRD.md#a25) | [01](./SPEC_01_Isolamento.md), [05](./SPEC_05_Colaboradores.md), [06](./SPEC_06_Contas.md), [07](./SPEC_07_Permissoes.md) |
| [A26](../PRD.md#a26) | Operação e arquivos entre empresas | [A26](../TRD.md#a26) | [01](./SPEC_01_Isolamento.md), [09](./SPEC_09_Arquivos.md), [11](./SPEC_11_Frota.md), [12](./SPEC_12_Solicitacoes.md), [14](./SPEC_14_Protocolos.md), [26](./SPEC_26_Entregas.md), [29](./SPEC_29_Operacao.md) |
| [A27](../PRD.md#a27) | Relatórios e destinatários | [A27](../TRD.md#a27) | [05](./SPEC_05_Colaboradores.md), [06](./SPEC_06_Contas.md), [25](./SPEC_25_Destino_Corporativo.md), [26](./SPEC_26_Entregas.md), [27](./SPEC_27_Notificacoes.md) |
| [A53](../PRD.md#a53) | Entrega excepcional | [A53](../TRD.md#a53) | [24](./SPEC_24_Revisoes.md), [25](./SPEC_25_Destino_Corporativo.md), [26](./SPEC_26_Entregas.md) |
| [A54](../PRD.md#a54) | Limites e privacidade | [A54](../TRD.md#a54) | [03](./SPEC_03_Empresas.md), [09](./SPEC_09_Arquivos.md), [11](./SPEC_11_Frota.md), [12](./SPEC_12_Solicitacoes.md), [14](./SPEC_14_Protocolos.md), [19](./SPEC_19_Manutencoes.md) |

### 9. Empresa, autenticação, capacidade e recuperação

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A28](../PRD.md#a28) | Limites do superadministrador | [A28](../TRD.md#a28) | [03](./SPEC_03_Empresas.md) |
| [A29](../PRD.md#a29) | Suspensão com sessões ativas | [A29](../TRD.md#a29) | [01](./SPEC_01_Isolamento.md), [03](./SPEC_03_Empresas.md), [10](./SPEC_10_Interface.md), [29](./SPEC_29_Operacao.md) |
| [A30](../PRD.md#a30) | Reativação | [A30](../TRD.md#a30) | [03](./SPEC_03_Empresas.md), [29](./SPEC_29_Operacao.md) |
| [A55](../PRD.md#a55) | Senha e OTP | [A55](../TRD.md#a55) | [02](./SPEC_02_Autenticacao.md) |
| [A56](../PRD.md#a56) | Alcance da revogação | [A56](../TRD.md#a56) | [02](./SPEC_02_Autenticacao.md), [06](./SPEC_06_Contas.md) |
| [A58](../PRD.md#a58) | Operação | [A58](../TRD.md#a58) | [29](./SPEC_29_Operacao.md), [30](./SPEC_30_Transicao.md) |

### 10. Independência, ativação e desativação dos módulos

| PRD | Cenário | TRD | Especificações |
| --- | --- | --- | --- |
| [A31](../PRD.md#a31) | Módulos de nível 1 isolados | [A31](../TRD.md#a31) | [04](./SPEC_04_Modulos.md), [11](./SPEC_11_Frota.md) |
| [A32](../PRD.md#a32) | Manutenção Veicular | [A32](../TRD.md#a32) | [04](./SPEC_04_Modulos.md), [19](./SPEC_19_Manutencoes.md) |
| [A33](../PRD.md#a33) | Gestão de Solicitações de Logística | [A33](../TRD.md#a33) | [04](./SPEC_04_Modulos.md) |
| [A34](../PRD.md#a34) | Uso das seções habilitadas com Logística | [A34](../TRD.md#a34) | [04](./SPEC_04_Modulos.md), [12](./SPEC_12_Solicitacoes.md), [15](./SPEC_15_Verbas.md) |
| [A60](../PRD.md#a60) | Ativação do Rateio | [A60](../TRD.md#a60) | [04](./SPEC_04_Modulos.md), [21](./SPEC_21_Competencias.md) |

<a name="produto"></a>

## Análise do PRD do SGI

### 1. Objetivo do produto

Substituir o aplicativo da AGF no Bubble e retomar as operações abertas no primeiro dia. Cada empresa precisa controlar quem pode agir em cada unidade, preservar o histórico da frota e demonstrar de onde veio cada centavo atribuído a um projeto.

### 2. Lacunas e ambiguidades resolvidas

| Prioridade | Origem | Risco anterior | Correção na revisão 0.3 |
| --- | --- | --- | --- |
| Crítica | [F03](../PRD.md#f03), [A27](../PRD.md#a27) | Usar apenas o setor como lista de envio poderia expor relatórios a quem não tem acesso. | Exigir vínculo e conta habilitada e verificada na mesma empresa, com destino corporativo verificado. Reavaliar antes de cada entrega. |
| Crítica | [F01](../PRD.md#f01), [F03](../PRD.md#f03), [RN04](../PRD.md#rn04) | Confundir o valor autorizado com a despesa distorceria o custo e uma devolução poderia ser descontada duas vezes. | Registrar o uso por pessoa, exigir cobertura do excedente e usar só a prestação vigente no cálculo. |
| Alta | [F04](../PRD.md#f04), [F06](../PRD.md#f06) | A criação de contas pelo RH ou a dependência do RH para cadastrar pessoas restringiria o Admin. | Separar pessoa, identidade e conta. Preservar o cadastro pelo Admin sem RH, o último Admin e o risco controlado de vacância. |
| Alta | [F02](../PRD.md#f02), [RN06](../PRD.md#rn06), [RN14](../PRD.md#rn14) | Misturar as leituras e os planos afetaria outros serviços e ocultaria o efeito de exclusões. | Exigir base por serviço, 30 dias por mês, trilha completa e aviso em exclusão por terceiro. |
| Alta | [F03](../PRD.md#f03), [F05](../PRD.md#f05) | Um ajuste retrospectivo poderia apagar o fechamento original ou esquecer um período sobreposto. | Preservar versões, revisar cada relatório atingido e manter fechamentos históricos do Bubble em leitura. |
| Média | [Cadastros](../PRD.md#prd-2), [A38](../PRD.md#a38), [A39](../PRD.md#a39) | Códigos repetidos e municípios homônimos poderiam vincular o registro incorreto. | Mostrar cliente ou Interno junto do código e nome, usar o ID do projeto e consultar município com UF pelo catálogo local. |

### 3. Implicações técnicas

| Área | Exigência verificável |
| --- | --- |
| Dados | Conservar a identidade local, a vigência do veículo, o histórico das prestações e a versão exata das fontes. Ver [modelo](../TRD.md#sgi-4). |
| Operações e integrações | Repetir a mesma ação sem criar novos efeitos e revalidar o destinatário no envio. Ver [contrato comum](../TRD.md#sgi-5-1) e [entrega](../TRD.md#sgi-11-2). |
| Experiência | Exibir autoria, competência e estados de logística, verba, uso e devolução separadamente. Ver [interação](../TRD.md#sgi-16-2). |
| Arquitetura | Preservar a autoridade de cada empresa na execução em segundo plano, inclusive após suspensão. Ver [limites](../TRD.md#sgi-2-1). |
| Segurança | Aplicar o escopo próprio a cada ação e abertura de arquivo. Ver [acesso efetivo](../TRD.md#sgi-6-4) e [arquivos](../TRD.md#sgi-12-2). |

### 4. Priorização

Os seis fluxos F01–F06 são obrigatórios na v1. Preparar permissões, vínculo e isolamento antes de registrar custos. A interface e as integrações podem avançar usando dados sintéticos até a chegada do CSV real e a fase futura de migração. A migração requer dois ensaios integrais e uma reversão cronometrada antes da virada. O [recorte da v1](../PRD.md#prd-9) exclui, entre outros, a aprovação antecipada da corretiva e a atualização automática do hodômetro.

### 5. Dependências funcionais

| Ativação | Exigência | Caso de controle |
| --- | --- | --- |
| Registro Veicular, RH ou Financeiro | Cada módulo pode operar isolado. | [A31](../PRD.md#a31) |
| Manutenção | Registro Veicular. | [A32](../PRD.md#a32) |
| Logística | Registro Veicular, RH com Cadastro de Colaboradores e Financeiro com Controle de Gastos de Logística. A criação de uma pessoa pelo Admin sem RH não dispensa essa combinação. | [A33](../PRD.md#a33), [A34](../PRD.md#a34) |
| Rateio | Registro Veicular e Financeiro. A empresa que usa somente combustível pode fechar sem contratar Logística ou Manutenção. | [A60](../PRD.md#a60) |
| Desativação | Preservar pré-requisitos e meios de concluir pendências. A devolução externa não impede fechar. | [A43](../PRD.md#a43), [A60](../PRD.md#a60) |

### 6. Decisões complementares de produto

A revisão 0.4 mantém as 13 rodadas e incorpora as [19 respostas](#decisoes). O [PRD § 2](../PRD.md#prd-2) e o [TRD § 8.0](../TRD.md#sgi-8-0) fixam a carga inicial de setores e os catálogos independentes do veículo. O tamanho de um lote do IBGE não limita o catálogo. Os demais insumos têm marcos próprios.

<a name="ux"></a>

## Relatório de lacunas de UX e interface do SGI

### Resumo

A comparação das regras com a biblioteca de origem identificou **16 lacunas de interação** em 12 categorias, contando os subitens da última categoria separadamente. Três afetavam a realização segura da tarefa, sete tinham prioridade alta, cinco média e uma baixa. Os três casos bloqueantes eram a confirmação de risco, a distinção entre autorização e gasto e a revisão de períodos sobrepostos. A solução de cada caso está especificada. A homologação acontecerá na aplicação.

As prioridades abaixo descrevem o impacto antes da correção. As duas categorias fora da v1 ficam fora da contagem. As [regras de componente](../TRD.md#sgi-18-11) se aplicam em conjunto com o contrato indicado em cada item.

### 1. Movimento e animação · Média

A transição de menu e confirmação não tinha duração definida, inclusive na preferência por movimento reduzido. Usar 120 ms no controle, 180 ms em painéis e 0 ms com redução de movimento. Ver [§ 18.9](../TRD.md#sgi-18-9) e a especificação [10](./SPEC_10_Interface.md).

### 2. Carregamento de listas · Média

Uma busca poderia deslocar a linha que a pessoa estava lendo ou anunciar a espera repetidamente. Usar reserva estática após 300 ms, sem pulsação. Retirar na resposta, no erro ou na expiração. Ver [§ 18.9](../TRD.md#sgi-18-9) e as especificações [10](./SPEC_10_Interface.md), [27](./SPEC_27_Notificacoes.md).

### 3. Mensagens e notificações · Alta

Um sucesso temporário poderia ser confundido com entrega de e-mail ou ocultar uma pendência. Anunciar sucesso por 5 s com pausa e dispensa. Manter pendências e distinguir aceite da Brevo, falha e resultado desconhecido. Ver [§ 11.2](../TRD.md#sgi-11-2) e as especificações [10](./SPEC_10_Interface.md), [26](./SPEC_26_Entregas.md), [27](./SPEC_27_Notificacoes.md).

### 4. Diálogos, confirmações e painéis · Bloqueante

A exclusão e a omissão de km na corretiva exigem consequências e confirmações distintas. Um aceite implícito perderia a evidência de risco. Mostrar alvo e efeito. Na corretiva, explicar o efeito nas próximas previsões, oferecer retorno ao campo e exigir motivo e aceite desmarcado. Nas exclusões, exigir confirmação e justificativa. Ver [§ 8.2](../TRD.md#sgi-8-2) e as especificações [19](./SPEC_19_Manutencoes.md), [20](./SPEC_20_Exclusoes_Auditoria.md).

### 5. Entradas e formulários · Bloqueante

Um único estado de aprovação confundiria o que foi pedido, liberado e utilizado, gerando custo incorreto. Separar respostas condicionais, revisão, decisão por pessoa, uso, saldo e devolução. Manter dados na falha e exigir complemento quando o uso exceder o autorizado. Ver [§ 8.1](../TRD.md#sgi-8-1) e as especificações [12](./SPEC_12_Solicitacoes.md), [15](./SPEC_15_Verbas.md), [16](./SPEC_16_Prestacoes.md).

### 6. Busca e seleção · Alta

Um código repetido pode designar projetos diferentes e um nome pode se referir a dois municípios. Exibir código, nome e cliente ou Interno, manter o identificador selecionado e mostrar município com UF. Usar setas, Enter e Esc. Manter tipo de veículo e modalidade independentes e apresentar somente setores ativos para novas atribuições. Ver [§ 8.0](../TRD.md#sgi-8-0) e as especificações [08](./SPEC_08_Cadastros.md), [10](./SPEC_10_Interface.md), [11](./SPEC_11_Frota.md).

### 7. Tabelas e revisão · Bloqueante

Sem identificar fonte e versão, uma correção poderia ser confirmada no relatório errado ou ocultar outra revisão obrigatória. Manter a identidade no cartão móvel, expor valor anterior e atual e mostrar cada intervalo atingido, inclusive linhas incluídas e removidas. Ver [§ 8.3](../TRD.md#sgi-8-3) e as especificações [21](./SPEC_21_Competencias.md), [22](./SPEC_22_Combustivel.md), [23](./SPEC_23_Rateio.md), [24](./SPEC_24_Revisoes.md).

### 8. Arrastar e soltar · Fora da v1

Nenhum fluxo exige arrastar um arquivo ou uma linha. Manter a escolha por botão e teclado. Ver [§ 18.11](../TRD.md#sgi-18-11) e a especificação [09](./SPEC_09_Arquivos.md).

### 9. Navegação e acesso · Alta

Os dois tamanhos de referência deixavam a transição para tablet indefinida. Um painel fixo por perfil também perderia permissões acumuladas. Reorganizar a navegação a 768 e 1.200 px, preservar o contexto ao redimensionar e montar destinos pelos direitos efetivos. Ver [§ 16.2](../TRD.md#sgi-16-2) e as especificações [07](./SPEC_07_Permissoes.md), [10](./SPEC_10_Interface.md).

### 10. Gráficos e visualização de dados · Fora da v1

A conferência de custos exige parcelas e totais exatos. O escopo atual dispensa gráficos analíticos. Manter indicadores e tabelas com medidas e situações explícitas. Ver [§ 18.11](../TRD.md#sgi-18-11) e as especificações [23](./SPEC_23_Rateio.md), [26](./SPEC_26_Entregas.md).

### 11. Ordem de sobreposição · Média

Uma lista flutuante ou aviso poderia esconder o campo ativo da confirmação ou receber foco indevido. Ordenar conteúdo, cabeçalho, menu, fundo, diálogo, lista e aviso. Fechar menus externos e manter o foco no diálogo. Ver [§ 18.9](../TRD.md#sgi-18-9) e a especificação [10](./SPEC_10_Interface.md).

### 12. Demais estados de componentes

#### 12a. Estados vazios · Média

A mesma mensagem para lista vazia, filtro sem resultados e falha não indicaria como continuar. Oferecer respectivamente criação autorizada, limpeza de filtros ou nova tentativa. Ver [§ 18.11](../TRD.md#sgi-18-11) e a especificação [10](./SPEC_10_Interface.md).

#### 12b. Estados e rótulos · Alta

Uma única cor não identifica ao mesmo tempo vacância, autorização, prestação pendente ou valor ausente. Combinar texto, estado e identificação do responsável. Separar desconhecido, zero, reprovado e pendente. Ver [§ 16.2](../TRD.md#sgi-16-2) e as especificações [07](./SPEC_07_Permissoes.md), [15](./SPEC_15_Verbas.md), [16](./SPEC_16_Prestacoes.md), [17](./SPEC_17_Hodometro.md).

#### 12c. Seleção e envio de arquivo · Alta

Uma falha parcial em formulário novo poderia expor o rascunho ou causar envio duplicado. Exibir formatos e limite antes da escolha, indicar progresso, inspeção pendente, recusa e nova tentativa. Preservar o formulário na tentativa seguinte e liberar somente após associação. Ver [§ 12.2](../TRD.md#sgi-12-2) e as especificações [09](./SPEC_09_Arquivos.md), [22](./SPEC_22_Combustivel.md), [26](./SPEC_26_Entregas.md).

#### 12d. Foco, toque e teclado · Alta

O contorno decorativo em fundo branco e o texto branco no destaque verde têm contraste insuficiente para uso funcional. Aplicar `--sgi-cor-control` nos campos ativos e `--sgi-cor-ink` em `--sgi-cor-aqua`. Usar foco de 2 px e toque de 44 × 44 px. Testar ordem, primeiro erro e retorno ao controle de origem. Ver [§ 18.11](../TRD.md#sgi-18-11) e a especificação [10](./SPEC_10_Interface.md).

#### 12e. Avatar sem imagem · Baixa

Sem imagem, o cabeçalho poderia perder a referência da conta ou revelar um nome indevido. Usar iniciais do nome permitido ou ícone neutro com nome acessível. Ver [§ 18.11](../TRD.md#sgi-18-11) e a especificação [10](./SPEC_10_Interface.md).

#### 12f. Rolagem · Média

O fim do formulário e o controle focado poderiam ficar sob o cabeçalho ou fora de um painel no celular. Conter a rolagem do modal, tornar o último controle alcançável e recuperar posição e filtro ao voltar. Ver [§ 18.11](../TRD.md#sgi-18-11) e as especificações [10](./SPEC_10_Interface.md), [12](./SPEC_12_Solicitacoes.md).

#### 12g. Impressão e exportação · Alta

A quebra de página ou geração em horários diferentes poderia omitir valores ou misturar versões. Repetir os cabeçalhos no PDF, manter situação textual e gerar os dois formatos da mesma versão, conferindo cada centavo. Ver [§ 18.11](../TRD.md#sgi-18-11) e a especificação [26](./SPEC_26_Entregas.md).

### Decisões de interface e verificações na aplicação

1. [U1](#pendencia-design) · Usar a Biblioteca SGI 0.3 como referência web aprovada da v1. Conferir o tema e as fontes locais nos dois formatos.
2. [S5](#pendencia-otp) · O titular autenticado do Financeiro verifica o próprio destino com um OTP separado do login. Mostrar validade e reenvio.
3. [S3](#pendencia-expiry) · Informar a data de expiração do link de sete dias e o estado revogado ou expirado. Exibir a inspeção dos anexos e os níveis de armazenamento por texto, além da indicação visual.
4. [D2](#pendencia-catalog) · Oferecer setores ativos e seletores independentes de tipo e propriedade. A [§ 18.11](../TRD.md#sgi-18-11) complementa o comportamento das telas de referência.

### Grupos de propriedades incorporados à biblioteca

| Grupo | Exemplos gravados no Figma e em [§ 18.10](../TRD.md#sgi-18-10) |
| --- | --- |
| Larguras | `--sgi-tela-tablet` = `768px` e `--sgi-tela-desktop` = `1200px` |
| Foco e toque | `--sgi-controle-foco` = `2px` e `--sgi-controle-toque` = `44px` |
| Movimento | `--sgi-movimento-controle` = `120ms`, `--sgi-movimento-painel` = `180ms` e `--sgi-movimento-reduzido` = `0ms` |
| Camadas | `--sgi-camada-menu` = `20`, `--sgi-camada-dialogo` = `40`, `--sgi-camada-aviso` = `60` e `--sgi-opacidade-fundo` = `0.48` |

A revisão visual 0.3 aprovada, versão `2432533695920578196`, reúne a [biblioteca local](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=2-59), o [mapa de permissões](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=6-36620) e os dois formatos. A leitura registrou 67 variáveis do tema, oito estilos de texto, sete conjuntos com 28 variantes e 38 componentes avulsos. As 460 variáveis de demonstração ficam fora do tema.

**Alcance da conferência da revisão visual 0.3.** A inspeção estrutural alcançou 377 telas e sobreposições no desktop e 386 no celular. As 140 novas de cada formato têm retorno. Foram comparadas 511 interações criadas ou alteradas em cada formato e inspecionadas imagens de fluxos representativos. Em três controles antigos de “Enviar para revisão” por formato, o conector retornou ações sem suporte mesmo na consulta de detalhe. A conferência de filtros e edição de veículos também foi parcial. As interações originais desses controles foram preservadas. A [§ 16.3](../TRD.md#sgi-16-3) delimita a conferência. A reprodução interativa completa e os testes web continuam pendentes.

<a name="tecnica"></a>

## Revisão técnica do SGI

### 1. Arquitetura e infraestrutura

| Verificação | Referência | Prioridade | Resultado |
| --- | --- | --- | --- |
| Escopo de empresa em processo interativo ou fila | [§ 2.1](../TRD.md#sgi-2-1), [§ 3.3](../TRD.md#sgi-3-3) | Alta | O servidor deriva a empresa da sessão autorizada. Revalidar o contexto das tarefas e a revogação em cada instância. |
| Capacidade da Vercel, Supabase e rotinas assíncronas | [§ 3.1](../TRD.md#sgi-3-1), [§ 10](../TRD.md#sgi-10) | Alta | Durante o desenvolvimento, usar planos gratuitos elegíveis ou execução local. Medir filas, região, capacidade e recuperação com os planos pagos a partir do início dos testes com usuários reais. |
| Ambientes e entrada em produção | [§ 2.3](../TRD.md#sgi-2-3), [§ 14](../TRD.md#sgi-14) | Alta | Isolar credenciais e mensagens de teste. Somente Marconi Vital decide a promoção e a reversão. O plano de implementação permanece como modelo. |

### 2. Integridade dos dados

| Entidade e regra | Risco | Resolução no contrato |
| --- | --- | --- |
| [Setores e colaboradores](../TRD.md#sgi-4-2) · RN01 e RN11 | Alto. Sem setor de referência, o Admin ficaria impedido de cadastrar pessoas sem RH. | Selecionar referência protegida da empresa. O provisionamento D2 cria sete setores, preservando o Financeiro e a gestão exclusiva do Admin. |
| [Arquivos](../TRD.md#sgi-4-3) · RN02 e RN11 | Alto. Um anexo selecionado antes do cadastro poderia circular entre formulários ou empresas. | Vincular rascunho ao autor, finalidade, validade e empresa. Conferir a associação única ao gravar. |
| [Prestação](../TRD.md#sgi-4-4) · RN04 | Alto. Repetir a devolução ou alterar o uso poderia produzir saldo negativo. | Manter a revisão anterior e o total devolvido acumulado. Conferir cobertura e saldo juntos. |
| [Relatórios](../TRD.md#sgi-4-5) · RN08 | Alto. O mesmo custo pode afetar duas versões vigentes distintas. | Relacionar cada pendência ao relatório, à versão e à alteração da fonte. Conservar o histórico do Bubble. |
| [Entregas](../TRD.md#sgi-4-6) · RN11 | Alto. Uma caixa compartilhada poderia substituir indevidamente a autorização pessoal. | Agrupar o envio por endereço e preservar a elegibilidade e a autorização de download por conta, revisão e versão. |

### 3. Operações e regras de negócio

A revisão conferiu a unicidade das **121 combinações de método e rota** e as referências de permissão declaradas nas tabelas da [§ 5](../TRD.md#sgi-5). São contratos de desenvolvimento. A autorização real de cada operação será demonstrada por testes de integração.

| Contrato | Achado e prioridade | Tratamento |
| --- | --- | --- |
| [Conta e endereço corporativo](../TRD.md#sgi-5-2) | Alta. Confirmar o login não comprova controle do destino de relatórios. | O fluxo S5 exige consulta, solicitação, reenvio e confirmação da própria conta com finalidade separada. |
| [Verba e prestação](../TRD.md#sgi-5-4) | Alta. Escrever uma prestação não deveria abrir a fila completa. | Separar leitura e gravação, permitir referência mínima para escrever e testar os dois sentidos da negativa. |
| [Versões e acompanhamento](../TRD.md#sgi-5-6) | Alta. A falha do arquivo poderia ser confundida com falha de confirmação. | Acompanhar o par por versão com estados agregados e consultar arquivos apenas mediante autorização vigente. |
| [Transferência e exclusão](../TRD.md#sgi-5-5) | Alta. A situação de um veículo pode mudar enquanto o diálogo está aberto. | Revalidar revisão, filial, vínculos e permissão específica no momento da operação. |

### 4. Segurança e retenção

| Área | Risco | Ação |
| --- | --- | --- |
| [Identidade e sessões](../TRD.md#sgi-7-5) | Alto. Uma senha curta ou acesso indevido à caixa postal afeta a autenticação. | Manter a decisão de pelo menos oito caracteres com letra e número e código administrativo de seis dígitos por e-mail. A § 7.5 registra a divergência com a referência de segurança e o risco residual da decisão S2, sem bloqueio adicional por lista de senhas vazadas. |
| [Direitos efetivos](../TRD.md#sgi-6-4) | Alto. Um segundo grupo pode ampliar indevidamente outra ação. | Testar a união de permissões por ação e escopo, a proteção do Admin e a vacância sem delegação automática. |
| [Retenção e descarte](../TRD.md#sgi-4-8) | Alto. Prazos operacionais podem divergir de obrigações legais e contratuais específicas. | Aplicar a política S1. Validar a incidência, as exceções, os locais e o descarte antes de tratar dados reais. |
| [Arquivos privados](../TRD.md#sgi-12-3) | Alto. Um link ou sessão revogada pode ser reutilizado durante a transferência. | Revalidar a cada abertura e continuidade. Testar o limite de 168 horas, integridade dos dois formatos e autorização por pessoa. |

### 5. Riscos das integrações

| Integração | Risco e lacuna | Verificação prevista |
| --- | --- | --- |
| Bubble e AGF | Alto. Esquema exposto não comprova o conteúdo nem a permissão para capturar anexos privados. | [D6](#pendencia-legacy) · Na fase futura de migração, confirmar acesso, exportação integral e manifesto. Comparar chaves de origem, referências, valores e bytes e repetir o lote. |
| CSV de combustível | Alto. Formato físico e chave real de duplicidade desconhecidos. | [D1](#pendencia-csv) · Quando houver formato real, confrontar arquivos com eventos em comum e testar as duas decisões sobre repetição. |
| IBGE | Médio. Valores antigos do Maps podem ser ambíguos. | [D2](#pendencia-catalog) · Registrar a versão do catálogo, conciliar UF e código e manter a referência original. |
| Supabase Auth e Storage | Alto. A validade do token e a disponibilidade dos metadados não garantem revogação ou recuperação dos bytes. | [S2](#pendencia-auth) e [U2](#pendencia-restore) · Testar suspensão com sessão aberta, recuperação do banco e restauração independente dos arquivos. |
| Brevo · SMTP do Auth e API HTTPS do SGI | Alto. Limites, mensagens aceitas e respostas incertas podem causar falta ou duplicação de envio. | [S3](#pendencia-transport) e [S4](#pendencia-mail) · Testar o par completo, o caso de excesso de tamanho, destinos controlados e conciliação antes de repetir. |

O [inventário de integrações](../TRD.md#sgi-9-1) delimita autenticação e recuperação por fornecedor. A [§ 5.10](../TRD.md#sgi-5-10) não prevê eventos de entrada por webhook na v1.

<a name="pendencias"></a>

<a name="decisoes"></a>

### 6. Registro das 19 decisões complementares

Marconi Vital respondeu às 19 questões em 13/12/2026. A numeração abaixo conserva a ordem original. Foram 17 respostas A, uma B e uma D. Cada linha liga a resposta ao item da [§ 17.1](../TRD.md#sgi-17-1) e aos fluxos afetados. A última coluna descreve verificações futuras, sem reabrir a escolha.

| Nº | Opção | TRD e tema | Fluxos | Decisão consolidada | Insumo ou verificação no marco adequado |
| --- | --- | --- | --- | --- | --- |
| <a name="pendencia-csv"></a>01 | A | [D1](../TRD.md#pend-d1) · Formato do combustível | [22](./SPEC_22_Combustivel.md) | Usar o CSV real do fornecedor da AGF quando o formato existir. Até lá, testar o contrato lógico com dados sintéticos. | Com a amostra, conferir cabeçalho, ao menos duas linhas anonimizadas, codificação, delimitadores, data, fuso, precisão, valores, leitura e possível ID. Validar sobreposição antes de fechar o leitor. |
| <a name="pendencia-legacy"></a>02 | A | [D6](../TRD.md#pend-d6) · Origem do Bubble | [28](./SPEC_28_Migracao.md), [30](./SPEC_30_Transicao.md) | Preparar a captura da AGF somente na fase futura de migração. Preservar matriz e filiais em uma empresa, vínculos, valores, arquivos e fechamentos históricos. | Na preparação, obter acessos de leitura, manifesto, exportações e mapa de unidades. Finalizar o guia antes dos ensaios. Conciliar 100% dos registros, bytes e centavos e provar repetição sem duplicação. |
| <a name="pendencia-privacy"></a>03 | A | [S1](../TRD.md#pend-s1) · Retenção | [01](./SPEC_01_Isolamento.md), [09](./SPEC_09_Arquivos.md), [16](./SPEC_16_Prestacoes.md), [17](./SPEC_17_Hodometro.md), [18](./SPEC_18_Planos.md), [19](./SPEC_19_Manutencoes.md), [20](./SPEC_20_Exclusoes_Auditoria.md), [22](./SPEC_22_Combustivel.md), [23](./SPEC_23_Rateio.md), [24](./SPEC_24_Revisoes.md), [26](./SPEC_26_Entregas.md), [28](./SPEC_28_Migracao.md), [29](./SPEC_29_Operacao.md) | Política central por categoria. Erros por 90 dias, acessos por 6 meses conforme incidência legal, temporários por 24 h, CSV bruto por 90 dias após conciliação e cópias independentes por 30 dias. Auditoria acompanha o registro. | Antes dos dados reais, validar obrigações, prazos de contrato, legais e fiscais, demais categorias, locais, investigações e descarte conforme [§ 4.8](../TRD.md#sgi-4-8). |
| <a name="pendencia-infra"></a>04 | A | [A1](../TRD.md#pend-a1) · Planos e ambientes | [01](./SPEC_01_Isolamento.md), [02](./SPEC_02_Autenticacao.md), [27](./SPEC_27_Notificacoes.md), [29](./SPEC_29_Operacao.md), [30](./SPEC_30_Transicao.md) | Durante o desenvolvimento, Vercel, Supabase e Brevo gratuitos quando elegíveis, com alternativa local. Só ao iniciar testes com usuários reais contratar Vercel Pro, Supabase Pro com PITR e Brevo transacional pago. | Priorizar São Paulo e ampliar pelos resultados de carga. Registrar versões, regiões, extensões, limites e cotas reais e testar o plano do piloto. |
| <a name="pendencia-auth"></a>05 | B | [S2](../TRD.md#pend-s2) · Senha e sessão | [01](./SPEC_01_Isolamento.md), [02](./SPEC_02_Autenticacao.md) | Preservar o mínimo de 8 caracteres com letra e número, sem bloqueio adicional de senhas vazadas. Manter OTP por e-mail para Admin e Superadmin e limites de sessão no servidor. | Nos dois planos, testar 6 dígitos, 10 min, 5 tentativas, reenvio após 60 s, uso único, 30 min sem atividade humana e 12 h absolutas. |
| <a name="pendencia-departments"></a>06 | A | [D2](../TRD.md#pend-d2) · Setores | [03](./SPEC_03_Empresas.md), [04](./SPEC_04_Modulos.md), [05](./SPEC_05_Colaboradores.md), [07](./SPEC_07_Permissoes.md), [28](./SPEC_28_Migracao.md) | Provisionar Administrativo, Diretoria, Financeiro, Recursos Humanos, Frotas e Logística, Operações e Almoxarifado. Sem Comercial por padrão. Admin cria e desativa setores. Proteger o Financeiro. | Testar sem RH, conferir idempotência e preservar referências. Na migração, conciliar os setores da AGF pelo identificador. |
| <a name="pendencia-catalog"></a>07 | A | [D2](../TRD.md#pend-d2) · Catálogos veiculares | [03](./SPEC_03_Empresas.md), [04](./SPEC_04_Modulos.md), [08](./SPEC_08_Cadastros.md), [11](./SPEC_11_Frota.md), [12](./SPEC_12_Solicitacoes.md), [13](./SPEC_13_Transportes.md), [28](./SPEC_28_Migracao.md) | Nove tipos e sete modalidades independentes por empresa, conforme [§ 8.0](../TRD.md#sgi-8-0). Toda combinação ativa é válida, inclusive novas opções do Admin. | Testar as 63 combinações iniciais e personalizações. Conferir históricos, catálogos da AGF na migração e a versão do IBGE. |
| <a name="pendencia-media"></a>08 | A | [S3](../TRD.md#pend-s3) · Anexos operacionais | [09](./SPEC_09_Arquivos.md), [10](./SPEC_10_Interface.md), [11](./SPEC_11_Frota.md), [12](./SPEC_12_Solicitacoes.md), [14](./SPEC_14_Protocolos.md), [19](./SPEC_19_Manutencoes.md) | Quarentena privada, validação de formato e integridade pelo SGI para PDF, JPG, JPEG e PNG até 10 MB. Manter o original, otimizar só prévias necessárias. | Testar indisponibilidade com item pendente, nova tentativa, recusa de conteúdo divergente, digest e vencimento de temporários sem vínculo. |
| <a name="pendencia-design"></a>09 | A | [U1](../TRD.md#pend-u1) · Referência visual | [10](./SPEC_10_Interface.md) | Aprovar a Biblioteca SGI 0.3 como referência web da v1 com Tailwind CSS, shadcn/ui, DM Sans e IBM Plex Mono locais. | Na aplicação, verificar fidelidade, carregamento, teclado, foco, toque, leitor de tela, contraste e responsividade. |
| <a name="pendencia-otp"></a>10 | A | [S5](../TRD.md#pend-s5) · Destino corporativo | [05](./SPEC_05_Colaboradores.md), [06](./SPEC_06_Contas.md), [25](./SPEC_25_Destino_Corporativo.md), [26](./SPEC_26_Entregas.md) | Titular do Financeiro com login ativo e verificado confirma o próprio endereço por OTP isolado de 6 dígitos. Exigir sessão, controles da § 7.5 e confirmação por pessoa e revisão. | Restringir a caixa compartilhada a pessoas elegíveis. Testar troca, revogação e reavaliação de pendências sem redistribuir histórico ou dar acesso a quem não tem conta. |
| <a name="pendencia-transport"></a>11 | A | [S3](../TRD.md#pend-s3) · Transporte de e-mail pela Brevo | [26](./SPEC_26_Entregas.md), [27](./SPEC_27_Notificacoes.md) | Ensaiar 3.500.000 bytes por anexo e 18.000.000 bytes por MIME completo codificado. Só o excesso persistente após compactação sem perdas autoriza o link para o par. | Homologar PDF, XLSX e mensagem completa na rota real. Conferir limites exatos, um byte acima, integridade e ausência de envio parcial. |
| <a name="pendencia-mail"></a>12 | A | [S4](../TRD.md#pend-s4) · Remetentes Brevo | [26](./SPEC_26_Entregas.md), [27](./SPEC_27_Notificacoes.md), [30](./SPEC_30_Transicao.md) | Um remetente comum verificado no gratuito. Somente no pago, separar `acesso@`, `notificacoes@` e `relatorios@`. Usar identidades autorizadas de teste até a produção. | Verificar remetentes, modelos por evento e ambiente e cota com margem de pico. Conciliar resultados incertos nos registros transacionais antes de repetir. |
| <a name="pendencia-restore"></a>13 | A | [U2](../TRD.md#pend-u2) · Recuperação | [01](./SPEC_01_Isolamento.md), [29](./SPEC_29_Operacao.md), [30](./SPEC_30_Transicao.md) | Banco em até 4 h com perda máxima de 15 min. Arquivos em até 8 h com exposição máxima de 24 h. Cópia diária independente e criptografada de bytes e manifesto, inicialmente por 30 dias. | Validar região e contingência. Restaurar em ambiente isolado antes da liberação e trimestralmente. |
| <a name="pendencia-expiry"></a>14 | D | [S3](../TRD.md#pend-s3) · Validade do link | [10](./SPEC_10_Interface.md), [24](./SPEC_24_Revisoes.md), [25](./SPEC_25_Destino_Corporativo.md), [26](./SPEC_26_Entregas.md) | Link excepcional por 7 dias (168 horas) a partir da emissão, sem renovação por uso. Exigir login e elegibilidade em cada abertura, formato e intervalo de bytes. | Recusar no instante do vencimento e em revogação anterior. Provar que o link não concede consulta geral nem acesso a outra versão. |
| <a name="pendencia-storage"></a>15 | A | [S3](../TRD.md#pend-s3) · Consumo de armazenamento | [03](./SPEC_03_Empresas.md), [10](./SPEC_10_Interface.md), [27](./SPEC_27_Notificacoes.md) | Comparar uso agregado com a capacidade técnica. Avisar o Superadmin no painel a partir de 70%, no painel e por e-mail a partir de 85% e nos dois canais com nível crítico a partir de 95%. | Conferir o limite real e testar fronteiras. Preservar privacidade e evitar avisos duplicados, cotas comerciais ou bloqueio automático por empresa. |
| <a name="pendencia-time"></a>16 | A | [S4](../TRD.md#pend-s4) · Lembrete de decisões | [15](./SPEC_15_Verbas.md), [16](./SPEC_16_Prestacoes.md), [21](./SPEC_21_Competencias.md), [27](./SPEC_27_Notificacoes.md) | Às 08h em `America/Sao_Paulo`, todos os dias após o fim do mês da saída, inclusive fins de semana. Um resumo por empresa, competência, dia e avaliador financeiro ativo habilitado. | Testar o primeiro dia do mês, resolução da última decisão e perda do direito. Prestação ou devolução isolada não gera lembrete. |
| <a name="pendencia-telemetry"></a>17 | A | [U2](../TRD.md#pend-u2) · Monitoramento | [29](./SPEC_29_Operacao.md) | Sentry, Better Stack, Vercel, Supabase e Brevo. Acesso restrito e dados técnicos sem informações pessoais ou credenciais. | Avisar Marconi Vital por indisponibilidade, divergência financeira, cópia com mais de 24 h, entrega elegível esperando mais de 15 min ou HTTP 5xx acima de 1% por 5 minutos. |
| <a name="pendencia-domain"></a>18 | A | [A3](../TRD.md#pend-a3) · Domínio próprio | [01](./SPEC_01_Isolamento.md), [27](./SPEC_27_Notificacoes.md), [29](./SPEC_29_Operacao.md), [30](./SPEC_30_Transicao.md) | Configurar domínio próprio e DNS somente ao preparar produção. Usar endereço local ou do provedor no desenvolvimento e na homologação, mesmo com planos pagos. | Marconi Vital define o nome e os acessos no marco de produção. Testar TLS, cookies, remetentes, autenticação e retornos. |
| <a name="pendencia-launch"></a>19 | A | [A4](../TRD.md#pend-a4) · Janela de migração | [28](./SPEC_28_Migracao.md), [30](./SPEC_30_Transicao.md) | Migração futura. Cronometrar dois ensaios integrais e uma reversão. Reservar fora do expediente a duração do ensaio mais lento mais a reversão, com 30% de margem sobre a soma. | Marconi Vital fixa data e limite de reversão após os ensaios. Exigir conciliação integral e autorização expressa. Impedir escritas simultâneas e manter o Bubble somente para leitura. |

### 7. Insumos e evidências futuras

| Referência | Tratamento |
| --- | --- |
| [A2](../TRD.md#pend-a2), [D3](../TRD.md#pend-d3), [D4](../TRD.md#pend-d4), [D5](../TRD.md#pend-d5) e [D7](../TRD.md#pend-d7) | Decisões já registradas. A evidência de execução vem dos testes das suítes pertinentes. |
| [§ 2.1](../TRD.md#sgi-2-1) e [§ 15](../TRD.md#sgi-15) | O diagrama já consta no TRD. Publicar um endereço externo é opcional. Probabilidades e impactos quantitativos dos 19 riscos ficam sem atribuição até avaliação de Marconi Vital. |
| [§ 18.1](../TRD.md#sgi-18-1) e [§ 18.6](../TRD.md#sgi-18-6) | A biblioteca não define variáveis de família tipográfica, escala móvel independente ou sintaxe CSS dos estilos de texto. Usar os estilos compartilhados e verificar no navegador a entrega local já aprovada em U1. |
| [§ 17.3](../TRD.md#sgi-17-3) | Exclusões da v1 não entram como decisões necessárias para implementar o produto atual. O tema claro é a referência visual disponível. |
| [D1](#pendencia-csv) e [D6](#pendencia-legacy) | O CSV real ainda não está disponível. A captura de dados da AGF, o guia e os ensaios dependem da fase futura de migração. Cada atividade tem seu próprio marco. |
| [A1](#pendencia-infra), [S4](#pendencia-mail) e [A3](#pendencia-domain) | Os planos pagos começam com os testes de usuários reais. O domínio próprio fica para a produção. O início do piloto não autoriza a migração. |
| [S1](#pendencia-privacy) e [U2](#pendencia-restore) | Validar a política para dados reais, os locais de cópia e a contingência regional. Registrar medições de recuperação e incidentes em ambiente autorizado. |

### Como conferir esta entrega

| Verificação documental | Resultado |
| --- | --- |
| Produto e contrato | Seis funcionalidades, 14 regras e 60 cenários correspondentes, com identificadores iguais. |
| Rastreabilidade | Todos os 60 cenários estão distribuídos uma vez nas dez suítes. Uma mesma regra ou cenário pode exigir testes em diversos fluxos. |
| Design | Tokens e referências da biblioteca conferidos com o bloco CSS. Os critérios de acessibilidade descrevem os testes a realizar no navegador. |
| Especificações | Dependências ordenadas por etapa, links para as fontes e 19 decisões incorporadas. As 30 seções de questões em aberto estão sem itens. |
| Limite da revisão 0.4 | Atualização documental. A referência visual 0.3 foi preservada. Não houve edição do plano de implementação, contratação, alteração de infraestrutura, envio ou migração. |
