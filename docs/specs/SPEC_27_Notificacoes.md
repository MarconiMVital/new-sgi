# Central de notificações, lembretes e novas tentativas

**Stage:** 4<br>
**Depends on:** [Grupos, bloco do Admin e designação do Gestor Geral](./SPEC_07_Permissoes.md), [Envio de materiais, protocolo e recebimento](./SPEC_14_Protocolos.md), [Decisão financeira por beneficiário e complemento](./SPEC_15_Verbas.md), [Exclusão lógica e consulta à auditoria da frota](./SPEC_20_Exclusoes_Auditoria.md), [Consulta, exportação e entrega protegida do par de relatórios](./SPEC_26_Entregas.md)<br>
**Source:** [PRD F01](../PRD.md#f01) · [PRD F02](../PRD.md#f02) · [PRD F03](../PRD.md#f03) · [PRD F04](../PRD.md#f04) · [PRD § 6](../PRD.md#prd-6) · [PRD § 7](../PRD.md#prd-7) · [RN03](../PRD.md#rn03), [RN04](../PRD.md#rn04), [RN10](../PRD.md#rn10), [RN11](../PRD.md#rn11), [RN12](../PRD.md#rn12) · TRD [§ 4.6](../TRD.md#sgi-4-6), [§ 5.7](../TRD.md#sgi-5-7), [§ 7.5](../TRD.md#sgi-7-5), [§ 9.2](../TRD.md#sgi-9-2), [§ 11.1](../TRD.md#sgi-11-1), [§ 11.2](../TRD.md#sgi-11-2), [§ 11.3](../TRD.md#sgi-11-3), [§ 11.4](../TRD.md#sgi-11-4), [§ 12.1](../TRD.md#sgi-12-1) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-12599) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=103-18395) · [Índice](./SPEC_INDEX.md#fluxo-27)

## 1. Business Rules

1. Registrar os avisos devidos em conjunto com a operação concluída. Aplicar os destinatários e canais da § 11.1, sem opção de desligar mensagens obrigatórias. Evitar repetição por evento, canal, destinatário e versão.
2. Exibir em `notifications` os eventos próprios, do mais novo ao mais antigo, indicando itens não lidos, ação de leitura, estado vazio e destino autorizado. Rever o acesso ao recuperar o foco ou mudar as permissões.
3. Conservar avisos destinados ao Gestor Geral na vacância, sem redirecionar ao Admin nem consumir tentativas. Na nomeação, revalidar o titular e a autoria. Para vencimentos preventivos, recalcular somente a condição atual.
4. Após o fim do mês civil da ida, enviar às 08h em `America/Sao_Paulo` todos os dias, inclusive fins de semana e feriados, um resumo por empresa, competência e avaliador elegível enquanto houver decisões pendentes. Revalidar as pendências antes do envio.
5. Manter em `deliveries` a distinção entre estado de negócio, entrega interna, espera, inelegibilidade, aceite da Brevo, falha e resultado desconhecido. Aplicar a política de repetição proposta na § 11.3. Conciliar resultado incerto antes de reenviar.
6. Usar um remetente comum verificado no Brevo gratuito com destinos controlados. Somente após a contratação do Brevo pago, usar `acesso@` para autenticação, verificação, ativação e recuperação, `notificacoes@` para avisos operacionais e `relatorios@` para relatórios. Verificar os três remetentes. Adotar identidades autorizadas de teste até o domínio de produção.
7. Manter modelos versionados por evento e ambiente. Dimensionar a cota com margem sobre os picos de envio e de repetição. Conferir resultado incerto nos registros transacionais do Brevo antes de repetir pela API HTTPS nas Edge Functions. Não exigir webhook.
8. Para armazenamento técnico, avisar o Superadmin no painel a partir de 70% e também por e-mail a partir de 85% e no nível crítico de 95%. Restringir os avisos a agregados.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Exigir vínculo ativo no SGI da empresa para mensagens operacionais e acesso próprio para abrir ou marcar um aviso. Rever a autorização ao seguir o destino. Aplicar à plataforma apenas os indicadores agregados.
- Dirigir lembretes aos avaliadores ativos do Financeiro com `allowance.decide`. Para relatórios, aplicar a elegibilidade própria da § 11.2. Códigos de segurança usam as regras de finalidade e identidade da § 7.

## 3. Acceptance Criteria

### Evento e destinatário

- [ ] [TRD § 11.4](../TRD.md#sgi-11-4) · Confirmar a ordem de três itens, marcar somente o segundo como lido e atualizar a tela conserva a indicação dos outros dois. Outra conta não consegue abrir nem marcar o aviso.
- [ ] [TRD § 11.4](../TRD.md#sgi-11-4) · Sem itens, exibir estado vazio. Após perda de acesso, recuperar o foco remove a informação protegida. O endereço anterior não reabre o conteúdo.
- [ ] [**A40**](../PRD.md#a40) · A criação direta de materiais identifica o Gestor Geral e avisa as partes pelos dois canais uma vez, exceto o autor, sem simular uma segunda aprovação.
- [ ] [**A09**](../PRD.md#a09) · Uma alteração local concluída gera um aviso em cada canal para o titular. Ação negada ou desfeita não gera aviso de alteração bem-sucedida.
- [ ] [**A48**](../PRD.md#a48) · Excluir como terceiro na filial não duplica o aviso local. Excluir como titular mantém a auditoria e não avisa o autor.
- [ ] [**A37**](../PRD.md#a37) · Durante vacância ficam dois avisos em espera. A nomeação libera os avisos devidos ao titular atual e a troca de titular antes do envio impede a entrega ao anterior.
- [ ] [**A11**](../PRD.md#a11) · Atingir data e km no mesmo ciclo produz uma única indicação vigente no aplicativo do Gestor Geral, sem e-mail. Ao nomear novo titular, não reaparecem alertas superados.

### Fila e recuperação

- [ ] [TRD § 11.2](../TRD.md#sgi-11-2) · Para duas decisões de janeiro em aberto, um avaliador elegível recebe um resumo por dia a partir de 01/02. Resolver a última decisão interrompe o lembrete. Prestação isolada não mantém o envio.
- [ ] [**A27**](../PRD.md#a27) · Um colaborador do Financeiro sem acesso ao sistema não recebe e-mail operacional. Um destinatário elegível para relatório sem `allowance.decide` não recebe o lembrete de avaliação.
- [ ] [TRD § 11.3](../TRD.md#sgi-11-3) · Na política proposta, simular falhas transitórias gera uma tentativa inicial e outras após 1, 5, 15, 60 e 240 minutos. Após a sexta sem sucesso, registrar falha. Recusa permanente ou perda de acesso interrompe a sequência.
- [ ] [TRD § 11.3](../TRD.md#sgi-11-3) · Aceitação pela Brevo não é exibida como leitura da mensagem. Resultado desconhecido não provoca repetição automática antes de conciliar. Nenhuma falha reverte a decisão de origem.
- [ ] [TRD § 7.5](../TRD.md#sgi-7-5) · Uma tentativa pendente com código expirado, usado, bloqueado ou substituído não o envia. O reenvio permitido usa outro código.

### Horário e remetentes

- [ ] [TRD § 11.2](../TRD.md#sgi-11-2) · No domingo 01/02/2026 às 07h59 em São Paulo, ainda não há resumo de janeiro. Às 08h enviar um por avaliador e empresa com pendência. Repetir a rotina não duplica. Uma segunda competência pendente tem resumo separado.
- [ ] [TRD § 11.2](../TRD.md#sgi-11-2) · Resolver a última decisão antes do envio ou retirar o direito de decidir cancela o envio correspondente. Pendência exclusiva de devolução ou prestação não dispara lembrete.
- [ ] [TRD § 9.2](../TRD.md#sgi-9-2) · Conferir o mesmo remetente verificado nas três finalidades no gratuito e os três endereços diferenciados somente no pago. Validar modelo e destino de cada evento, inclusive código do endereço corporativo.
- [ ] [TRD § 9.2](../TRD.md#sgi-9-2) · Simular perda da resposta após aceite da Brevo. Um envio já aceito não se repete. Resultado inconclusivo fica em conciliação e conserva a chave de entrega.
- [ ] [TRD § 11.1](../TRD.md#sgi-11-1) · O e-mail de armazenamento não é disparado em 70%. Em 85% e 95%, chega somente ao Superadmin, sem informações de documentos ou de pessoas.

## 4. Open Questions

None.
