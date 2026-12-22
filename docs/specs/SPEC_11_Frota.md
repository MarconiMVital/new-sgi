# Cadastro, transferência e documentos de veículos

**Stage:** 4<br>
**Depends on:** [Clientes, projetos, municípios e catálogos veiculares](./SPEC_08_Cadastros.md), [Anexos privados de materiais, veículos e manutenções](./SPEC_09_Arquivos.md), [Navegação, formulários e estados acessíveis](./SPEC_10_Interface.md)<br>
**Source:** [PRD F02](../PRD.md#f02) · [PRD § 4](../PRD.md#prd-4) · [PRD § 7](../PRD.md#prd-7) · [RN05](../PRD.md#rn05), [RN10](../PRD.md#rn10), [RN11](../PRD.md#rn11), [RN14](../PRD.md#rn14) · TRD [§ 4.3](../TRD.md#sgi-4-3), [§ 5.5](../TRD.md#sgi-5-5), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.0](../TRD.md#sgi-8-0), [§ 8.4](../TRD.md#sgi-8-4), [§ 12.1](../TRD.md#sgi-12-1), [§ 12.2](../TRD.md#sgi-12-2) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15037) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15027) · [Índice](./SPEC_INDEX.md#fluxo-11)

## 1. Business Rules

1. Associar `vehicles` a uma unidade e modalidade de propriedade da empresa. Registrar placa, marca e modelo no novo cadastro. Usar os catálogos ativos. Admitir veículo sem projeto e, quando houver vínculo, selecionar o projeto existente pelo identificador.
2. Sugerir o município da unidade na criação. Permitir edição independente. Transferir a unidade sem substituir o município do veículo.
3. Restringir a placa normalizada a um veículo ativo por empresa. Preservar `vehicle_history` com início inclusivo e fim exclusivo e `vehicle_projects` com dias inclusivos, sem sobreposição para o mesmo par.
4. Registrar as versões em `vehicle_documents` com nome, arquivo e ano de referência quando aplicável. Preservar as anteriores no histórico mesmo após transferência.
5. Filtrar os veículos ativos por placa, unidade, município, projeto, cliente ou classificação interna. Considerar os mesmos direitos nos resultados e nas contagens.
6. Exigir modalidade de propriedade ativa. O tipo é opcional. Quando informado, aceitar qualquer modalidade ativa para qualquer tipo ativo da empresa. Alterar um campo não substitui nem restringe o outro. Aplicar a quarentena da § 12.2 aos novos documentos.
7. Aplicar RN10 pela unidade da conta autora no commit. Uma conta de filial que conclui uma alteração avisa o Gestor Geral inclusive ao editar o veículo de outra unidade ou transferir B→A. Uma conta da matriz registra apenas a auditoria. Conservar as obrigações de aplicativo e e-mail durante vacância.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Com `fleet.read`, o Gestor Geral e o gerente local consultam frota, histórico e documentos de todas as unidades da empresa. Exigir `fleet.write` para criar, editar, transferir e manter documentos.
- Revalidar a unidade atual para cada gravação de serviço com escopo local. O cadastro do veículo não concede `fleet.delete`, `service.write` ou `meter.write`.

## 3. Acceptance Criteria

Consultar a [matriz de execução por ambiente](../evidencias/frota/aceite.md) e os [contratos da frota](../frota.md). O fechamento dos itens de release depende do smoke autenticado na Preview integrada.

- [ ] [**A31**](../PRD.md#a31) · Com apenas Registro Veicular habilitado, cadastrar um veículo com unidade e propriedade, sem projeto, e consultar o documento. Ausência de unidade ou propriedade impede salvar.
- [ ] [**A39**](../PRD.md#a39) · Alterar o município sugerido do veículo não muda a unidade. Transferir o veículo de B para A conserva o município escolhido e registra as duas unidades na sequência correta.
- [ ] [**A04**](../PRD.md#a04) · Os gerentes de A e B consultam os mesmos documentos antes e depois da transferência. O gerente de A com direitos locais só consegue atualizar o serviço depois dela.
- [ ] [**A04**](../PRD.md#a04) · Na transferência de B para A, uma edição de manutenção já aberta pelo gerente de B é recusada ao salvar. O Gestor Geral ainda consegue gravar.
- [ ] [**A38**](../PRD.md#a38) · Projetos de código igual mostram nome e cliente ou “Interno”. Os filtros de cliente e interno retornam os veículos vinculados ao identificador escolhido.
- [ ] [TRD § 8.0](../TRD.md#sgi-8-0) · Duplicar a placa normalizada na mesma empresa é recusado. A mesma placa em outra empresa é aceita sem misturar resultados.
- [ ] [**A49**](../PRD.md#a49) · Com placa liberada e reaproveitada às 14h, a consulta histórica às 13h59 aponta o primeiro veículo e a das 14h aponta o segundo.
- [ ] [TRD § 4.3](../TRD.md#sgi-4-3) · Repetir o vínculo do mesmo projeto em período que contém o último dia da vigência anterior é recusado. Iniciar no dia seguinte é aceito.
- [ ] [**A47**](../PRD.md#a47) · Atualizar o certificado mantém nome, ano e arquivo anterior acessíveis no histórico, registra o autor e não sobrescreve os bytes da primeira versão.
- [ ] [**A26**](../PRD.md#a26) · Selecionar projeto, propriedade, documento ou unidade de outra empresa é recusado inclusive por acesso direto.
- [ ] [**A39**](../PRD.md#a39) · Permitir as 63 combinações iniciais e qualquer combinação válida com opções adicionadas. Manter a propriedade ao trocar o tipo e o tipo ao trocar a propriedade. Aceitar cadastro sem tipo, recusar sem propriedade.
- [ ] [**A54**](../PRD.md#a54) · Documento veicular em inspeção não fica disponível no histórico. Uma reprovação não apaga versão anterior já aceita.

## 4. Open Questions

None.
