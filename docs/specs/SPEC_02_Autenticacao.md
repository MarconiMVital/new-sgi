# Primeiro acesso, login e recuperação de senha

**Stage:** 1<br>
**Depends on:** [Isolamento de empresas e integridade das operações](./SPEC_01_Isolamento.md)<br>
**Source:** [PRD F04](../PRD.md#f04) · [PRD § 7](../PRD.md#prd-7) · [RN01](../PRD.md#rn01), [RN11](../PRD.md#rn11), [RN12](../PRD.md#rn12) · TRD [§ 4.2](../TRD.md#sgi-4-2), [§ 5.2](../TRD.md#sgi-5-2), [§ 7.1](../TRD.md#sgi-7-1), [§ 7.2](../TRD.md#sgi-7-2), [§ 7.3](../TRD.md#sgi-7-3), [§ 7.4](../TRD.md#sgi-7-4), [§ 7.5](../TRD.md#sgi-7-5), [§ 7.6](../TRD.md#sgi-7-6) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=96-10350) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=96-14212) · [Índice](./SPEC_INDEX.md#fluxo-02)

## 1. Business Rules

1. Usar uma identidade de login por e-mail e uma senha compartilhada entre os vínculos dessa identidade. Cada sessão interna seleciona uma única empresa por código, e-mail e senha. A plataforma tem entrada própria.
2. Exigir código da empresa e e-mail para ativação e recuperação interna. Responder sem revelar se a empresa ou conta existe. Ativar apenas vínculo provisionado. Uma nova identidade define a senha e uma identidade já cadastrada conserva a sua.
3. Exigir no mínimo 8 caracteres, com pelo menos uma letra e um número, permitir símbolos e conferir a confirmação na criação ou redefinição. Aplicar as regras também aos administradores.
4. Ao autenticar Admin ou Superadmin, exigir, após a senha válida, um código de uso único (OTP) de seis dígitos enviado ao e-mail de login. A senha isolada mantém o acesso administrativo pendente. Revalidar a função no momento da confirmação.
5. Vincular cada código à finalidade, à identidade e à empresa ou plataforma. Preservar zeros iniciais. Aplicar validade de dez minutos, cinco tentativas e reenvio a partir de sessenta segundos, invalidando o código anterior.
6. Encerrar a sessão ao atingir trinta minutos sem atividade humana ou doze horas desde o login. Uma renovação automática não conta como atividade. A redefinição de senha revoga as sessões da identidade em todas as empresas.
7. Aplicar no servidor a política da v1 em qualquer plano. Não exigir variação de caixa nem acrescentar bloqueio por lista de senhas comprometidas. Manter os demais controles de senha, OTP, sessão e revogação.
8. Usar a mesma conexão SMTP da Brevo no Supabase Auth em todos os e-mails deste fluxo. Na entrada administrativa, conferir o OTP e a sessão original da senha antes de admitir a empresa ou a plataforma.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Antes da verificação, permitir somente o passo de autenticação correspondente. Um código de ativação, recuperação ou destino corporativo não vale para um login administrativo.
- Negar sessões com vínculo inativo, não verificado ou suspenso. Uma sessão global não atua em nome de um usuário interno.

## 3. Acceptance Criteria

### Acesso e ativação

- [ ] [**A55**](../PRD.md#a55) · Uma senha de 8 caracteres com uma letra e sete dígitos atende ao mínimo de comprimento e composição. Recusar sete caracteres, apenas letras, apenas números e confirmação divergente.
- [ ] [**A55**](../PRD.md#a55) · Uma conta comum ativa entra no contexto correto. Com senha correta e código pendente, tanto Admin quanto Superadmin continuam sem acesso protegido.
- [ ] [**A55**](../PRD.md#a55) · Para Admin e Superadmin, verificar o envio de um OTP de seis dígitos ao e-mail de login após a senha correta. Cinco ou sete dígitos não concluem o acesso. Um código de seis dígitos iniciado por zero funciona uma única vez no contexto de origem. Um código de A não funciona em B nem na plataforma.
- [ ] [**A55**](../PRD.md#a55) · Após cinco erros ou ao completar dez minutos, o código não é aceito. Aos 59 segundos o reenvio é recusado. Aos 60, o novo código substitui o anterior.
- [ ] [TRD § 7.2](../TRD.md#sgi-7-2) · Ativar um segundo vínculo de uma identidade existente preserva a senha e o histórico do primeiro. Uma ativação não provisionada não cria conta.
- [ ] [TRD § 7.1](../TRD.md#sgi-7-1) · Empresa desconhecida, credencial inválida e ausência de vínculo geram a mesma resposta pública de falha. A suspensão só é informada após comprovar o vínculo.

### Sessões

- [ ] [**A56**](../PRD.md#a56) · Renovar em segundo plano durante trinta minutos de inatividade encerra o acesso. Manter atividade por doze horas também exige novo login.
- [ ] [**A56**](../PRD.md#a56) · Redefinir a senha com sessões em A e B invalida ambas e exige a nova senha. Encerrar apenas uma sessão por logout preserva a outra.
- [ ] [TRD § 7.3](../TRD.md#sgi-7-3) · A recuperação não revela a existência da conta. Com o código correto, exigir senha e confirmação. Senhas divergentes não concluem a alteração. O sucesso não permite reutilizar o código.
- [ ] [TRD § 7.6](../TRD.md#sgi-7-6) · A tela perde os dados protegidos ao expirar. Uma aba desconectada revalida antes de voltar a exibir registros.
- [ ] [TRD § 13.4](../TRD.md#sgi-13-4) · Em duas confirmações simultâneas do mesmo código apenas uma produz o efeito autorizado. O código e as credenciais não aparecem nos registros de erro.
- [ ] [**A55**](../PRD.md#a55) · Conferir a mesma composição mínima na ativação e na recuperação, sem bloqueio adicional por lista de senhas vazadas. Símbolos são opcionais.
- [ ] [**A56**](../PRD.md#a56) · Mesmo sem depender de expiração nativa no provedor, o servidor nega acesso nos limites de 30 min de inatividade humana ou 12 h absolutas. Repetir com o plano do piloto.

## 4. Open Questions

None.
