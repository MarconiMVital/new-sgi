# Migração integral da AGF e retomada das operações do Bubble

**Stage:** 5<br>
**Depends on:** [Consulta, exportação e entrega protegida do par de relatórios](./SPEC_26_Entregas.md), [Central de notificações, lembretes e novas tentativas](./SPEC_27_Notificacoes.md)<br>
**Source:** [PRD F05](../PRD.md#f05) · [PRD § 4](../PRD.md#prd-4) · [PRD § 7](../PRD.md#prd-7) · [PRD § 10](../PRD.md#prd-10) · [RN01](../PRD.md#rn01), [RN06](../PRD.md#rn06), [RN09](../PRD.md#rn09), [RN11](../PRD.md#rn11) · TRD [§ 4.6](../TRD.md#sgi-4-6), [§ 4.8](../TRD.md#sgi-4-8), [§ 8.5](../TRD.md#sgi-8-5), [§ 12.1](../TRD.md#sgi-12-1), [§ 12.2](../TRD.md#sgi-12-2), [§ 13.1](../TRD.md#sgi-13-1), [§ 14.3](../TRD.md#sgi-14-3), [§ 17.1](../TRD.md#sgi-17-1) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15031) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15071) · [Índice](./SPEC_INDEX.md#fluxo-28)

## 1. Business Rules

1. Na futura fase de migração, inventariar 100% do escopo da AGF sem corte de data para uma empresa. Conciliar editor, esquema e exportação real. Identificar matriz e filiais por mapa de unidades aprovado. Não usar contagens de campos como total de registros de produção.
2. Vincular `migration_runs` ao manifesto, ambiente e versão do mapeamento. Preservar em `migration_links` ID textual, tipo, unidade, origem e destino de cada registro, relacionamento e arquivo, inclusive fusões e divisões.
3. Aplicar o quadro da § 8.5 a usuários, colaboradores, solicitações, materiais, protocolos, verbas, frota, manutenção, relatórios, listas e opções. Não inferir solicitante pelo criador, e-mail ou matrícula. Excluir credenciais de origem.
4. Conciliar setores, identificador protegido do Financeiro, tipos e propriedades independentes, códigos, clientes, classificação de projetos, nomes de localidades, vigências e referências manuais. Preservar previsões antigas e registrar a nova previsão dos ciclos ativos. Manter as operações em andamento e o solicitante original.
5. Tratar verba aberta autorizada sem comprovação de uso como prestação pendente. Conservar fechamentos antigos em leitura com valores e arquivos originais. Não enviar mensagens, gerar revisões do legado ou recalcular esses fechamentos.
6. Documentar inventário, extração, transformações, carga, repetição, reconciliação, corte e reversão no guia de migração previsto na § 17.1 com os insumos reais. Exigir cobertura integral e resolução das divergências antes da liberação.
7. Até a fase de migração, usar dados sintéticos. Nessa fase, revisar `agf-files/agf-codex`, obter exportações e acessos de leitura controlados, formalizar manifesto e mapa de unidades e concluir `SGI-Bubble-Migration-Guide.md` antes do primeiro ensaio integral.
8. Executar no futuro dois ensaios integrais cronometrados em homologação isolada, repetir o lote para provar idempotência e medir ao menos uma reversão. Bloquear envios históricos e impedir escrita simultânea nos dois sistemas.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Restringir a execução ao processo de migração autorizado por Marconi Vital e à empresa definida. O perfil global do SGI não permite abrir arquivos, relatórios ou evidências internas do lote.
- Reaplicar o vínculo e a autorização vigentes no destino. Só o solicitante original corrige e reenvia. `report.read` permite consultar o fechamento legado da própria empresa. Restringir anexos ao registro autorizado.

## 3. Acceptance Criteria

### Conciliação

- [ ] [**A22**](../PRD.md#a22) · Para cada tipo, comparar IDs distintos esperados e integralmente resolvidos. Obter 100% em cada conjunto não vazio e listar conjuntos vazios separadamente. Evidenciar desdobramentos e fusões.
- [ ] [**A22**](../PRD.md#a22) · Conferir mapa da matriz e filiais, relacionamentos, referências a anexos e binários acessíveis em contagens separadas. Nenhuma chave sem resolução ou associação a outra empresa é aceita.
- [ ] [**A22**](../PRD.md#a22) · Comparar tamanho e resumo de integridade dos bytes reais, inclusive de arquivos fora dos limites atuais. Abertura autorizada funciona e tentativa por outra empresa é negada.
- [ ] [**A22**](../PRD.md#a22) · Repetir o mesmo manifesto mantém as quantidades de registros, vínculos, decisões, arquivos, custos e versões. Nenhum aviso do passado é disparado.
- [ ] [TRD § 8.5](../TRD.md#sgi-8-5) · Confrontar valores em centavos por categoria, período e projeto e conferir listas contra suas associações. Uma discrepância sem causa registrada impede aceitar o lote.

### Retomada

- [ ] [**A21**](../PRD.md#a21) · No primeiro dia, o solicitante encontra “Registro migrado sem projeto”, escolhe projeto elegível e reenvia o mesmo pedido devolvido à matriz mantendo o histórico. Outra pessoa não consegue reenviar.
- [ ] [**A57**](../PRD.md#a57) · Projeto sem cliente conhecido exige conciliação explícita. Município homônimo sem UF resolvida e placa com vigência ambígua permanecem como exceções até a resolução.
- [ ] [**A57**](../PRD.md#a57) · Para ciclo ativo, exibir a previsão de origem e comparar a recalculada com a última execução ou referência conciliada. Falta de base impede concluir sem inventar km.
- [ ] [**A57**](../PRD.md#a57) · Uma verba aprovada sem evidência de uso permanece pendente e impede novo fechamento aplicável. Uma reprovada não exige prestação. O valor autorizado não é convertido em gasto presumido.
- [ ] [**A23**](../PRD.md#a23) · Abrir por período o fechamento no SGI reproduz valores e distribuição do Bubble inclusive quando diferem do cálculo atual. Edição e envio do histórico são recusados.
- [ ] [TRD § 8.5](../TRD.md#sgi-8-5) · Uma conta migrada inicia o fluxo de primeiro acesso. A inspeção do lote de destino não encontra senhas nem tokens de origem.

### Preparação da migração futura

- [ ] [TRD § 8.5](../TRD.md#sgi-8-5) · Nos dois ensaios integrais, conferir a versão do guia, captura, mapa matriz e filiais, manifesto, permissões e rastreabilidade. Exigir 100% dos registros, vínculos, bytes e valores em centavos conciliados.
- [ ] [**A57**](../PRD.md#a57) · Conciliar o setor Financeiro pelo identificador protegido e cada catálogo de veículo separadamente. Uma opção sem correspondência exige resolução explícita, sem perda silenciosa de histórico.
- [ ] [**A59**](../PRD.md#a59) · Registrar por ensaio o tempo de extração, transformação, transferência, carga, conciliação e validação. Repetir o lote não duplica dados. Apresentar a duração da reversão separadamente para a janela da § 14.3.

## 4. Open Questions

None.
