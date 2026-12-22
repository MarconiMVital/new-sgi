# Unidades, setores e colaboradores

**Stage:** 2<br>
**Depends on:** [Ativação de módulos e proteção das operações pendentes](./SPEC_04_Modulos.md)<br>
**Source:** [PRD F04](../PRD.md#f04) · [PRD § 4](../PRD.md#prd-4) · [PRD § 5](../PRD.md#prd-5) · [RN01](../PRD.md#rn01), [RN05](../PRD.md#rn05), [RN11](../PRD.md#rn11) · TRD [§ 4.2](../TRD.md#sgi-4-2), [§ 5.3](../TRD.md#sgi-5-3), [§ 6.2](../TRD.md#sgi-6-2), [§ 6.3](../TRD.md#sgi-6-3), [§ 7.6](../TRD.md#sgi-7-6), [§ 8.0](../TRD.md#sgi-8-0), [§ 8.4](../TRD.md#sgi-8-4), [§ 8.6](../TRD.md#sgi-8-6), [§ 11.2](../TRD.md#sgi-11-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=98-10751) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=98-15164) · [Índice](./SPEC_INDEX.md#fluxo-05)

## 1. Business Rules

1. Manter uma única matriz e filiais próprias em `units`. Preservar o vínculo de cada pessoa com a unidade e o setor da mesma empresa.
2. Exigir nome, unidade e setor no cadastro comum de `employees`. O provisionamento inicial tem os campos reduzidos de F06. No Financeiro, exigir e-mail corporativo válido e tratar a verificação separadamente.
3. Usar os setores da própria empresa em `departments`. Disponibilizar essas referências antes do primeiro cadastro comum, inclusive sem RH. O formulário não edita o indicador `is_finance`.
4. Manter colaboradores com ou sem conta. Criar ou editar a pessoa não cria credencial, vínculo com grupo, ativação de login ou entrega de relatório.
5. Disponibilizar para seleção em viagem também colaboradores sem conta. Restringir a seleção de destinatários de materiais a contas elegíveis.
6. Provisionar uma vez por empresa os setores Administrativo, Diretoria, Financeiro, Recursos Humanos, Frotas e Logística, Operações e Almoxarifado. Comercial não faz parte do padrão.
7. Permitir ao Admin cadastrar e desativar setores da própria empresa. Proteger o identificador estável do Financeiro, sem permitir desativá-lo ou transferir o marcador. Um nome de setor ou grupo não concede acesso.
8. Listar somente opções ativas para novas atribuições, preservar os vínculos históricos e nunca realocar pessoas automaticamente. Mudanças de setor ou destino exigem reavaliação das entregas pendentes e autorizações individuais.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- A administração de unidades cabe ao Admin. Para colaboradores, o Admin tem a mesma capacidade de cadastro, consulta e edição do RH autorizado, inclusive com o módulo de RH indisponível.
- O RH depende da seção Cadastro de Colaboradores e de `employee.read` ou `employee.write` conforme a ação. Nenhuma dessas ações cria usuários.
- O solicitante só vê os dados mínimos necessários para selecionar colegas na própria empresa.
- Somente o Admin gerencia os setores. O RH autorizado seleciona um setor da empresa ao manter o colaborador, sem acesso à manutenção do catálogo.

## 3. Acceptance Criteria

O [registro de implementação e validação](../colaboradores.md) identifica o que foi exercitado no diretório e as jornadas que dependem das SPECs 06, 07, 12, 25 e 26.

- [x] [TRD § 8.0](../TRD.md#sgi-8-0) · Sem o módulo de RH, o Admin encontra os setores provisionados para a empresa. Gravar o cadastro com setor de outra empresa ou tentar editar o indicador de Financeiro pelo formulário é recusado.
- [x] [**A24**](../PRD.md#a24) · O Admin cria duas filiais com nomes e municípios do IBGE e altera uma delas. A empresa continua com uma única matriz. Uma tentativa de criar a segunda matriz é recusada.
- [ ] [**A05**](../PRD.md#a05) · Cadastrar uma pessoa sem conta e incluí-la em viagem funciona sem enviar convite ou conceder acesso.
- [x] [**A35**](../PRD.md#a35) · Com a seção ativa, Admin e RH autorizado salvam os mesmos campos e recebem as mesmas validações. Nenhum dos dois formulários cria usuário implicitamente.
- [x] [**A35**](../PRD.md#a35) · Desabilitar RH em empresa sem dependência ativa preserva ao Admin o acesso aos colaboradores. O perfil apenas de RH perde esse acesso.
- [x] [**A35**](../PRD.md#a35) · Uma conta apenas de RH não cria usuários, mesmo tentando a operação de acesso diretamente.
- [x] [**A25**](../PRD.md#a25) · Informar unidade ou setor de B no cadastro de A impede a gravação. Tentar criar uma segunda matriz na mesma empresa também falha.
- [x] [**A27**](../PRD.md#a27) · Cadastrar alguém no Financeiro sem endereço válido falha. Com endereço e sem conta, a pessoa continua fora da distribuição de relatórios.
- [x] [TRD § 8.4](../TRD.md#sgi-8-4) · Alterar a unidade de pessoa que ocupava a função exclusiva da matriz reavalia sua elegibilidade e registra vacância quando a perde.

### Gestão de setores

- [x] [**A35**](../PRD.md#a35) · Sem RH, a lista inicial contém exatamente os sete setores, com Almoxarifado e sem Comercial. Repetir o provisionamento não duplica a lista.
- [x] [TRD § 5.3](../TRD.md#sgi-5-3) · O Admin cria e desativa um setor da própria empresa. O setor inativo permanece no histórico e não pode ser atribuído a um novo colaborador. O RH não consegue criá-lo nem desativá-lo.
- [x] [TRD § 8.4](../TRD.md#sgi-8-4) · Recusar desativação do Financeiro, alteração do indicador protegido e uso de setor de outra empresa. Um nome semelhante não inclui a pessoa na distribuição.
- [ ] [**A27**](../PRD.md#a27) · Tirar uma pessoa do Financeiro impede os próximos envios e downloads excepcionais desse vínculo sem afetar outra pessoa na mesma caixa.

## 4. Open Questions

None.
