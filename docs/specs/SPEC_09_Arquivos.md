# Anexos privados de materiais, veículos e manutenções

**Stage:** 2<br>
**Depends on:** [Grupos, bloco do Admin e designação do Gestor Geral](./SPEC_07_Permissoes.md)<br>
**Source:** [PRD F01](../PRD.md#f01) · [PRD F02](../PRD.md#f02) · [PRD F05](../PRD.md#f05) · [PRD § 6](../PRD.md#prd-6) · [PRD § 7](../PRD.md#prd-7) · [RN02](../PRD.md#rn02), [RN05](../PRD.md#rn05), [RN11](../PRD.md#rn11) · TRD [§ 4.3](../TRD.md#sgi-4-3), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.7](../TRD.md#sgi-5-7), [§ 5.9](../TRD.md#sgi-5-9), [§ 12.1](../TRD.md#sgi-12-1), [§ 12.2](../TRD.md#sgi-12-2), [§ 18.11](../TRD.md#sgi-18-11) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=12-15037) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=13-15027) · [Índice](./SPEC_INDEX.md#fluxo-09)

## 1. Business Rules

1. Aceitar em cada novo anexo operacional PDF, JPG, JPEG ou PNG de até 10.000.000 bytes. Conferir extensão, tipo, assinatura e conteúdo em conjunto. Aplicar as políticas próprias da § 12 aos arquivos legados, CSV e relatórios.
2. Manter `files` inacessível até concluir a validação e a vinculação ao registro autorizado. Reservar o anexo do formulário ainda não salvo para uma única criação, pelo mesmo autor, na mesma empresa e para a mesma finalidade.
3. Rever acesso ao concluir e a cada abertura. A vinculação exige reserva válida e objeto compatível. Descartar reservas expiradas sem associá-las aos registros da empresa.
4. Preservar a procedência, os bytes e o resumo de integridade de cada original migrado. Registrar falha de recuperação como exceção pendente de conciliação.
5. Manter o arquivo em armazenamento temporário privado até o SGI validar tamanho e formato pelos bytes e conferir a integridade do original. Recusar arquivo incompatível sem vínculo. Em indisponibilidade da inspeção, conservar pendente e inacessível, com nova tentativa dentro da validade.
6. Expirar temporários sem vínculo definitivo em 24 h desde a reserva, respeitadas as exceções de guarda. Não liberar o arquivo por resposta tardia. Se uma prévia otimizada for necessária, criá-la após a aprovação e preservar o original e seu digest.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Autorizar pelo registro de origem. Exigir conta e ação de escrita do pedido, do veículo ou do serviço. Para documentos de frota e manutenção, aplicar separadamente a leitura vigente do respectivo histórico.
- Restringir `protocol.read` ao envio das partes. Ser passageiro ou conhecer o nome de um arquivo não concede acesso. O Superadmin vê somente medições agregadas.

## 3. Acceptance Criteria

O SGI valida internamente tamanho, formato e integridade conforme o ADR-005. O ensaio em Dev acompanhou a aprovação de um anexo sintético de 10 MB. A SPEC 11 registra o vínculo ao veículo e a leitura das duas versões antes e depois da transferência. [Implementação, ensaios e limites](../arquivos.md)

### Seleção e validação

- [ ] [**A54**](../PRD.md#a54) · Antes da escolha, o formulário informa tipos e limite. O seletor abre pelo teclado e exibe nome, progresso e resultado sem revelar o caminho privado.
- [ ] [**A54**](../PRD.md#a54) · Em cada finalidade, arquivos íntegros dos quatro formatos com 10.000.000 bytes são aceitos. Com um byte a mais, o servidor recusa a associação.
- [ ] [TRD § 12.1](../TRD.md#sgi-12-1) · Um arquivo incompatível renomeado para PDF ou com tipo declarado incorreto permanece inacessível. Selecionar um arquivo válido permite repetir a operação sem duplicar o registro.

### Vínculo e acesso

- [ ] [TRD § 12.2](../TRD.md#sgi-12-2) · O autor anexa antes de cadastrar o veículo. Enquanto o rascunho está aberto, o documento não aparece em consultas. Salvar uma vez cria um único vínculo.
- [ ] [TRD § 12.2](../TRD.md#sgi-12-2) · Outra conta, um segundo pai, uma reserva vencida ou uma finalidade divergente são recusados. Cancelar o formulário não cria documento na frota.
- [ ] [**A26**](../PRD.md#a26) · Um usuário suspenso entre o envio e a conclusão não consegue vincular o arquivo. Um usuário de outra empresa não o abre mesmo com o identificador correto.
- [ ] [**A03**](../PRD.md#a03) · O destinatário autorizado abre o anexo do envio. O passageiro sem outro direito e a parte que tenta abrir anexo de outro envio recebem negativa.
- [ ] [**A54**](../PRD.md#a54) · O consumo da plataforma reflete o arquivo validado sem listar nomes, caminhos ou pessoas.
- [ ] [**A22**](../PRD.md#a22) · Um anexo histórico íntegro maior que o limite atual permanece consultável pela empresa correta e conserva o mesmo resumo de integridade.

### Quarentena e vencimento

- [ ] [**A54**](../PRD.md#a54) · Concluir o upload antes de o worker terminar a validação. A conclusão devolve 202, informa inspeção pendente e impede leitura, associação e prévia. Após aprovação do mesmo conteúdo e nova autorização, há um único vínculo.
- [ ] [TRD § 12.2](../TRD.md#sgi-12-2) · Enviar conteúdo incompatível com o MIME ou alterar os bytes depois de medidos. Recusar o vínculo, manter o original inacessível e retornar `FILE_TYPE_REJECTED` sem revelar o caminho.
- [ ] [TRD § 4.8](../TRD.md#sgi-4-8) · Atingidas 24 h da reserva sem vínculo definitivo, uma resposta de aprovação tardia não libera o objeto. Um arquivo já associado e uma evidência sob guarda não são eliminados pela limpeza de temporários.
- [ ] [TRD § 12.1](../TRD.md#sgi-12-1) · Ao produzir uma prévia, comparar o digest do original antes e depois. A prévia também exige acesso ao pai e fica indisponível após revogação.

## 4. Open Questions

None.
