# Clientes, projetos, municípios e catálogos veiculares

**Stage:** 2<br>
**Depends on:** [Grupos, bloco do Admin e designação do Gestor Geral](./SPEC_07_Permissoes.md)<br>
**Source:** [PRD § 2](../PRD.md#prd-2) · [PRD F04](../PRD.md#f04) · [PRD § 4](../PRD.md#prd-4) · [RN05](../PRD.md#rn05), [RN11](../PRD.md#rn11) · TRD [§ 4.3](../TRD.md#sgi-4-3), [§ 5.3](../TRD.md#sgi-5-3), [§ 6.2](../TRD.md#sgi-6-2), [§ 8.0](../TRD.md#sgi-8-0), [§ 9.1](../TRD.md#sgi-9-1) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-15640) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=99-14908) · [Índice](./SPEC_INDEX.md#fluxo-08)

## 1. Business Rules

1. Separar clientes e projetos da empresa. Em `projects`, exigir código, nome e classificação explícita. Marcar Projeto interno limpa e desabilita o cliente. Desmarcar exige escolher cliente cadastrado.
2. Comparar `normalized_code` por cliente e, separadamente, no conjunto de projetos internos da empresa. Manter o identificador imutável do item selecionado.
3. A primeira associação com veículo, logística ou custo fixa o cliente e a classificação em `first_used_at`. Desfazer o vínculo não remove essa proteção. Para outra classificação, cadastrar outro projeto.
4. Em seleção, consulta, filtro e relatório, identificar o projeto por código, nome e cliente ou pela indicação “Interno”. Rejeitar criação implícita pelo preenchimento de um código em Logística ou Frota.
5. Usar o catálogo nacional do IBGE em `municipalities`, carregado e atualizado por lote. Permitir busca local por nome e UF. Preservar referências por código. Conferir a contagem do lote oficial sem fixá-la no produto.
6. Manter tipos de veículo e modalidades de propriedade em `vehicle_catalog_entries` por empresa e categoria. Exibir nas novas escolhas apenas opções vigentes, preservando o histórico.
7. Iniciar cada empresa com nove tipos de veículo, Automóvel, Caminhonete, Veículo 4×4, Van, Micro-ônibus, Ônibus, Caminhão, Motocicleta e Utilitário.
8. Iniciar sete modalidades de propriedade, Próprio, Alugado, Financiado, Arrendamento (leasing), Cedido, Terceirizado e Comodato.
9. Validar tipo e modalidade separadamente. Toda combinação entre opções ativas da própria empresa é válida, inclusive após personalização pelo Admin. Não filtrar ou alterar uma seleção por causa da outra.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Admin mantém os catálogos. Conceder `client.manage` e `project.manage` separadamente a grupos internos. Só o Admin personaliza os dois catálogos veiculares.
- Permitir consulta restrita à finalidade do seletor sem habilitar edição do cadastro. Empresas não editam a base nacional de municípios.

## 3. Acceptance Criteria

Os itens marcados têm evidência na aplicação e/ou no PostgreSQL do emulador. A suíte de duas conexões validou o contrato de primeira associação e o desfazimento; o vínculo real de veículo, pedido e uso por viagem será exercitado nas SPECs 11–13. As 63 e 80 combinações passaram pelo validador de persistência em uma fixture SQL isolada. A consulta do Rateio tem aceite próprio. [Contratos e recuperação](../cadastros.md) · [Comparação visual e ensaio local](../evidencias/cadastros/README.md) · [Ensaio hospedado](../evidencias/cadastros/ensaio-dev.md)

- [x] [**A38**](../PRD.md#a38) · Salvar P-104 para dois clientes distintos e para um único projeto interno é permitido. Repetir o código normalizado no mesmo cliente ou entre internos falha.
- [x] [**A38**](../PRD.md#a38) · Marcar Projeto interno após escolher cliente remove o vínculo. Desmarcar e tentar salvar sem cliente falha. A combinação de interno e cliente também falha fora do formulário.
- [ ] [**A38**](../PRD.md#a38) · Após atribuir o projeto à viagem, não é possível trocar cliente ou classificação, mesmo removendo a atribuição. Uma disputa entre primeira utilização e edição não deixa vínculos inconsistentes.
- [ ] [**A38**](../PRD.md#a38) · A lista mostra P-104 com nome e cliente ou “Interno”. Escolher um dos homônimos na logística e no veículo preserva o identificador exato na consulta e no rateio.
- [ ] [**A39**](../PRD.md#a39) · Selecionar cidades do catálogo como origem e destino da viagem grava os códigos de ambas. Informar um código inexistente impede o envio.
- [x] [**A39**](../PRD.md#a39) · Uma busca de município homônimo apresenta UF distinta. Escolher uma opção grava o código correspondente e a consulta funciona sem chamada ao Maps.
- [x] [**A39**](../PRD.md#a39) · A alteração de tipo ou propriedade em A não afeta B. Uma opção desativada continua legível no histórico, sem aparecer em novo cadastro.
- [x] [TRD § 6.2](../TRD.md#sgi-6-2) · Conceder somente gestão de clientes não autoriza editar projeto, catálogo veicular ou município nacional.
- [x] [**A39**](../PRD.md#a39) · Conferir a carga inicial e salvar as 63 combinações de nove tipos e sete modalidades. Repetir a carga não duplica opções.
- [x] [**A39**](../PRD.md#a39) · Acrescentar um tipo e uma modalidade. Todas as 80 combinações de dez tipos e oito modalidades ficam disponíveis. Desativar uma opção restringe somente novas seleções e preserva os registros existentes.

## 4. Open Questions

None.
