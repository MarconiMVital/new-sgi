# Isolamento de empresas e integridade das operações

**Stage:** 0<br>
**Depends on:** none<br>
**Source:** [PRD § 4](../PRD.md#prd-4) · [PRD § 5](../PRD.md#prd-5) · [PRD § 7](../PRD.md#prd-7) · [PRD § 8](../PRD.md#prd-8) · [RN11](../PRD.md#rn11), [RN12](../PRD.md#rn12) · TRD [§ 2.1](../TRD.md#sgi-2-1), [§ 2.3](../TRD.md#sgi-2-3), [§ 3.2](../TRD.md#sgi-3-2), [§ 3.3](../TRD.md#sgi-3-3), [§ 4.1](../TRD.md#sgi-4-1), [§ 4.8](../TRD.md#sgi-4-8), [§ 5.1](../TRD.md#sgi-5-1), [§ 6.4](../TRD.md#sgi-6-4), [§ 10.4](../TRD.md#sgi-10-4), [§ 13.4](../TRD.md#sgi-13-4), [§ 14.1](../TRD.md#sgi-14-1) · [Índice](./SPEC_INDEX.md#fluxo-01)

## 1. Business Rules

1. Determinar a empresa pelo vínculo da sessão interna autorizada. Recusar `org_id` escolhido pelo cliente e referências a outra empresa em qualquer nível do pedido.
2. Aplicar a cada ação o escopo vigente da conta, inclusive em busca, paginação, contagem, arquivo, histórico, exportação e trabalho em segundo plano. Reavaliá-lo ao efetivar a operação.
3. Aplicar em conjunto a alteração de negócio, o histórico obrigatório e a obrigação de entrega. Uma operação recusada deixa as informações anteriores intactas.
4. Para comandos repetíveis da § 5.1, distinguir reenvio idêntico de uma intenção diferente. Revalidar o acesso antes de devolver um resultado anterior. Preservar a unicidade de negócio mesmo depois de expirar o registro da tentativa.
5. Distinguir data civil em `America/Sao_Paulo` de instante do evento. Conservar centavos e distâncias com a precisão da § 4.1, sem arredondamento silencioso.
6. Limitar a retenção à política central da § 4.8. Manter os dados históricos protegidos após desativação operacional. Usar dados artificiais nos ensaios até validar a política para dados reais.
7. Durante o desenvolvimento, usar somente planos gratuitos elegíveis de Vercel, Supabase e Brevo, empresas fictícias e destinatários isolados. Se o uso gratuito não comportar o projeto, executar localmente e registrar o limite.
8. Contratar Vercel Pro, Supabase Pro com PITR e Brevo transacional pago somente ao iniciar os testes com usuários reais. Priorizar São Paulo. Isolar homologação e produção e dimensionar com as medições.
9. Preservar empresas e unidades suspensas. Guardar frota pelo contrato e prazo legal aplicável, documentos financeiros pelos prazos fiscais e contábeis e auditoria pelo prazo do registro associado.
10. Manter erros técnicos por 90 dias, acessos por 6 meses conforme aplicabilidade legal, temporários sem vínculo por 24 h da reserva, bruto do CSV por 90 dias após conciliação e cópias independentes de arquivos por 30 dias em janela móvel inicial. Suspender expurgo quando houver obrigação de guarda ou investigação.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Aplicar as restrições da § 6.4 mesmo com função de matriz ou acesso a todas as unidades. Um identificador conhecido não concede leitura.
- Separar a atuação global, o processo de migração, as rotinas agendadas e a sessão interna. O acesso a um cadastro global de referência não abre dados operacionais.

## 3. Acceptance Criteria

- [ ] [**A24**](../PRD.md#a24) · Com matriz e duas filiais em A, a consulta de A vê somente os registros compatíveis com sua permissão. Nenhuma contagem inclui B.
- [ ] [**A25**](../PRD.md#a25) · Ao incluir em A uma conta de B em grupo ou vínculo de colaborador, a operação falha sem criar associação em nenhuma empresa.
- [ ] [**A26**](../PRD.md#a26) · Duas contas com o mesmo perfil em empresas distintas não conseguem abrir nem alterar registro, arquivo ou versão da outra, mesmo informando o identificador diretamente.
- [ ] [**A26**](../PRD.md#a26) · Um projeto ou veículo de B inserido em uma lista válida de A invalida toda a criação, sem deixar mensagem ou vínculo parcial.
- [ ] [**A29**](../PRD.md#a29) · Suspender A durante uma edição impede a confirmação posterior dessa edição. Uma edição equivalente em B continua permitida.
- [ ] [TRD § 5.1](../TRD.md#sgi-5-1) · Repetir comando com mesma chave e conteúdo devolve o mesmo resultado uma vez autorizado. Trocar o conteúdo gera conflito. Revogar a permissão antes da repetição impede o acesso.
- [ ] [TRD § 5.1](../TRD.md#sgi-5-1) · Duas alterações da mesma revisão deixam uma vencedora e um conflito identificável. A segunda não sobrescreve a primeira.
- [ ] [TRD § 3.3](../TRD.md#sgi-3-3) · Repetir a consulta por projeção, contagem e acesso direto ao banco com sessão anônima, revogada ou de outra empresa não devolve registros protegidos.
- [ ] [TRD § 2.3](../TRD.md#sgi-2-3) · Um ensaio com dados sintéticos não acessa credenciais ou documentos de produção nem envia e-mails a destinatários reais.

### Ambientes e retenção

- [ ] [TRD § 2.3](../TRD.md#sgi-2-3) · Com dados sintéticos, comprovar isolamento e ausência de envios externos. Não exigir plano pago ou domínio próprio para desenvolvimento. Registrar a alternativa local quando necessário.
- [ ] [TRD § 3.2](../TRD.md#sgi-3-2) · No início do piloto, registrar planos, versões, regiões efetivas, extensões, limites de execução, cotas, carga e recuperação. Não usar medições da fase gratuita como prova de atendimento em produção.
- [ ] [TRD § 4.8](../TRD.md#sgi-4-8) · Antes de tratar dados reais, documentar a validação legal e contratual das categorias, prazos restantes, exceções, locais e descarte. Testar separadamente erros e acessos, sem segredos nos registros.
- [ ] [TRD § 4.8](../TRD.md#sgi-4-8) · Simular vencimento com e sem preservação de evidências. Somente os dados liberados para descarte são eliminados ou anonimizados. Restaurar uma cópia reaplica os descartes e as revogações.

## 4. Open Questions

None.
