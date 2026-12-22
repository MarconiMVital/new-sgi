# Carga, continuidade e restauração de banco e arquivos

**Stage:** 5<br>
**Depends on:** [Consulta, exportação e entrega protegida do par de relatórios](./SPEC_26_Entregas.md), [Central de notificações, lembretes e novas tentativas](./SPEC_27_Notificacoes.md)<br>
**Source:** [PRD § 7](../PRD.md#prd-7) · [PRD § 8](../PRD.md#prd-8) · [PRD § 10](../PRD.md#prd-10) · [RN08](../PRD.md#rn08), [RN09](../PRD.md#rn09), [RN11](../PRD.md#rn11), [RN12](../PRD.md#rn12) · TRD [§ 2.3](../TRD.md#sgi-2-3), [§ 3.1](../TRD.md#sgi-3-1), [§ 4.8](../TRD.md#sgi-4-8), [§ 10.1](../TRD.md#sgi-10-1), [§ 10.2](../TRD.md#sgi-10-2), [§ 10.3](../TRD.md#sgi-10-3), [§ 10.4](../TRD.md#sgi-10-4), [§ 13.1](../TRD.md#sgi-13-1), [§ 14.2](../TRD.md#sgi-14-2) · [Índice](./SPEC_INDEX.md#fluxo-29)

## 1. Business Rules

1. Medir as seis metas aprovadas da § 10.1 com a carga de referência. Separar resultados de ensaio e produção, falhas, tempos de espera e execuções concluídas. Identificar propostas adicionais sem convertê-las em metas aprovadas.
2. Acompanhar o endereço isolado de homologação e, na produção, o domínio próprio, com uma consulta autenticada por mês civil de São Paulo. Unir intervalos coincidentes de indisponibilidade. Avaliar separadamente disponibilidade mensal e tempo de recuperação de incidente.
3. Recuperar o banco em até quatro horas com perda temporal máxima de quinze minutos. Produzir a cada 24 horas cópia independente e criptografada dos bytes privados e do manifesto. Tratar como incidente cópia com mais de 24 horas.
4. Restaurar em ambiente isolado e conciliar banco, objetos, versões, vínculos, saldos e entregas antes de reabrir. Bloquear conteúdo ausente ou divergente e isolar objetos sem referência. Registrar lacunas e comunicá-las a Marconi Vital.
5. Invalidar sessões antigas, rever revogações e confrontar comprovantes antes de retomar filas. Preservar comandos concluídos e a integridade de cada custo e versão.
6. Restaurar os arquivos em até 8 h, com exposição máxima de 24 h. Conservar cópias em janela móvel inicial de 30 dias. Validar locais autorizados e contingência regional. Testar restauração isolada antes da liberação e trimestralmente.
7. Monitorar erros com Sentry, disponibilidade externa com Better Stack, execução e desempenho com Vercel, PostgreSQL, consultas, Auth e Storage com Supabase e entregas com Brevo. Restringir acesso, remover dados pessoais e credenciais antes da coleta e aplicar os prazos da § 4.8.
8. Acionar Marconi Vital em caso de indisponibilidade, qualquer divergência financeira, cópia válida com mais de 24 h, entrega elegível esperando mais de 15 min ou taxa de respostas HTTP 5xx acima de 1% por 5 minutos. Excluir da espera elegível a vacância e a verificação de destino pendente.
9. Comprovar os objetivos no ambiente pago do piloto. Incluir PITR no Supabase Pro a partir dos testes com usuários reais. Não pressupor que o backup do banco contenha os bytes do Storage.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Restringir cópias e ensaios ao processo operacional autorizado por Marconi Vital. Nenhuma função de negócio ou de administração global concede acesso irrestrito aos dados privados.
- Reaplicar os limites da § 6 após restauração, em todas as instâncias e durante carga simultânea. Isolar as mensagens de ensaio de destinatários reais.

## 3. Acceptance Criteria

### Metas aprovadas

- [ ] [**A58**](../PRD.md#a58) · Registrar amostras com 100 usuários simultâneos em pelo menos duas empresas, 100.000 solicitações e 10.000 veículos no total, conforme o protocolo de carga da § 10.1. Conferir erros e acessos negados em separado.
- [ ] [**A58**](../PRD.md#a58) · Por rota comum, leituras atingem p95 de até 400 ms e gravações até 800 ms, incluindo autorização e confirmação da gravação.
- [ ] [**A58**](../PRD.md#a58) · Login, lista e formulário de solicitações atingem LCP p75 de até 2,5 s por dispositivo, com resultados separados para celular e desktop.
- [ ] [**A58**](../PRD.md#a58) · Para 10.000 linhas de abastecimento, o p95 da aceitação à prévia editável, incluindo a fila, fica em até 60 s.
- [ ] [**A58**](../PRD.md#a58) · Para relatórios de 10.000 linhas, o p95 da confirmação à disponibilidade de ambos os arquivos fica em até 120 s.
- [ ] [**A58**](../PRD.md#a58) · Demonstrar a medição mensal de pelo menos 99,5% em operação. Em ensaio de 30 dias, 3 h 36 min de indisponibilidade atendem ao limite. Um minuto a mais falha.

### Restauração e isolamento

- [ ] [**A58**](../PRD.md#a58) · Na restauração isolada do banco, medir do incidente à retomada validada e do incidente ao ponto consistente recuperado. Obter até 4 h e até 15 min, respectivamente.
- [ ] [**A58**](../PRD.md#a58) · Restaurar banco e arquivos de instantes diferentes identifica objeto ausente, divergente e órfão. Nenhum fica público ou acessível como íntegro. Liberar os dois primeiros somente após recompor os bytes corretos.
- [ ] [**A58**](../PRD.md#a58) · Simular falha na cópia diária e idade acima de 24 horas gera incidente. O manifesto restaurado permite conferir IDs, versões, tamanhos e resumos de integridade.
- [ ] [**A26**](../PRD.md#a26) · Com a carga distribuída, acessos cruzados a relatórios, veículos e anexos continuam bloqueados. Repetir o teste depois da restauração.
- [ ] [**A29**](../PRD.md#a29) · Suspender A sob carga interrompe leituras, gravações, renovações e arquivos de A sem interromper B. Após recuperar, nenhuma sessão antiga é revalidada.
- [ ] [**A30**](../PRD.md#a30) · Depois da reativação e de novo login, os dados e direitos de A correspondem ao ponto conciliado. Repetir importação e confirmação não duplica custo, versão ou entrega já comprovada.

### Recuperação de arquivos e incidentes

- [ ] [**A58**](../PRD.md#a58) · Restaurar em até 8 h os bytes de uma cópia de até 24 h e validar manifesto, acesso e versão. Exceder qualquer limite reprova o ensaio de arquivos, ainda que o banco cumpra seus objetivos.
- [ ] [TRD § 10.4](../TRD.md#sgi-10-4) · Comprovar janela móvel inicial de 30 dias e cópias diárias criptografadas. Registrar a restauração isolada antes da liberação e a cada trimestre, incluindo localização e contingência regional autorizadas.
- [ ] [TRD § 14.2](../TRD.md#sgi-14-2) · Simular indisponibilidade, diferença de um centavo, backup vencido e espera elegível acima de 15 min. Cada incidente aciona Marconi Vital. A espera exclusiva por titular ou confirmação de destino não dispara o alerta de fila.
- [ ] [TRD § 14.2](../TRD.md#sgi-14-2) · Verificar que 1% exato de respostas 5xx ou uma elevação de apenas quatro minutos não aciona a regra sustentada. Acima de 1% por cinco minutos, registrar alerta, resposta e recuperação sem conteúdo pessoal ou credenciais.

## 4. Open Questions

None.
