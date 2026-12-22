# SGI — Documento de Requisitos de Produto (PRD)

**Versão 0.4 · 13/12/2026 · SGI v1**

[Atualização da fundação de 14/12/2026](../architecture-decisions.md#fundacao-sgi) · Entregas, ambientes e arquitetura assíncrona.

Este PRD incorpora as 13 rodadas de revisão e as [19 decisões complementares](./specs/SPEC_INDEX.md#decisoes). Os identificadores F01–F06, RN01–RN14 e A01–A60 ligam os fluxos às regras e aos cenários do [TRD](./TRD.md). O [índice de desenvolvimento e QA](./specs/SPEC_INDEX.md) liga cada cenário às especificações dos fluxos. Os critérios descrevem o comportamento a validar.

<a name="prd-1"></a>

## 1. Visão geral

### 1.1 O que é o SGI?

O SGI substitui o aplicativo AGF do Bubble por uma aplicação web responsiva, com domínio próprio em produção. Cada empresa administra sua matriz e suas filiais no mesmo ambiente, com pessoas, módulos, permissões, registros e arquivos isolados das demais empresas. A v1 cobre a logística, o controle de frota e de manutenção, a prestação de contas de verbas individuais e o rateio dos custos efetivos por projeto.

O produto terá o nome **SGI**. A arquitetura modular prevê expansão futura para gestão completa de projetos e de RH, controle de estoque e almoxarifado e um chatbot com IA para auxiliar as equipes no trabalho diário. Esses recursos ficam fora da v1.

O banco novo não precisa reproduzir o esquema do Bubble. A condição é ter um caminho verificável para exportar, transformar e importar os registros e arquivos em escopo, preservando seu significado e seus vínculos.

### 1.2 Usuários-alvo

Uma pessoa pode ter acesso a várias empresas com a mesma identidade de login. Cada conta interna, sessão e autorização pertence a uma empresa. O vínculo como colaborador é independente do acesso ao sistema.

| Perfil | Papel na v1 |
|---|---|
| Usuário básico | Solicita logísticas e consulta as próprias solicitações. Acessa protocolos de materiais nos quais é remetente ou destinatário. |
| Gestor Geral de Frotas e Logística, na matriz | Revisa todas as solicitações, define o transporte, revisa a verba pela Logística, registra e atualiza manutenções preventivas e corretivas de toda a frota, configura os intervalos preventivos de toda a frota, opera o hodômetro, recebe avisos de alterações feitas pelas filiais, vê alertas de vencimento preventivo e edita, confirma e exporta rateios. |
| Gerente local de Frotas e Logística, na filial | Consulta pedidos de todas as filiais e o cadastro, os documentos e o histórico de todos os veículos. Registra e atualiza manutenções e configura os intervalos preventivos dos veículos vinculados à sua filial. |
| Financeiro | Com as permissões correspondentes, decide verbas e complementos, registra o uso efetivo e a devolução e consulta os fechamentos. Somente colaboradores desse setor com acesso ativo e verificado na empresa recebem automaticamente os relatórios. |
| Gerente de RH | Cadastra, consulta e edita colaboradores com ou sem login. A função de RH não permite criar usuários. |
| Administrador da empresa (Admin) | Cadastra usuários e mantém colaboradores no mesmo nível do RH, inclusive sem o módulo. Administra unidades, setores, grupos e seus membros, permissões, cadastros de apoio, auditoria e designações. Para operar a frota ou o Financeiro precisa dos direitos correspondentes. |
| Superadministrador do aplicativo (Superadmin) | Cadastra empresas e habilita módulos, faz o primeiro provisionamento, acompanha o consumo agregado e suspende ou reativa o uso. O acesso global fica restrito às operações de F06. |

### 1.3 Problema

Tipos fixos de usuário dificultam a manutenção das permissões e a criação de novas camadas de acesso. O novo SGI deve permitir associar permissões específicas a grupos e separar **o que** cada grupo pode fazer de **quais registros** pode acessar. A nova experiência também deve reduzir atrito no celular e em fluxos operacionais que dependem de consultas, registros e revisão.

### 1.4 Critérios de sucesso da v1

| Resultado | Como verificar |
|---|---|
| Cobertura de migração | Reconciliar 100% dos registros em escopo, sem data de corte, na empresa que recebe o acervo do Bubble. Verificar os registros em aberto, os vínculos com as unidades e a abertura dos arquivos históricos no destino. |
| Fluxos operacionais | Verificar da solicitação ao recebimento dos materiais e da decisão da verba até o custo efetivo, a manutenção e a versão confirmada do rateio. |
| Acesso por grupo e escopo | Testar permissões concedidas e negadas para solicitante, passageiro, remetente, destinatário, gestor da matriz, gerente local e Financeiro. |
| Isolamento entre empresas | Com duas empresas, verificar os limites das permissões internas e globais e o efeito de suspender e reativar apenas uma delas, inclusive sobre sessões já abertas. |
| Dependências dos módulos | Verificar os módulos de nível 1 isoladamente e conferir os módulos e seções que acompanham Manutenção, Logística e Rateio em cada empresa, conforme a seção 2. |
| Experiência web | Verificar toda a aplicação em celular e desktop, com prioridade para os fluxos do solicitante. Aplicar a carga e as metas de serviço da seção 7. |

<a name="prd-2"></a>

## 2. Funcionalidades centrais

### Módulos e dependências da v1

O nível descreve uma dependência funcional. Um módulo de nível 1 pode funcionar sem outro módulo de negócio. Um módulo de nível 2 exige ao menos um de nível 1. A contratação ou adição de um módulo habilita, na mesma empresa, os módulos e as seções obrigatórias indicados abaixo. A ativação torna a funcionalidade disponível à empresa. O acesso de cada usuário continua sujeito às permissões e aos escopos de F04.

| Módulo | Nível | Escopo na v1 | Dependências para funcionar |
|---|---|---|---|
| Registro Veicular | 1 | Cadastro de veículos, documentação, registro e controle da propriedade. Inclui vínculo com a unidade, projetos e histórico cadastral. | Independente. Pode ser usado sem Manutenção Veicular ou Logística. |
| RH | 1 | A seção Cadastro de Colaboradores mantém os colaboradores da empresa, inclusive os que não têm conta no SGI. Outras seções de RH podem permanecer inativas. | Independente. O cadastro pode ser usado sem Logística. |
| Financeiro | 1 | Controle de Gastos de Logística inclui decisões individuais, complementos e prestação de contas. A consulta e a distribuição de relatórios seguem F03. | Independe da Logística. A seção de gastos pode estar desabilitada. |
| Manutenção Veicular | 2 | Manutenção preventiva e corretiva e operação do hodômetro conforme F02. | Requer Registro Veicular. O custo final de um serviço alimenta o rateio conforme F03. Essa integração não é pré-requisito para registrar o serviço. |
| Gestão de Solicitações de Logística | 2 | Solicitação, revisão operacional e protocolos conforme F01. | Requer Registro Veicular, RH com Cadastro de Colaboradores e Financeiro com Controle de Gastos de Logística. Os três acompanham a ativação de Logística, inclusive quando um pedido específico é de materiais ou não tem verba. |
| Rateio | 2, com ativação própria | Importação, prévias, confirmações, revisões, consulta e distribuição. Usar apenas as fontes disponíveis. | Registro Veicular e Financeiro. Logística, Manutenção e Controle de Gastos de Logística são opcionais para esta ativação. |

Ativar as dependências em conjunto e preservar as demais seções. Bloquear a desativação que deixe um módulo ativo sem pré-requisito ou impeça concluir pedidos, viagens, recebimentos, decisões, prestações ou revisões obrigatórias. Explicar a dependência sem expor registros internos ao Superadmin. Preservar o histórico. O cadastro de colaboradores pelo Admin continua disponível sem RH.

### Cadastros de apoio

- No provisionamento de cada empresa, criar sete setores antes do primeiro cadastro comum, mesmo sem RH. A lista inicial inclui **Administrativo, Diretoria, Financeiro, Recursos Humanos, Frotas e Logística, Operações e Almoxarifado**. Comercial fica fora da carga padrão. O Admin pode criar e desativar setores. Preservar vínculos históricos e oferecer apenas setores ativos nas novas seleções. Proteger o Financeiro e seu identificador estável. A identificação do setor independe do nome exibido e não concede permissões.
- O Admin mantém clientes e projetos da empresa. Pode conceder cada ação a grupos internos. Ao criar projeto, informar código e nome. Marcar **Projeto interno** limpa e desabilita o cliente. Desmarcar exige um cliente cadastrado. Mostrar **Interno** no lugar do cliente quando aplicável.
- Admitir o mesmo código normalizado entre clientes distintos. Recusar duplicatas do mesmo cliente ou entre internos. A primeira movimentação, inclusive vínculo com logística, veículo ou custo, fixa cliente e classificação. Se precisar mudá-los, criar outro projeto.
- Na Logística e no veículo, selecionar projetos já cadastrados por código, nome e cliente ou “Interno”. Preservar a identificação do projeto escolhido mesmo quando o código se repete.
- Manter um catálogo nacional do IBGE no banco, compartilhado para consulta por nome e UF. Usá-lo na unidade, no veículo e nos trajetos. Sugerir o município da unidade no cadastro do veículo, permitir alteração e preservar a escolha em transferências. Atualizar a referência por lotes conforme o IBGE.
- Manter uma única placa ativa normalizada por empresa. Preservar a vigência das placas liberadas e dos vínculos com projetos para conciliar operações anteriores.
- Fornecer dois catálogos iniciais por empresa. Os tipos são **Automóvel, Caminhonete, Veículo 4×4, Van, Micro-ônibus, Ônibus, Caminhão, Motocicleta e Utilitário**. As modalidades são **Próprio, Alugado, Financiado, Arrendamento (leasing), Cedido, Terceirizado e Comodato**. Qualquer tipo ativo aceita qualquer modalidade ativa, inclusive nas adições do Admin. O Admin personaliza cada catálogo individualmente. O tipo é opcional e a modalidade é obrigatória. Preservar as referências históricas.

<a name="f01"></a>

### F01. Logística, revisão, protocolos e prestação de contas (Must)

1. Os tipos **Pessoas**, **Materiais** e **Pessoas e Materiais** compartilham o fluxo principal. O tipo **Pessoas e Materiais** reúne na mesma solicitação os colaboradores envolvidos e os dados do envio de materiais.
2. Toda nova solicitação exige ao menos um projeto, inclusive na criação direta pelo Gestor Geral. Os usuários podem enviar solicitações para revisão. Quando o próprio Gestor Geral de Frotas e Logística cria uma logística, ela já nasce aprovada na etapa operacional. A verba, quando houver, segue para avaliação pelo Financeiro.
3. Selecionar participantes entre os colaboradores da empresa, inclusive sem conta. Para cada beneficiário, registrar uma única verba solicitada com valor positivo, sem teto de negócio na v1.
4. O Gestor Geral da matriz aprova, devolve para correção ou reprova. O solicitante recebe e-mail em cada decisão e aviso no aplicativo quando houver correção. O solicitante original corrige e reenvia o mesmo pedido, mantendo as revisões.
5. Na aprovação ou criação direta, escolher veículo da empresa, aluguel, ônibus ou veículo particular do solicitante. Admitir um transporte comum ou atribuições diferentes para deslocamento e execução. Antes ou durante a viagem, o Gestor Geral pode trocar o veículo com motivo, etapa e instante da troca. Preservar a escolha anterior, cada trecho e os km por veículo, dia e projeto. Manter um único protocolo e as decisões existentes.
6. Encerrar automaticamente ao fim do dia previsto de retorno. O Gestor Geral pode prorrogar ou antecipar o fim. Se não houver previsão, informar a data final pela Logística ou pela prévia da competência da saída. Ambos atualizam a mesma viagem. Não admitir término anterior à saída. Liberar o veículo quando não restar atribuição vigente ou futura.
7. Em envios de materiais, exigir itens com quantidades positivas e destinatário com conta ativa. O remetente é o usuário que cria o pedido. Na criação direta, o Gestor Geral pode indicar outro remetente ativo da empresa. Mostrar “Criado pelo Gestor Geral” com identificação do autor na logística e no protocolo. Notificar remetente e destinatário por e-mail e no aplicativo nesse fluxo, sem repetir o aviso ou enviá-lo ao próprio autor.
8. Gerar um único protocolo ao aprovar um envio, inclusive na criação direta. As partes com acesso a protocolos consultam o documento e os anexos específicos do envio. O acesso à solicitação completa, aos demais anexos e aos dados financeiros depende de permissão própria. **Somente o destinatário confirma o recebimento**, uma única vez.

#### Decisão e prestação por beneficiário

| Etapa | Quem atua | Regra e consequência |
|---|---|---|
| Revisão logística | Gestor Geral | Aprovar ou corrigir o valor solicitado. A aprovação da viagem independe da decisão individual do Financeiro. |
| Decisão financeira | Avaliador autorizado | Aprovar o valor revisado sem exigir motivo, ajustar para valor positivo com motivo ou reprovar com motivo. Somente o Financeiro pode reprovar a verba. Notificar o solicitante por e-mail e no aplicativo a cada decisão. |
| Complemento | Avaliador autorizado | Autorizar separadamente o valor adicional antes do registro de um uso acima do total já autorizado. Preservar a autorização inicial. |
| Prestação de contas | Financeiro com direito de registro | Informar o uso efetivo de cada verba aprovada ou ajustada, mesmo que seja integral ou zero. Reprovação dispensa prestação e não gera custo. Recusar excedente sem cobertura. O Financeiro mantém os valores consistentes e corrige por nova revisão. |
| Devolução | Financeiro | Calcular a sobra a partir das autorizações e do uso. Efetuar a devolução fora do SGI e registrar o ocorrido. A pendência da devolução permite fechar. Não descontar o valor devolvido novamente. |

<a name="f02"></a>

### F02. Manutenção veicular e hodômetro (Must)

- Para cada plano preventivo, registrar data e km da última execução real ou uma referência manual inicial se não houver histórico. Exigir km na preventiva. Calcular a data com **30 dias corridos por mês** e somar o intervalo de km à base do próprio serviço. Seis meses correspondem a 180 dias. Reiniciar somente o ciclo executado. Ao corrigir ou excluir uma execução, recuperar a última válida ou a referência inicial.
- Controlar data e km de forma independente. O primeiro limite atingido determina o vencimento. Alertar por padrão com 30 dias ou 1.000 km restantes, o que vier antes. Somente o Gestor Geral configura essas antecedências por veículo e vê o alerta no aplicativo. Sem leitura atual, manter o controle por data.
- Registrar a corretiva já executada. Se faltar km, recomendar o preenchimento e alertar que a ausência prejudica a previsão de outras manutenções. Permitir salvar mediante justificativa e aceite explícito do risco, inicialmente desmarcado. Preservar autor, instante e versão do aviso. Manter a leitura desconhecida, distinta de zero.
- O gerente local registra e edita serviços e intervalos dos veículos da filial atual. O Gestor Geral atua em toda a empresa. Exigir data real até hoje, serviço, descrição, fornecedor, identificação da nota fiscal e custo final. O arquivo da nota é opcional. Se o custo for discriminado, mão de obra e peças devem somar o total. Lançar o custo sem aprovação intermediária.
- Só o Gestor Geral lança ou corrige o hodômetro manualmente. Para reduzir a leitura, vincular a correção à original, justificar e confirmar. Preservar ambas e recalcular alertas. Viagens, serviços e abastecimentos não alteram a leitura atual.
- Exigir permissão distinta para a exclusão lógica de veículo e de manutenção, confirmação e justificativa. Impedir excluir veículo de viagem futura aprovada ou em andamento até sua substituição ou liberação. Retirar dos seletores ativos e manter vínculos, documentos e histórico. Aplicar RN10 e RN14 inclusive quando o autor atuar na matriz.

<a name="f03"></a>

### F03. Rateio e relatórios (Must)

| Categoria | Valor e data de competência | Regra por projeto |
|---|---|---|
| Verba de logística | Valor efetivamente utilizado por beneficiário, informado pelo Financeiro, na data de saída. | Dividir igualmente entre os projetos da logística. Uso zero declarado é válido. Registrar uma devolução não muda o custo. |
| Manutenção | Custo final na data real do serviço. Sugerir hoje. | Usar a distribuição informada ou dividir igualmente entre os projetos do veículo vigentes no dia, sem ponderação por km. Admitir serviço sem projeto e exigir atribuição antes da confirmação. |
| Combustível | Valor do CSV no dia do abastecimento. Considerar placa, data e hora, valor e leitura do condutor. | Somar os km por projeto do veículo nas viagens identificadas daquele dia. Aplicar a proporção a cada abastecimento. Só quando não for possível identificar as viagens, dividir pelos projetos do veículo vigentes naquele dia. |

#### Configuração inicial

O Gestor Geral escolhe o primeiro mês aberto antes da primeira prévia. Havendo despesas anteriores, mostrar período, quantidade de manutenções e custo total excluído. Permitir mudar o mês ou aceitar expressamente a exclusão do cálculo, preservando o histórico. Registrar o aceite e renovar a confirmação se os custos mudarem.

Sem Rateio ativo ou antes da configuração, aceitar manutenção em qualquer data passada válida. Depois, admitir novos serviços desde o primeiro dia do mês mais antigo ainda aberto. Em mês parcialmente aberto, aceitar inclusive dias já cobertos e aplicar a revisão obrigatória aos relatórios atingidos.

#### Distribuição e fechamento

- Permitir ajustes na prévia e exigir conciliação exata de cada fonte em centavos. Truncar as parcelas e atribuir os centavos residuais um a um aos projetos com peso positivo em ordem de código normalizado, usando o identificador imutável como desempate. Se todos os km necessários estiverem preenchidos e somarem zero, exigir divisão manual pelo Gestor Geral.
- Para completar km por projeto, usar a diferença de leitura entre abastecimentos sucessivos do mesmo veículo somente se todo o intervalo corresponder às viagens consideradas e houver um único valor a determinar. Sinalizar leitura ausente ou posterior menor que a anterior. Com os km por projeto completos, esse aviso permite prosseguir. Se faltarem km necessários à distribuição, exigir preenchimento antes da confirmação.
- Usar o mês civil como período padrão. O gestor pode editar as datas para consulta, prévia e confirmação. Um mês está fechado quando os intervalos confirmados, em conjunto, cobrem todos os seus dias.
- Uma solicitação pendente ou devolvida bloqueia os intervalos que coincidirem com a viagem. Sem previsão, apenas o dia da ida fica bloqueado. Após aprovação sem previsão, preencher a data final antes de confirmar o período da saída. Com previsão, a viagem ainda em curso, por si só, permite fechar.
- Bloquear apenas o período que inclui a partida quando faltar decisão financeira, prestação obrigatória ou autorização para cobrir o uso informado. Depois do fim do mês, enviar **às 08h de São Paulo todos os dias, inclusive fins de semana**, um único resumo por empresa, competência, dia e avaliador ativo do Financeiro com permissão para decidir enquanto houver decisões individuais pendentes. Rever a elegibilidade antes do envio por e-mail e parar assim que a última decisão for registrada. Uma prestação pendente isolada não gera esse lembrete.
- Permitir confirmar intervalos sobrepostos. Informar os dias em comum e sinalizar divergências nos dados desses dias. Cada relatório mantém sua própria versão vigente.
- Uma viagem retroativa criada diretamente pelo Gestor Geral após o fechamento gera aviso na prévia. A revisão dessa inclusão é opcional. Ao revisar, incluir uma única vez o uso registrado da verba elegível. A conciliação contábil com o Financeiro ocorre fora do SGI.
- Quando houver amostra real do fornecedor da AGF, validar o formato do CSV e a chave de comparação entre arquivos com cabeçalho e pelo menos duas linhas anonimizadas. Até lá, usar casos sintéticos para a lógica de conciliação. O formato físico continua indisponível.
- Identificar o veículo pela placa vigente no instante do abastecimento. Exibir ambiguidades e placas desconhecidas. O Gestor Geral pode associar a linha a um veículo cadastrado e recalcular a prévia sem repetir o upload.
- Ao reimportar o mesmo CSV, ignorar os abastecimentos já importados e preservar os ajustes feitos pelo gestor na prévia, inclusive o vínculo corrigido com o veículo.
- Quando arquivos diferentes sugerirem duplicidade, mostrar os registros para decisão do Gestor Geral. Se a duplicidade for confirmada, contabilizar o evento uma vez. Se forem distintos, contabilizar os dois. Bloquear enquanto houver dúvida sobre veículo ou duplicidade.
- Se um abastecimento continuar sem projeto após o cruzamento e o fallback, sinalizar a pendência e bloquear a confirmação até que o gestor atribua um projeto na prévia.
- Somente o Gestor Geral edita, confirma, revisa e exporta. Corrigir o uso já contabilizado, lançar novo custo em dia coberto de mês aberto ou editar ou excluir manutenção com impacto financeiro exige nova confirmação de **cada relatório vigente afetado**, inclusive sobrepostos. Considerar datas de origem e destino. Preservar originais e marcar “Revisão necessária” até a substituição de cada versão.

#### Consulta e entrega

- O Admin mantém um grupo de consulta para o Financeiro e pode conceder leitura a grupos de qualquer setor. Sinalizar contas do Financeiro sem direito de consulta. Consultar não autoriza exportar, decidir verbas ou receber relatórios automaticamente.
- Em cada confirmação ou revisão, enviar PDF e XLSX daquela versão ao e-mail corporativo verificado dos colaboradores do Financeiro com conta ativa, verificada e habilitada para login na empresa do relatório. Não exigir sessão aberta, permissão de leitura ou de decisão. Revalidar a cada tentativa. Excluir quem não tem conta, tem acesso inativo ou só tem acesso em outra empresa.
- O titular do Financeiro com acesso ativo, verificado e habilitado na empresa inicia, após login, a confirmação do **próprio** destino corporativo por OTP de 6 dígitos enviado a esse endereço. Aplicar os limites de F04. Confirmar por pessoa e revisão do endereço, sem criar sessão, conceder permissões ou alterar a credencial de acesso. Invalidar códigos e acessos anteriores na troca, mesmo se voltar ao mesmo endereço. Reavaliar só entregas pendentes devidas. Restringir caixas compartilhadas a pessoas elegíveis e exigir verificação individual. Ver [TRD § 7.6](./TRD.md#sgi-7-6).
- Ensaiar 3.500.000 bytes por arquivo e 18.000.000 bytes na mensagem MIME completa após codificação. Validar a API HTTPS da Brevo com o par real. Conferir os limites de requisição e do MIME entregue separadamente. Se ainda houver excesso de tamanho após compactação sem perdas, enviar um único link autenticado para o mesmo PDF e XLSX, válido por **7 dias (168 horas) desde a emissão**, sem renovação pelo uso. Revalidar autorização em cada acesso e download. Registrar acessos, recusas e downloads. Bloquear entregas parciais e preservar o par em caso de falha.

<a name="f04"></a>

### F04. Permissões por grupo e centralização na matriz (Must)

- Atribuir permissões específicas a grupos, sem condicionar as regras a nomes de tipos fixos de usuário. O modelo deve comportar gerentes locais de outros setores futuramente.
- Uma conta de colaborador pertence a uma única empresa. Pode participar de vários grupos dessa empresa e acumula as permissões concedidas por eles. Cada concessão mantém seu próprio escopo de registros e unidades.
- Somente o administrador da empresa pode adicionar um usuário da empresa a um dos seus grupos ou removê-lo do grupo.
- O administrador da empresa pode criar grupos e associar ou remover permissões do catálogo interno do SGI em grupos novos ou existentes. Os usuários recebem essas permissões pela participação nos grupos. O administrador não pode criar permissões, concedê-las diretamente a usuários ou delegar a terceiros a autoridade de concedê-las. A permissão global de superadministrador fica fora desse catálogo.
- Vincular cada veículo à matriz ou a uma filial. Os registros veiculares e seus históricos permanecem centralizados na matriz. Os gerentes locais consultam os veículos e seus históricos independentemente da unidade e das transferências. Para registrar ou atualizar manutenções e configurar intervalos preventivos, vale o vínculo atual do veículo com a filial do gerente.
- Não usar a condição de passageiro para conceder acesso à solicitação de logística.
- O RH e o Admin mantêm colaboradores com ou sem login. Só o Admin cria contas na empresa após o provisionamento inicial. Uma conta por colaborador. Ações administrativas ficam em bloco protegido, fora dos grupos editáveis. Autorizar vários Admins e preservar pelo menos um ativo após a primeira ativação. Apenas um Admin ativo pode nomear ou remover outro pela ação exclusiva e auditada.
- O Admin pode desativar grupos personalizados. Encerrar os vínculos e permissões desse grupo imediatamente e preservar histórico e direitos recebidos de outros grupos. Proteger o grupo reservado da matriz. A mudança de permissões de um grupo mantém seus membros.
- Permitir zero ou um Gestor Geral ativo da matriz. O Admin pode deixar a função vaga sob sua responsabilidade. Mostrar quais ações exclusivas ficam indisponíveis. Não transferir essas ações ao Admin. Guardar avisos para o próximo titular e recalcular os alertas na designação.
- No início, somente o grupo do Gestor Geral pode excluir veículos ou manutenções. O Admin pode delegar separadamente a exclusão de veículos na empresa e a exclusão de serviços na empresa ou unidade. A edição não implica exclusão. Consultar o histórico comum não abre a auditoria. O Admin e grupos expressamente autorizados podem consultar os logs.
- Conceder separadamente as permissões de consultar prestações, registrá-las, decidir verbas e ler relatórios. Decidir verbas inclui autorizar complementos. A participação no setor financeiro, por si só, não concede essas permissões.

#### Identidade e acesso

Usar código da empresa, e-mail e senha para login interno. No primeiro acesso, confirmar o vínculo por código enviado ao e-mail. Uma identidade existente mantém sua senha ao entrar em outra empresa. A redefinição da senha encerra todas as sessões dessa identidade. Ao mudar o e-mail de acesso, o Admin exige verificação do novo endereço e substitui somente o vínculo da própria empresa. Preservar conta, histórico, grupos, endereço corporativo e demais empresas.

| Controle | Comportamento esperado |
|---|---|
| Senha | No mínimo 8 caracteres, com letra e número. Permitir símbolos. Não exigir variação de caixa nem acrescentar bloqueio por lista de senhas vazadas na v1. |
| Login administrativo | Admin e Superadmin precisam confirmar o código por e-mail após a senha. O Superadmin acessa uma entrada separada. |
| Códigos por e-mail | OTP de 6 dígitos, inclusive zero inicial, uso único, válido por 10 minutos e até 5 tentativas. Permitir reenvio após 60 segundos e invalidar o anterior. |
| Sessão | Expirar após 30 minutos sem atividade humana ou 12 horas desde o login, o que ocorrer primeiro. O servidor aplica os dois limites mesmo quando o provedor renova credenciais em segundo plano. |

<a name="f05"></a>

### F05. Migração de dados e arquivos (Must)

A migração será feita no futuro. Na preparação, obter exportações, acessos controlados e manifesto da AGF. Até lá, trabalhar com dados fictícios. A definição do procedimento não autoriza executar a migração.

- Atribuir o acervo do Bubble a uma única empresa no SGI. Mapear a matriz e cada filial de origem para unidades distintas dessa empresa e preservar os vínculos de cada registro com a unidade correspondente, quando houver.
- Migrar **100% dos registros** de logística, registros veiculares, manutenção veicular e verbas, sem data de corte e incluindo itens em aberto, mais os dados de referência necessários para manter seus vínculos.
- Importar fechamentos históricos do Bubble em modo de leitura. Quem tem direito de consulta pode abri-los por período. Preservar distribuição, valores e arquivos originais, sem recálculo, revisão ou disparo de mensagens históricas.
- Preservar logísticas legadas sem projeto e exibir destaque visual acompanhado do aviso “Registro migrado sem projeto”. Desde o primeiro dia, o solicitante original deve conseguir retomar um pedido devolvido, informar ao menos um projeto e reenviá-lo à fila da matriz.
- Migrar também os arquivos históricos associados, como notas fiscais, documentos veiculares e protocolos. Validar a abertura com acesso autorizado, não apenas a existência do registro ou da URL no legado.
- Oferecer um processo reproduzível de exportação do Bubble, transformação e importação. Ajustes de formato, normalização, correções e reorganização do esquema são permitidos se documentados e reconciliados. Nada deve ser descartado silenciosamente.
- Conciliar setores, tipos e propriedades de veículos, clientes, classificação dos projetos, municípios, vigência de placas e referências de cada unidade. Projeto sem cliente no legado requer verificação. Recalcular apenas ciclos preventivos ativos pelos 30 dias por mês, a partir da execução real ou referência manual. Manter previsão original e diferenças.
- Migrar verbas aprovadas ou ajustadas em aberto sem uso conhecido como prestações pendentes. Não presumir uso integral. Exigir regularização para novos fechamentos da competência.
- Antes da futura transição, realizar dois ensaios integrais cronometrados em homologação, com repetição sem duplicação, e medir ao menos uma reversão. Reservar fora do horário comercial a duração do ensaio completo mais lento mais o tempo de reversão, com **30% de margem sobre a soma**. Marconi Vital define a janela e o limite de reversão após as medições. Congelar gravações para a conciliação final. Exigir 100% de conciliação e autorização expressa antes de liberar o SGI. Manter o Bubble somente para leitura após a virada.

<a name="f06"></a>

### F06. Administração global de empresas (Must)

- O Superadmin cadastra a empresa com código de acesso curto, exclusivo e imutável, nome e CNPJ. Pode editar nome e CNPJ, configurar os módulos e suas dependências, suspender e reativar. Uma vez por empresa, provisiona a matriz, os setores e os catálogos iniciais, o primeiro colaborador e a primeira conta de Admin. Repetir uma tentativa interrompida não duplica o cadastro.
- Restringir a visibilidade do consumo de armazenamento aos totais e alertas por empresa e categoria. Não há cota comercial agregada por empresa na v1. A administração global não abre arquivos, registros internos, relatórios ou grupos e não pode conceder acesso operacional a si própria.
- Avisar o Superadmin conforme a capacidade técnica efetiva do recurso no plano vigente. A partir de **70%**, exibir informação no painel. A partir de **85%**, alertar no painel e por e-mail. A partir de **95%**, sinalizar nível crítico nos dois canais. Exibir apenas dados agregados. O alerta não bloqueia automaticamente uma empresa.
- Nenhuma empresa pode ser excluída, por qualquer perfil. A suspensão preserva todos os registros e arquivos, bloqueia novos acessos à empresa e encerra imediatamente todas as suas sessões ativas. As sessões e operações das demais empresas continuam normalmente.
- Na v1, o superadministrador pode reativar a mesma empresa. Os usuários podem iniciar novas sessões conforme as permissões existentes. As sessões encerradas pela suspensão continuam inválidas.

<a name="prd-3"></a>

## 3. Regras de negócio

| ID | Regra |
|---|---|
| RN01 | <a name="rn01"></a>Uma conta interna pertence a um colaborador e uma empresa. Um colaborador pode ter zero ou uma conta. O RH e o Admin cadastram colaboradores. Só o Admin cadastra usuários após a configuração inicial. Ser passageiro não concede acesso. |
| RN02 | <a name="rn02"></a>O usuário básico consulta os próprios pedidos. As partes consultam o protocolo e os anexos daquele envio. Só o destinatário confirma. Preservar a autoria do Gestor Geral na criação direta. |
| RN03 | <a name="rn03"></a>A avaliação de primeira instância é centralizada na matriz da empresa da solicitação. A devolução permite correção e reenvio pelo solicitante. Na avaliação, cada decisão gera e-mail ao solicitante. A criação direta do Gestor Geral já nasce aprovada. |
| RN04 | <a name="rn04"></a>Manter a decisão da logística, a decisão financeira individual e a prestação de contas independentes. Ratear o valor efetivamente utilizado, registrado pelo Financeiro na competência da saída. O uso excedente exige complemento autorizado. A devolução externa não bloqueia o fechamento. |
| RN05 | <a name="rn05"></a>Gerentes locais consultam pedidos de todas as filiais e documentos e históricos de toda a frota da própria empresa. O gerente local pode registrar e atualizar manutenções e configurar os intervalos preventivos dos veículos de sua filial. A aprovação logística e a operação do hodômetro cabem ao Gestor Geral. |
| RN06 | <a name="rn06"></a>A preventiva parte da execução real do respectivo serviço ou da referência inicial manual. Cada mês vale 30 dias corridos. Verificar data e km de forma independente e alertar ou vencer no primeiro limite alcançado. |
| RN07 | <a name="rn07"></a>Os km por projeto e o hodômetro atual têm finalidades distintas. Somente uma ação manual autorizada na seção dedicada altera a leitura atual. |
| RN08 | <a name="rn08"></a>Exigir resolução das pendências da competência. Preservar versões confirmadas e revisar cada relatório vigente afetado por alteração financeira obrigatória. A inclusão de viagem direta retroativa em período fechado tem revisão opcional. |
| RN09 | <a name="rn09"></a>A migração mantém a rastreabilidade do registro de origem ao destino, inclusive quando uma transformação muda a estrutura ou a contagem de tabelas. |
| RN10 | <a name="rn10"></a>Após cada alteração local de frota, serviço ou intervalo e cada exclusão por terceiro, avisar o Gestor Geral no aplicativo e por e-mail. Não duplicar aviso pelo mesmo evento. Na vacância, manter a entrega pendente. Vencimentos preventivos geram somente alertas no aplicativo do titular. |
| RN11 | <a name="rn11"></a>Toda operação interna se limita à empresa da conta. Vínculos entre registros, associações a grupos, consultas, arquivos, relatórios e notificações respeitam esse limite, inclusive quando a permissão abrange todas as unidades. |
| RN12 | <a name="rn12"></a>A gestão global de empresas limita-se às operações de F06. Uma empresa suspensa conserva seus dados e só volta a admitir acesso interno após reativação e início de nova sessão. |
| RN13 | <a name="rn13"></a>Verificar dependências e pendências por empresa ao ativar ou desativar módulos e seções. Nenhuma ativação concede permissões aos usuários. |
| RN14 | <a name="rn14"></a>Em toda criação, edição ou exclusão de registro veicular ou manutenção, registrar usuário, ação, alvo, instante e valores anteriores e posteriores. A exclusão é lógica e exige motivo e permissão específica. Conservar a auditoria também quando o próprio Gestor Geral excluir. |

<a name="prd-4"></a>

## 4. Modelo de dados

### 4.1 Entidades conceituais

Os conceitos abaixo orientam os vínculos e a preservação do histórico. O [TRD, § 4](./TRD.md#sgi-4) detalha sua representação.

| Entidade | Dados e vínculos principais |
|---|---|
| Empresa e unidade | Código imutável, nome, CNPJ, situação e estado do provisionamento. Uma matriz e suas filiais pertencem à empresa. A unidade identifica o município pelo catálogo do IBGE. |
| Módulo e seção | Catálogo com nível funcional e dependências por módulo ou seção. A ativação é registrada por empresa e respeita a RN13. |
| Identidade, conta e colaborador | Uma identidade de login pode ter contas locais independentes. Colaborador com unidade, setor da empresa e e-mail corporativo com revisão e confirmação individual quando exigido. A conta vincula identidade e colaborador dentro da empresa. |
| Grupo, permissão e designação | Grupos, ações e escopos por empresa ou unidade. Preservar o histórico de vínculos, as atribuições protegidas do Admin e a designação da matriz. |
| Cliente e projeto | Código, nome, classificação interna ou cliente, primeiro uso e identificação estável para consultas e rateios. |
| Veículo e catálogos | Placa e unidade por vigência, município, tipo e modalidade de propriedade independentes, documentos, vínculos de projetos por período e histórico de alterações. |
| Leitura de hodômetro | Valor manual, veículo, instante, autor e, se houver redução, leitura corrigida, confirmação e justificativa. |
| Solicitação e transporte | Autor, solicitante, tipo, origem, destino, datas de ida, previsão, prorrogação e fim, participantes, projetos, transportes por etapa, substituições e km diários por veículo e projeto. |
| Verba, complemento e prestação | Beneficiário, solicitação, valores solicitado, revisado, autorizado, complementado, utilizado e devolvido. Guardar decisões, justificativas e revisões da prestação. |
| Protocolo e itens | Autor, remetente, destinatário, itens, documento e anexos do envio, confirmação com autor e instante. |
| Manutenção e plano | Veículo, execução, nota, arquivo opcional, custo, composição, fornecedor, km ou aceite da exceção corretiva. Em preventiva, preservar base, intervalos e limites por plano. |
| Abastecimento | Referência do arquivo, identificação da linha, chave de reimportação, placa, instante, custo, leitura do condutor e decisões de conciliação, incluindo duplicidades. |
| Rateio, linha e versão | Primeiro mês aberto, custos excluídos e aceite, período, fontes, projetos, pesos, parcelas e ajustes. Versões confirmadas, revisões pendentes e par de arquivos. |
| Aviso, auditoria e arquivo | Evento, autor, instante, alterações, destinatário ou cargo em espera, canal, entrega, arquivos privados com estado de inspeção, histórico de acesso e consumo agregado. |
| Referência de migração e arquivo histórico | Origem, identificação legada, empresa de destino, unidade quando aplicável, registro de destino, transformação aplicada e associação aos arquivos migrados. |

### 4.2 Relacionamentos e migração

- Separar identidade autenticada de cadastro de colaborador. O Swagger não comprova vínculo direto entre os dois no Bubble. Não usar `Created By` como vínculo de titularidade, nem presumir unicidade de e-mail ou matrícula. Revisar correspondências ambíguas antes de atribuir contas a pessoas. Não migrar senhas.
- Preservar as ligações entre usuário solicitante, colaboradores envolvidos, projetos, veículos, protocolos, manutenções, verbas e arquivos. Não exigir conta para migrar colaboradores que não a tenham.
- Usar Swagger e inventário extraído como evidência do esquema exposto, não como fonte de verdade para permissões, regras de tela ou sequência dos fluxos.
- Nos ensaios futuros, exigir manifesto da origem, mapa de transformação, relatório de exceções e repetição sem duplicidades. Conciliar todas as diferenças do escopo. O guia `SGI-Bubble-Migration-Guide.md` deverá reunir o procedimento antes do primeiro ensaio completo.

### 4.3 Controle de acesso a dados

Validar empresa, situação, funcionalidade, ação, unidade e vínculo em cada acesso, inclusive a arquivos, exportações e entregas. Aplicar isolamento por linha no banco. Suspender o acesso imediatamente na empresa afetada. A atuação global obedece a F06. A retenção segue uma política centralizada por categoria. Prazos e condições de descarte aguardam validação antes de tratar dados reais.

<a name="prd-5"></a>

## 5. Operações de aplicação e integrações

| Área | Operações esperadas |
|---|---|
| Acesso | Confirmar a identidade por e-mail, ativar o vínculo, autenticar, recuperar senha, verificar mudanças de login e encerrar sessões. |
| Logística | Solicitar, devolver, corrigir, reenviar, criar diretamente, decidir, substituir transporte, registrar uso diário e encerrar a viagem. |
| Materiais | Gerar protocolo na aprovação e permitir às partes consultar o documento e os anexos do envio. Confirmar o recebimento como destinatário. |
| Colaboradores | RH autorizado e Admin mantêm os dados da pessoa. O Admin cria a conta em operação separada. |
| Financeiro | Decidir, complementar, registrar e corrigir o uso, registrar devoluções e verificar o próprio destino corporativo. Consultar versões com direito de leitura. |
| Registro Veicular | Manter veículo, placa, propriedade, município, unidade, projetos e documentos. Consultar histórico, excluir logicamente e auditar conforme autorização. |
| Manutenção Veicular | Registrar, corrigir, excluir logicamente e consultar serviços. Definir ciclos, lançar e corrigir hodômetro e consultar alertas conforme o perfil. |
| Rateio | Definir o primeiro mês, importar combustível, conciliar, editar, confirmar, revisar, exportar e distribuir o par de arquivos. |
| Administração da empresa | Gerir unidades, setores, usuários, grupos, membros, concessões, atribuições protegidas, clientes, projetos e catálogos veiculares. |
| Administração global | Cadastrar, provisionar, habilitar módulos, consultar consumo agregado e suspender ou reativar conforme F06. |
| Migração | Importar o acervo da empresa de origem e reconciliar registros, unidades, vínculos e arquivos com acesso autorizado conforme F05. |

O [TRD](./TRD.md) detalha contratos, validações, notificações e integração com o IBGE, o fornecedor de combustível, o Bubble e os serviços de autenticação, arquivos e e-mail.

<a name="prd-6"></a>

## 6. Requisitos de interface e experiência

A Biblioteca SGI, revisão visual 0.3, é a referência web aprovada para a v1. Os protótipos podem ser percorridos no [desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13037) e no [celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19569). Consultar os [fluxos por área](./TRD.md#sgi-16) e a [Biblioteca SGI no TRD](./TRD.md#sgi-18). Os atalhos de revisão e os dados de exemplo pertencem apenas ao protótipo.

1. Exibir em português brasileiro as datas, os valores em reais e as distâncias em km. Usar o horário de São Paulo. Tornar todos os fluxos operáveis em desktop e celular, com prioridade para solicitar, corrigir, acompanhar e confirmar recebimentos.
2. Login interno com código da empresa, e-mail e senha. Orientar sobre o OTP, o reenvio e a expiração. Explicar o alcance da redefinição de senha. Na suspensão ou perda de acesso, retirar as informações protegidas da tela. Informar a suspensão ao encerrar a sessão ou ao negar a entrada após validar o vínculo. Antes dessa validação, manter a resposta genérica.
3. Exibir um painel único com as ações habilitadas. Separar cadastro de pessoa, concessão de acesso, grupos e designações. Identificar o bloco protegido do Admin e as consequências de deixar a empresa sem Gestor Geral.
4. Apresentar projeto com código, nome e cliente ou “Interno”. Distinguir municípios homônimos pela UF. Mostrar atribuições por etapa e autoria da criação direta. Manter solicitação, protocolo e ação de recebimento em seus escopos.
5. Exibir estados independentes de viagem, decisão financeira, prestação e devolução. Diferenciar ausência de informação de zero. Mostrar valores autorizados, complementados, usados, devolvidos e o saldo.
6. Exibir serviços, intervalos, documentos e hodômetro por veículo. Distinguir alertas de vencimento de alterações locais. Solicitar aceite na corretiva sem km, confirmação da redução da leitura e justificativa da exclusão. Separar a trilha de auditoria do histórico comum.
7. No Rateio, mostrar efeitos do mês inicial, pendências com ação para correção, períodos sobrepostos, diferenças, versão vigente, revisão necessária e situação da entrega. Identificar em cada arquivo a versão que lhe deu origem.
8. Usar rótulos visíveis, foco de teclado, mensagens de erro junto aos campos, estados de carregamento, ausência de dados e nova tentativa. Preservar o preenchimento em falha recuperável. Não depender somente de cores. Cada confirmação é explícita. Avisos operacionais obrigatórios não admitem desativação.
9. Mostrar somente setores ativos em novas atribuições e manter o histórico visível. Para o veículo, apresentar tipo e propriedade em seletores independentes. No upload, informar a inspeção em andamento, a reprovação ou a nova tentativa. No link excepcional, indicar a data de expiração, permitir o login e explicar como proceder em caso de perda de acesso.
10. Aplicar os componentes da [§ 18](./TRD.md#sgi-18), com DM Sans e IBM Plex Mono locais. Conferir navegação pelo teclado, leitor de tela, foco, contraste, toque e adaptação às duas larguras antes de liberar as telas.

<a name="prd-7"></a>

## 7. Requisitos não funcionais e aceitação

As metas abaixo são critérios de aceitação. A previsão inicial é de até 80 usuários em produção, no plano pago. Medir com 100 usuários ativos simultâneos em pelo menos duas empresas, com 100.000 solicitações e 10.000 veículos no total. Esses volumes servem ao ensaio de carga.

| Indicador | Meta da v1 |
|---|---|
| Leitura e gravação comuns | p95 até 400 ms para leitura e 800 ms para gravação |
| Carregamento | LCP p75 até 2,5 s |
| Importação de combustível | p95 até 60 s para disponibilizar a prévia editável de 10.000 linhas |
| Documentos | p95 até 120 s para disponibilizar PDF e XLSX de uma versão de 10.000 linhas |
| Disponibilidade | Pelo menos 99,5% em cada mês civil |
| Recuperação | Banco em até 4 horas, com perda máxima de 15 minutos. Arquivos em até 8 horas, com exposição máxima de 24 horas. Copiar bytes e manifesto diariamente em repositório independente criptografado. Restaurar em ambiente isolado antes da liberação e trimestralmente. Validar região de contingência e locais de guarda autorizados. |
| Arquivos | Novos anexos de materiais, documentos de veículos e evidências de manutenção em PDF, JPG, JPEG ou PNG até 10 MB por arquivo. Preservar arquivos históricos independentemente dos limites de novos envios. Manter os novos anexos em quarentena privada até validar o conteúdo real, a assinatura do formato, o tipo e o tamanho no próprio SGI. Se a inspeção estiver indisponível, manter o item pendente e inacessível até nova tentativa. Recusar conteúdo divergente do formato permitido. Preservar o original ao otimizar uma prévia. |

### Privacidade, retenção e continuidade

Aplicar uma política central a todas as empresas. Preservar empresas e unidades suspensas. Manter frota, leituras, planos preventivos e manutenções durante o contrato e pelo prazo legal aplicável, registros financeiros e comprovantes pelos prazos fiscais e contábeis aplicáveis e auditoria pelo prazo do registro correspondente.

| Categoria | Prazo de referência aprovado |
|---|---|
| Erros técnicos e acessos à aplicação | Erros por 90 dias. Acessos por 6 meses conforme aplicabilidade legal. |
| Anexos temporários e CSV bruto | Temporários sem vínculo por 24 horas. CSV bruto por 90 dias após conciliação, preservando o necessário para rastrear e evitar duplicação. |
| Cópias independentes dos arquivos | Janela móvel inicial de 30 dias. |

Preservar evidências sujeitas a investigação ou obrigação de guarda. Antes do tratamento de dados reais, validar prazos legais e contratuais, exceções, locais de processamento e descarte por categoria conforme o [TRD § 4.8](./TRD.md#sgi-4-8).

### Cenários funcionais

Os IDs correspondem aos [cenários técnicos de aceitação](./TRD.md#sgi-13). Executar os fluxos com contas autorizadas e testar as respectivas negativas de acesso.

| ID | Cenário | Resultado verificável |
|---|---|---|
| A01 | <a name="a01"></a>Logística aprovada e verba pendente | A aprovação operacional pode ser comunicada. A decisão financeira é registrada e notificada separadamente, sem alterar a aprovação operacional. |
| A02 | <a name="a02"></a>Geração do protocolo na aprovação | Para Materiais e Pessoas e Materiais, o pedido enviado ou devolvido para correção ainda não tem protocolo. Ao aprová-lo, o Gestor Geral gera o protocolo mesmo com verba pendente. Se o próprio gestor criar a logística já aprovada, o protocolo fica disponível na criação. |
| A03 | <a name="a03"></a>Solicitante, passageiro, remetente e destinatário | O solicitante vê o pedido. Ser passageiro não dá acesso. Remetente e destinatário consultam o protocolo e seus anexos. Só o destinatário confirma. |
| A04 | <a name="a04"></a>Consulta e manutenção entre filiais da mesma empresa | Um gerente da filial A consulta pedidos de B e o histórico de um veículo de B. Só pode registrar ou atualizar manutenções desse veículo após sua transferência para A. O gerente de B mantém a consulta ao histórico após a transferência. O Gestor Geral pode operar a manutenção antes e depois dela. |
| A05 | <a name="a05"></a>Conta opcional e única por colaborador | Incluir colaborador sem conta em uma viagem. O Admin cria o acesso e o SGI rejeita uma segunda conta para a mesma pessoa na empresa. |
| A06 | <a name="a06"></a>Conta com dois grupos | Com a mesma conta, um gerente local da filial A que também integra o grupo de avaliação financeira consegue atualizar a manutenção de um veículo de A e avaliar uma verba. A tentativa de atualizar a manutenção de um veículo de B continua bloqueada. |
| A07 | <a name="a07"></a>Concessão e revogação de acesso | O administrador da empresa adiciona um gerente local ao grupo de avaliação financeira. Ao removê-lo desse grupo, o gerente perde a permissão de avaliar verbas se nenhum outro grupo a conceder e conserva as permissões de gerente local. Um usuário sem o papel de administrador da empresa tem ambas as operações de gestão de membros negadas. |
| A08 | <a name="a08"></a>Configuração de um grupo | O administrador da empresa cria um grupo, associa uma permissão existente e adiciona um usuário. Ao retirar a permissão do grupo, o usuário continua membro e perde o acesso à ação se nenhum outro grupo a conceder. O sistema impede a criação de permissões pelo administrador, a concessão direta a usuários e a delegação da autoridade de concessão. |
| A09 | <a name="a09"></a>Alteração veicular pelo gerente local | Ao salvar um novo intervalo de troca de óleo de um veículo de sua filial, o gerente local aciona um e-mail e uma notificação no aplicativo para o Gestor Geral. Repetir a verificação ao atualizar uma manutenção. Uma tentativa de alterar o intervalo de um veículo de outra filial é negada e não gera aviso de alteração. |
| A10 | <a name="a10"></a>Reinício de um serviço preventivo | Troca de óleo executada em 10/06/2026 aos 49.000 km, com 6 meses e 10.000 km de intervalo, vence em 07/12/2026 ou aos 59.000 km. Alertar em 07/11/2026 ou aos 58.000 km, o que ocorrer primeiro. Manter o ciclo dos freios. |
| A11 | <a name="a11"></a>Preventiva por km, data e configuração | Com configuração padrão, lançamento manual autorizado de km faz um veículo passar de 1.200 para 850 km restantes e exibe o alerta ao gestor. Testar também prazo por data e limites personalizados. O vencimento, por si só, gera alerta apenas no aplicativo. |
| A12 | <a name="a12"></a>Abastecimento sem projeto | Buscar projeto pela logística do dia, depois pelo cadastro. Se continuar sem projeto, impedir confirmação até ajuste na prévia. |
| A13 | <a name="a13"></a>Placa desconhecida no CSV | O Gestor Geral localiza o abastecimento sinalizado, seleciona o veículo correto e vê na mesma prévia a distribuição por projeto correspondente, sem precisar reimportar o arquivo. |
| A14 | <a name="a14"></a>Reimportação do mesmo CSV | Após corrigir o veículo de um abastecimento na prévia, o gestor importa novamente o arquivo original. O veículo selecionado é preservado, a quantidade de abastecimentos permanece a mesma e o custo entra uma única vez no rateio. |
| A15 | <a name="a15"></a>Possível duplicidade entre arquivos | Um CSV semanal e um mensal têm registros em comum. Ao confirmar duplicidade, contar um custo. Ao indicar eventos distintos, contar dois. |
| A16 | <a name="a16"></a>Competência e relatórios | O uso efetivo da verba de 30/01 a 02/02 entra em janeiro. Conferir as parcelas da prévia confirmada, da tela, do PDF e do XLSX. Uma revisão conserva a versão anterior. |
| A17 | <a name="a17"></a>Fechamento entre meses | Uma viagem devolvida de 30/01 a 02/02 bloqueia ambos os meses. Após aprovação, decisão ou prestação pendente bloqueia somente janeiro. Liberar a verba após prestação válida ou reprovação. |
| A18 | <a name="a18"></a>Relatórios parciais e sobrepostos | Confirmar 01–15/01 e 16–31/01 fecha janeiro. Confirmar adicionalmente 10–20/01 exibe os dias de sobreposição e eventuais divergências. Cada relatório conserva sua versão vigente. |
| A19 | <a name="a19"></a>Verba retroativa | Nova viagem direta em janeiro já fechado gera aviso sem modificar o relatório. Ao optar pela revisão, incluir uma vez o valor usado informado pelo Financeiro. |
| A20 | <a name="a20"></a>Distribuição por projeto | R$ 300 de uso efetivo entre dois projetos começam em R$ 150 para cada. R$ 900 de manutenção entre três começam em R$ 300 para cada. Um abastecimento de R$ 200 com 80 km em A e 20 km em B no dia resulta em R$ 160 e R$ 40. |
| A21 | <a name="a21"></a>Retomada de pedido migrado | No primeiro dia, o solicitante abre o pedido devolvido no Bubble, vê o aviso de projeto ausente, informa o projeto e reenvia o mesmo pedido à matriz com o histórico preservado. |
| A22 | <a name="a22"></a>Migração de registros e anexos para uma empresa | Reconciliar 100% do acervo em escopo com a mesma empresa de destino. Conferir o mapa de unidades e os vínculos de origem para distinguir matriz e filiais. Abrir anexos vinculados com uma conta autorizada dessa empresa e verificar a negativa para uma conta de outra empresa. Repetir o lote preserva registros e vínculos sem duplicação. |
| A23 | <a name="a23"></a>Consulta a um rateio fechado no legado | Um usuário autorizado a consultar relatórios seleciona um período anterior à migração e abre o relatório correspondente em modo de leitura. O período, a distribuição por projeto e os valores apresentados coincidem com o fechamento original no Bubble. |

### Cenários de isolamento e administração global

| ID | Cenário | Resultado verificável |
|---|---|---|
| A24 | <a name="a24"></a>Empresa com matriz e duas filiais | O superadministrador vê uma empresa no cadastro global. O administrador dessa empresa gerencia suas três unidades internamente. |
| A25 | <a name="a25"></a>Conta e grupos em empresas distintas | Com empresas A e B, o sistema recusa associar a conta de um colaborador de A à empresa B ou a um grupo de B. O administrador de A consegue gerir grupos de A e tem negada a gestão de usuários e grupos de B. |
| A26 | <a name="a26"></a>Operação e arquivos entre empresas | Com permissões equivalentes em A e B, o gestor de A vê apenas sua frota e seus pedidos. O sistema nega a consulta direta a um pedido de B, a alteração de um veículo de B e a abertura de um anexo ou relatório de B. Ao criar um pedido em A, o sistema recusa vincular veículo ou colaborador de B. |
| A27 | <a name="a27"></a>Relatórios e destinatários | Confirmar e revisar um rateio de A. Enviar o par de cada versão somente ao destino corporativo verificado do Financeiro com conta ativa, verificada e habilitada para login em A, inclusive sem sessão aberta. Excluir quem não tem acesso em A, mesmo que tenha conta em B. Exigir OTP próprio para cada titular, inclusive em caixa compartilhada. Trocar o destino invalida a confirmação antiga. |
| A28 | <a name="a28"></a>Limites do superadministrador | Pela permissão global, cadastrar uma empresa e alterar seu nome e CNPJ. Verificar a negativa ao tentar consultar um relatório interno, alterar um veículo, gerir membros de um grupo ou atribuir-se acesso interno. O administrador da empresa não pode conceder a permissão global. A exclusão da empresa é negada tanto ao superadministrador quanto ao administrador da empresa. |
| A29 | <a name="a29"></a>Suspensão com sessões ativas | Abrir duas sessões de A e uma de B. Suspender A com as três em uso. As duas sessões de A são encerradas imediatamente. Uma consulta em tela já aberta, o envio de uma alteração e um novo acesso a A são negados. A sessão de B continua consultando e gravando normalmente. |
| A30 | <a name="a30"></a>Reativação | Reativar A pelo superadministrador. As sessões encerradas continuam inválidas. Ao entrar novamente, um usuário autorizado de A encontra os mesmos registros, históricos, anexos e permissões. Conferir que a sessão de B segue ativa. |

### Cenários de dependências funcionais

| ID | Cenário | Resultado verificável |
|---|---|---|
| A31 | <a name="a31"></a>Módulos de nível 1 isolados | Em configurações separadas, usar somente Registro Veicular para cadastrar um veículo, registrar sua propriedade e consultar seus documentos, e somente RH para cadastrar um colaborador sem conta. A ativação isolada do Financeiro é aceita sem exigir Logística nem a seção Controle de Gastos de Logística. |
| A32 | <a name="a32"></a>Manutenção Veicular | Ao adicionar Manutenção a uma empresa sem outros módulos, Registro Veicular fica ativo. Um usuário autorizado registra uma preventiva ou corretiva em veículo da empresa sem precisar de Logística. Manutenção não pode operar com Registro Veicular inativo. |
| A33 | <a name="a33"></a>Gestão de Solicitações de Logística | Ao adicionar Logística a uma empresa sem outros módulos, ficam disponíveis Registro Veicular, RH com Cadastro de Colaboradores e Financeiro com Controle de Gastos de Logística. Verificar que Logística não opera se faltar Registro Veicular ou qualquer uma das duas seções obrigatórias. As demais seções de RH e Financeiro podem continuar inativas. A configuração de outra empresa permanece como estava. |
| A34 | <a name="a34"></a>Uso das seções habilitadas com Logística | Um solicitante autorizado inclui um colaborador da empresa sem conta em um pedido com verba. O Gestor Geral aprova a logística e seleciona um veículo cadastrado. Só um usuário com permissão financeira decide a verba individual. A habilitação da seção não dá essa permissão ao solicitante. |

### Cenários complementares de produto

| ID | Cenário | Resultado verificável |
|---|---|---|
| A35 | <a name="a35"></a>RH e Admin | Ambos mantêm colaboradores. Com RH desativado, o Admin continua a fazê-lo. Rejeitar a criação de usuário pelo RH. Conferir a carga de sete setores, a gestão pelo Admin e a proteção do Financeiro. |
| A36 | <a name="a36"></a>Administração protegida | Impedir perda do último Admin e edição do bloco protegido. Auditar a nomeação. Ao desativar um grupo, manter direitos vindos dos demais. |
| A37 | <a name="a37"></a>Vacância | Retirar o titular sem substituto. Uma alteração local fica com dois avisos pendentes até a nomeação de um titular da matriz. O Admin não assume a decisão. |
| A38 | <a name="a38"></a>Classificação de projetos | Aceitar o mesmo código para dois clientes e um interno. Recusar duplicatas no mesmo escopo, cliente com “Interno” marcado e mudança de classificação após uso. |
| A39 | <a name="a39"></a>Localidades e catálogos | Selecionar município e UF pelo IBGE. Editar a sugestão do veículo sem alterar a unidade. Tipos e propriedade só mudam na própria empresa. Aceitar as 63 combinações iniciais e cruzar novas opções com todas as demais do outro catálogo. |
| A40 | <a name="a40"></a>Autoria e protocolo | Indicar outro remetente. Identificar o Gestor Geral e avisar as partes nos dois canais, exceto o autor. Liberar somente os anexos do envio pelo protocolo. |
| A41 | <a name="a41"></a>Veículos por etapa | Trocar o veículo antes e durante a viagem. Exigir motivo e preservar 30 km em A e 80 km em B no mesmo dia e projeto. |
| A42 | <a name="a42"></a>Fim da viagem | Testar fim previsto, prorrogação e antecipação. Sem previsão, completar pela Logística ou pelo Rateio e conferir a mesma data. |
| A43 | <a name="a43"></a>Prestação por beneficiário | Exigir motivo em ajuste e reprovação. Exigir prestação em uso total e aceitar zero. Usar R$ 85 de R$ 100 autorizados e fechar com R$ 15 por devolver. |
| A44 | <a name="a44"></a>Complemento e correção | Para R$ 110 de uso e R$ 100 autorizados, exigir R$ 10 adicionais. Corrigir o uso e exigir revisão de cada relatório atingido. |
| A45 | <a name="a45"></a>Referência e correção | Sem histórico, exigir data e km manuais. A partir de 31/01/2028, um mês vence em 01/03/2028. Exigir correção vinculada e confirmada ao reduzir o hodômetro. |
| A46 | <a name="a46"></a>Corretiva sem km | Exigir nota e custo, aceitar ausência do arquivo. Apenas a corretiva admite km ausente com justificativa e aceite explícito do aviso de risco. |
| A47 | <a name="a47"></a>Trilha de alterações | Criar, editar e excluir veículo e serviço. Conferir quem fez, o que mudou e quando. Impedir consulta do log por quem só lê histórico comum. |
| A48 | <a name="a48"></a>Exclusão delegada | Separar os direitos de exclusão. Com terceiro como autor, avisar o Gestor Geral pelos dois canais. Na própria exclusão, somente registrar a auditoria. |
| A49 | <a name="a49"></a>Veículo atribuído | Impedir exclusão antes de substituir ou liberar. Permitir reaproveitar placa liberada e conciliar a placa antiga pelo instante do abastecimento. |
| A50 | <a name="a50"></a>Primeiro mês | Antes da configuração, aceitar serviço passado. Exigir mês para a prévia e aceite dos custos excluídos, com quantidade e total. |
| A51 | <a name="a51"></a>Revisão sobreposta | Com 01–15/01 e 10–20/01 confirmados, lançar serviço dia 12 no mês ainda aberto. Exigir duas revisões. Repetir após correção financeira e exclusão. |
| A52 | <a name="a52"></a>Pesos e centavos | Com km conhecidos somando zero, exigir divisão manual. Em três partes iguais de R$ 100,01, distribuir R$ 33,34, R$ 33,34 e R$ 33,33 por código e identificador. |
| A53 | <a name="a53"></a>Entrega excepcional | Se o par não couber, baixar apenas os dois arquivos autorizados após login. Bloquear acesso de terceiro, link vencido e destinatário que mudou de setor. Validar os limites de transporte e negar acesso exatamente 168 horas após a emissão, inclusive na retomada de um download. |
| A54 | <a name="a54"></a>Limites e privacidade | Aceitar anexos válidos de 10 MB e recusar um byte a mais. A plataforma só vê métricas agregadas e alertas. Simular validação pendente, recusa de conteúdo incompatível e os patamares de 70%, 85% e 95%. |
| A55 | <a name="a55"></a>Senha e OTP | Recusar senha curta ou sem letra ou número. Exigir o segundo passo administrativo. Verificar expiração, tentativas, reenvio e uso único. Aceitar o mínimo com letras e números, sem exigir símbolos ou diferença de caixa. |
| A56 | <a name="a56"></a>Alcance da revogação | Expirar sessões nos dois limites. Redefinir a senha encerra sessões em A e B. Trocar o login de A preserva B. |
| A57 | <a name="a57"></a>Acervo aberto | Conciliar cadastros, guardar previsões originais, recalcular ciclos ativos e exigir prestação da verba aberta sem valor utilizado conhecido. |
| A58 | <a name="a58"></a>Operação | Medir a carga e as metas, restaurar banco e arquivos separadamente e bloquear a abertura de objetos incoerentes. Demonstrar os limites de 4 h e 15 min para o banco e 8 h e 24 h para os arquivos, os alertas e a restauração trimestral. |
| A59 | <a name="a59"></a>Transição | Na migração futura, documentar dois ensaios completos, repetição, reversão medida e janela com 30% de margem. Comprovar conciliação integral, autorização de Marconi Vital e Bubble somente para leitura após a transição. |
| A60 | <a name="a60"></a>Ativação do Rateio | Exigir somente Registro Veicular e Financeiro. Bloquear desativação com operação pendente ou dependência ativa e preservar o histórico. |

<a name="prd-8"></a>

## 8. Stack tecnológica

| Camada | Situação |
|---|---|
| Frontend | Aplicação web responsiva em Next.js e TypeScript com Tailwind CSS e shadcn/ui, conforme a Biblioteca SGI 0.3. |
| Hospedagem | Vercel, com prioridade para São Paulo. Domínio próprio somente na preparação para produção. Marconi Vital define o nome e controla os acessos ao DNS. |
| Autenticação | Supabase Auth com verificação de vínculo e acesso administrativo conforme F04. |
| Banco de dados | Supabase PostgreSQL, com isolamento por empresa. |
| Arquivos | Supabase Storage privado, com cópia diária independente. |
| Tarefas assíncronas | Supabase Queues, Cron e Edge Functions em Deno para coordenar avisos e entregas. Gerar PDF e XLSX separadamente a partir de cada versão confirmada, condicionado ao ensaio da § 7. |
| E-mail | SMTP da Brevo para o Supabase Auth. Para OTP do SGI, notificações e relatórios, usar a API transacional da Brevo via HTTPS nas Edge Functions. Usar um remetente comum verificado no plano gratuito. Somente depois da contratação do plano pago, separar os remetentes verificados por finalidade. Usar `acesso@` para ativação, verificação, OTP e recuperação, `notificacoes@` para avisos operacionais e `relatorios@` para o par de relatórios ou seu link. |
| Monitoramento | Sentry para erros, Better Stack para disponibilidade externa, Vercel para execução, Supabase para banco, autenticação e arquivos e Brevo para entregas. Restringir dados e escalar incidentes a Marconi Vital conforme [TRD § 14.2](./TRD.md#sgi-14-2). |
| Testes e entrega | Critérios da seção 7 e do TRD, §§ 10, 13 e 14. Marconi Vital decide sobre desenvolvimento, infraestrutura, migração, deploy e reversão. |

**Desenvolvimento.** Usar somente o projeto Supabase `sgi-dev` nesta fase. Testar cada branch localmente, integrar em `develop` e validar novamente em nuvem na Vercel Preview antes de promover para `main`. Manter Vercel, Supabase e Brevo nos planos gratuitos, dentro da elegibilidade e dos limites de cada serviço. Usar infraestrutura local e dados fictícios quando preciso. Manter endereços de teste isolados, sem configurar domínio próprio ou DNS de produção.

**Início dos testes com usuários reais.** Somente nesse marco contratar Vercel Pro, Supabase Pro com recuperação pontual do banco (PITR) e plano transacional pago do Brevo. Dimensionar pelas medições, separar os ambientes e validar a proteção dos dados antes de liberar o acesso. O piloto é uma fase controlada de `sgi-dev`, com testes destrutivos suspensos e acesso restrito. Criar `sgi-prod` como projeto Supabase separado apenas na preparação da publicação, sem terceiro projeto de homologação. O domínio próprio e a migração têm marcos independentes.

**Incidentes.** Acionar Marconi Vital em caso de indisponibilidade, qualquer divergência financeira, última cópia válida com mais de 24 horas, entrega elegível aguardando mais de 15 minutos ou taxa de respostas HTTP 5xx superior a 1% por 5 minutos. Excluir do tempo de espera elegível os avisos que aguardam titular ou confirmação do endereço. Proteger a telemetria contra exposição de credenciais e dados pessoais.

**Produção e migração.** Na preparação para produção, Marconi Vital define o nome e os acessos ao DNS e valida certificados, remetentes, cookies e retornos de autenticação. A migração futura segue os ensaios e a autorização de F05.

<a name="prd-9"></a>

## 9. Fora de escopo ou adiado na v1

- Solicitação e aprovação prévias de corretiva, checklists de retirada e devolução, preenchimento por terceiros ou links de checklist.
- Atualização automática do hodômetro a partir de CSV, serviço ou uso na Logística.
- Outras seções de RH e Financeiro e fluxos completos de outros setores.
- Pagamentos, cobrança de assinaturas, execução bancária de devoluções, sincronização contínua com o Bubble, pesquisa de endereços por Maps e roteirização.

<a name="prd-10"></a>

## 10. Definições encaminhadas ao TRD

| Referência | Definição consolidada | Onde conferir |
|---|---|---|
| QA06 | Catálogo de permissões, grupos iniciais, atribuições protegidas, designação do Gestor Geral e escopos da plataforma e de cada empresa. | [TRD § 6](./TRD.md#sgi-6) e [§ 8.4](./TRD.md#sgi-8) |
| QA08 | Metas, ensaios, transição, responsável e recuperação. | [TRD § 10](./TRD.md#sgi-10), [§ 14](./TRD.md#sgi-14) e [decisões da § 17](./TRD.md#sgi-17) |

As [19 respostas de 13/12/2026](./specs/SPEC_INDEX.md#decisoes) estão incorporadas à revisão 0.4. O índice aponta as especificações e as evidências de cada decisão. O [registro de arquitetura](../architecture-decisions.md#sgi-04) reúne as consequências técnicas. As condições de validação futura permanecem nos critérios de aceite.
