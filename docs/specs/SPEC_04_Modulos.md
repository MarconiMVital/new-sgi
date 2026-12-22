# Ativação de módulos e proteção das operações pendentes

**Stage:** 2<br>
**Depends on:** [Cadastro global, primeiro Admin e suspensão](./SPEC_03_Empresas.md)<br>
**Source:** [PRD § 2](../PRD.md#prd-2) · [PRD F06](../PRD.md#f06) · [PRD § 7](../PRD.md#prd-7) · [RN11](../PRD.md#rn11), [RN12](../PRD.md#rn12), [RN13](../PRD.md#rn13) · TRD [§ 4.2](../TRD.md#sgi-4-2), [§ 5.7](../TRD.md#sgi-5-7), [§ 6.3](../TRD.md#sgi-6-3), [§ 8.0](../TRD.md#sgi-8-0), [§ 8.6](../TRD.md#sgi-8-6) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-10502) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-14563) · [Índice](./SPEC_INDEX.md#fluxo-04)

## 1. Business Rules

1. Aplicar a configuração de `activations` por empresa em uma alteração única com os pré-requisitos. Manter as outras seções e todas as concessões internas existentes.
2. Permitir Registro Veicular, RH ou Financeiro de forma independente. Manutenção Veicular exige Registro Veicular.
3. Logística exige Registro Veicular, RH com Cadastro de Colaboradores e Financeiro com Controle de Gastos de Logística. Aplicar essas dependências mesmo em pedidos sem verba ou só de materiais.
4. Rateio exige Registro Veicular e Financeiro. Aceitar as fontes disponíveis sem exigir Logística, Manutenção ou a seção Controle de Gastos de Logística.
5. Bloquear a retirada de um pré-requisito em uso ou de funcionalidade necessária a pedido, viagem, recebimento, decisão, prestação ou revisão obrigatória em aberto. A devolução de dinheiro ainda não registrada, por si só, não bloqueia a retirada.
6. Preservar o histórico na desativação. Manter o cadastro de colaboradores e a gestão de setores pelo Admin mesmo com RH desativado. Não recriar os setores e catálogos ao ativar ou reativar um módulo.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Somente o Superadmin configura os módulos contratados. Exibir a dependência ou o tipo de impedimento sem revelar registros internos.
- Revalidar funcionalidade, seção e autorização da pessoa a cada ação. A habilitação não concede permissões.

## 3. Acceptance Criteria

O [registro de implementação e validação](../modulos.md) identifica as evidências do configurador, os contratos das fontes de pendência e os cenários operacionais que dependem de outras SPECS.

- [ ] [**A31**](../PRD.md#a31) · Em três empresas distintas, cadastrar veículo e consultar documentos só com Registro Veicular, cadastrar colaborador só com RH e habilitar Financeiro sozinho sem Controle de Gastos de Logística.
- [ ] [**A32**](../PRD.md#a32) · Ativar Manutenção em empresa vazia habilita Registro Veicular. É possível registrar serviço sem Logística. Desligar isoladamente Registro Veicular falha.
- [x] [**A33**](../PRD.md#a33) · Ativar Logística habilita os três pré-requisitos e não altera seções não relacionadas nem a empresa B. Omitir qualquer pré-requisito impede a operação.
- [ ] [**A34**](../PRD.md#a34) · Um solicitante inclui passageiro sem login, o Gestor Geral atribui veículo e o solicitante não recebe o direito de decidir a verba.
- [ ] [**A60**](../PRD.md#a60) · Ativar apenas Rateio com as dependências mínimas permite prévia só com combustível após configurar o mês inicial.
- [ ] [**A60**](../PRD.md#a60) · Tentar remover uma dependência ativa, uma seção com prestação pendente ou a função de revisão em uso conserva a configuração anterior e informa o impedimento.
- [ ] [TRD § 8.0](../TRD.md#sgi-8-0) · Com as demais obrigações concluídas, pendência isolada de devolução externa não gera bloqueio operacional. O histórico é preservado.
- [ ] [**A35**](../PRD.md#a35) · Desativar RH mantém os setores da empresa disponíveis ao Admin, inclusive os que adicionou. Reativar a seção não duplica o Financeiro nem reativa um setor desativado.

## 4. Open Questions

None.
