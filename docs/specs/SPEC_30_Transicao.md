# Homologação, entrada em produção e reversão

**Stage:** 6<br>
**Depends on:** [Migração integral da AGF e retomada das operações do Bubble](./SPEC_28_Migracao.md), [Carga, continuidade e restauração de banco e arquivos](./SPEC_29_Operacao.md)<br>
**Source:** [PRD F05](../PRD.md#f05) · [PRD § 7](../PRD.md#prd-7) · [PRD § 8](../PRD.md#prd-8) · [PRD § 10](../PRD.md#prd-10) · [RN09](../PRD.md#rn09), [RN11](../PRD.md#rn11), [RN12](../PRD.md#rn12) · TRD [§ 2.3](../TRD.md#sgi-2-3), [§ 3.2](../TRD.md#sgi-3-2), [§ 8.5](../TRD.md#sgi-8-5), [§ 9.2](../TRD.md#sgi-9-2), [§ 10.4](../TRD.md#sgi-10-4), [§ 13.1](../TRD.md#sgi-13-1), [§ 13.2](../TRD.md#sgi-13-2), [§ 13.3](../TRD.md#sgi-13-3), [§ 13.4](../TRD.md#sgi-13-4), [§ 14.1](../TRD.md#sgi-14-1), [§ 14.2](../TRD.md#sgi-14-2), [§ 14.3](../TRD.md#sgi-14-3), [§ 17.1](../TRD.md#sgi-17-1) · [Índice](./SPEC_INDEX.md#fluxo-30)

## 1. Business Rules

1. Registrar por transição a decisão de Marconi Vital, versão, data, resultados e exceções. Condicionar a promoção às verificações da § 14.1, incluindo testes de isolamento, acessibilidade, conciliação, repetição, carga e recuperação.
2. Somente na migração futura, cronometrar dois ensaios completos e ao menos uma reversão. Reservar fora do horário comercial a soma do ensaio mais lento com o tempo da reversão, acrescida de 30% sobre o total, arredondada para cima em minutos. O limite de decisão deve deixar tempo para concluir a reversão.
3. Congelar as gravações e alterações agendadas do Bubble, capturar o manifesto estável e reconciliar alterações por ID e conteúdo. Se a completude das diferenças não puder ser demonstrada, usar exportação integral congelada ou reagendar.
4. Manter o destino fechado até conciliação integral e autorização de Marconi Vital. Após a transição, exigir primeiro acesso, permitir gravações somente no SGI, manter o Bubble em leitura e enviar avisos somente de operações atuais.
5. Havendo risco à integridade, interromper gravações e preservar evidências, versões e cópias. Antes de reabrir, verificar compatibilidade, permissões e revogações. Após gravações no SGI, registrar e conciliar essas alterações antes de uma reversão autorizada.
6. No desenvolvimento, manter Vercel, Supabase e Brevo gratuitos conforme elegibilidade e usar execução local quando necessário. Contratar Vercel Pro, Supabase Pro com PITR e Brevo pago somente no início dos testes com usuários reais. No piloto, usar URL de homologação e remetentes verificados de teste.
7. Configurar domínio próprio e DNS somente na preparação para produção. Marconi Vital escolhe o nome e controla o DNS. Usar a referência de aplicação da § 14.1, separar homologação e reservar www para um site futuro. A contratação dos planos não antecipa esse marco nem a migração.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Marconi Vital decide desenvolvimento, infraestrutura, migração, implantação, promoção e reversão. Admin e Superadmin do SGI não recebem autorização de implantação pelo cargo.
- Manter controles de liberação separados de módulos e direitos dos usuários. Isolar credenciais e dados por ambiente. Restringir e-mails de ensaio a destinatários controlados.

## 3. Acceptance Criteria

### Homologação

- [ ] [TRD § 14.1](../TRD.md#sgi-14-1) · A versão candidata tem evidência de análise estática, verificação de tipos, testes unitários com cobertura de cada alteração, compilação de produção e testes de integração concluídos sem falha.
- [ ] [TRD § 13.2](../TRD.md#sgi-13-2) · Os 60 cenários das dez suítes têm evidências de aceitação aplicáveis em desktop e celular, com fluxos do solicitante verificados primeiro no celular. Os ensaios operacionais têm evidência separada.
- [ ] [TRD § 14.1](../TRD.md#sgi-14-1) · Somente na preparação para produção, o domínio escolhido resolve com conexão protegida e permite login, ativação, recuperação, OTP, cookies e retornos privados sem misturar ambientes.
- [ ] [**A58**](../PRD.md#a58) · A homologação demonstra metas de carga, restauração do banco e dos objetos, conciliação e medição de disponibilidade configurada. O resultado mensal real fica identificado separadamente.
- [ ] [**A59**](../PRD.md#a59) · Repetir carga completa, simular inclusão, alteração, exclusão e troca de anexo e ensaiar reversão não cria duplicidades ou e-mails para pessoas reais.

### Transição e retorno

- [ ] [**A59**](../PRD.md#a59) · Antes da confirmação final, qualquer lacuna de escopo, diferença sem explicação ou falta de autorização mantém o destino fechado. Sem garantia de carga incremental completa, exigir reconciliação da exportação integral congelada.
- [ ] [**A22**](../PRD.md#a22) · Na cópia final, conferir todos os registros, unidades, vínculos, autorizações, anexos, projetos, valores e ciclos. Registrar 100% de cobertura do manifesto, inclusive pendências de uso identificadas.
- [ ] [**A59**](../PRD.md#a59) · Após a autorização, conferir primeira entrada, correção do pedido legado e consulta ao fechamento original. Bubble recusa escrita, o SGI aceita operações autorizadas e nenhum aviso histórico é entregue.
- [ ] [**A59**](../PRD.md#a59) · No ensaio de falha anterior à primeira escrita, o destino permanece fechado enquanto se decide o retorno. Depois da primeira escrita, a reversão só reabre o sistema escolhido após preservar e reconciliar o que mudou e registrar autorização explícita.
- [ ] [TRD § 14.3](../TRD.md#sgi-14-3) · Na proposta de acompanhamento em 24 horas e sete dias, registrar conciliação das novas gravações, falhas de acesso e e-mail, pedidos abertos, alertas e relatórios, com as providências aplicáveis.

### Marcos e janela futura

- [ ] [TRD § 2.3](../TRD.md#sgi-2-3) · Verificar desenvolvimento sem contratação e piloto com os três planos pagos, ambientes isolados e domínio do provedor para homologação. Nenhum dos dois marcos exige DNS próprio.
- [ ] [TRD § 14.1](../TRD.md#sgi-14-1) · Para produção, validar DNS, certificados, autenticação dos remetentes e links de retorno sem confusão entre homologação e produção.
- [ ] [**A59**](../PRD.md#a59) · Com ensaios integrais de 80 e 100 minutos e reversão de 20 minutos, calcular janela mínima de 156 minutos. Se não couber fora do expediente, reagendar. O exemplo não define data de migração.
- [ ] [**A59**](../PRD.md#a59) · Sem conciliação de 100% e autorização expressa de Marconi Vital até o limite da decisão, manter o destino fechado e acionar a reversão autorizada. Não permitir escritas simultâneas.

## 4. Open Questions

None.
