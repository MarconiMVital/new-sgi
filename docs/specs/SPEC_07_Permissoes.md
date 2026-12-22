# Grupos, bloco do Admin e designação do Gestor Geral

**Stage:** 2<br>
**Depends on:** [Contas de acesso e troca de e-mail de login](./SPEC_06_Contas.md)<br>
**Source:** [PRD F04](../PRD.md#f04) · [PRD § 7](../PRD.md#prd-7) · [RN01](../PRD.md#rn01), [RN05](../PRD.md#rn05), [RN10](../PRD.md#rn10), [RN11](../PRD.md#rn11) · TRD [§ 4.2](../TRD.md#sgi-4-2), [§ 5.3](../TRD.md#sgi-5-3), [§ 6.1](../TRD.md#sgi-6-1), [§ 6.2](../TRD.md#sgi-6-2), [§ 6.3](../TRD.md#sgi-6-3), [§ 6.4](../TRD.md#sgi-6-4), [§ 8.0](../TRD.md#sgi-8-0), [§ 8.4](../TRD.md#sgi-8-4) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=98-10679) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=98-15095) · [Índice](./SPEC_INDEX.md#fluxo-07)

## 1. Business Rules

1. Calcular o painel único pela união de concessões válidas de `groups`, `grants` e `memberships`. Preservar o escopo por ação e unidade. Retirar uma permissão conserva os membros. Remover uma associação conserva as demais.
2. Permitir criar e desativar grupos personalizados e conceder apenas ações do catálogo interno em escopos válidos. A desativação encerra seus vínculos e concessões e preserva o histórico.
3. Manter o bloco do Admin protegido enquanto a atribuição estiver vigente. Permitir mais de um Admin. Proteger o provisionamento pendente e ao menos um Admin ativo após a primeira ativação.
4. Reservar a função de Gestor Geral da matriz a zero ou um titular ativo elegível. Conferir o titular esperado, substituir ou declarar vacância de forma indivisível. Exibir indisponibilidades e avisos pendentes durante a vacância.
5. Reaplicar a elegibilidade nas mudanças de vínculo, unidade e atividade. A vacância aceita pelo Admin não o torna Gestor Geral. Na designação, reavaliar as entregas e os alertas preventivos.
6. Reservar ao Admin a criação e a desativação de setores da empresa, com o Financeiro protegido. A atribuição de setor não cria grupos, conta ou direitos e não depende do módulo de RH.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Somente o Admin gerencia grupos e membros, nomeia ou remove outro Admin por ação própria auditada e designa o Gestor Geral. Impedir que um grupo distribua permissões ou que uma conta receba concessões avulsas.
- Manter a atuação da plataforma e as atribuições reservadas fora do catálogo delegável. Não dar ao Admin acesso operacional só por administrar a empresa.
- Aplicar as exclusividades da § 6.2 e as delegações independentes de leitura, prestação, decisão, exclusão e auditoria.

## 3. Acceptance Criteria

Os itens marcados têm evidência no emulador. Em A06, o resolutor passou para as duas filiais, e as operações de manutenção e verba serão exercidas nos respectivos módulos. Em A37, a designação tornou as obrigações elegíveis por canal; o envio depende da SPEC 27. [Contratos, testes, ambiente e recuperação](../permissoes.md)

### Grupos e escopos

- [ ] [**A06**](../PRD.md#a06) · Um gerente local da filial A com avaliação financeira em toda a empresa atualiza uma manutenção de A e decide uma verba da filial B. A edição da manutenção de veículo da filial B continua negada.
- [x] [**A07**](../PRD.md#a07) · Adicionar um gerente local ao grupo de avaliação habilita a decisão de verba. Com uma conta sem a função de Admin, tanto adicionar como retirar membros é recusado.
- [x] [**A07**](../PRD.md#a07) · Retirar a pessoa do último grupo de avaliação elimina essa capacidade imediatamente e preserva a manutenção local. Em outro ensaio com dois grupos de avaliação, remover apenas um mantém a ação no escopo restante.
- [x] [**A08**](../PRD.md#a08) · O Admin cria um grupo personalizado, seleciona uma permissão do catálogo e inclui uma pessoa da empresa. A pessoa executa a ação autorizada e não consegue delegar permissões a outras contas.
- [x] [**A08**](../PRD.md#a08) · Retirar uma permissão do grupo preserva os membros e elimina o acesso quando nenhum outro grupo concede a ação. Criar código de permissão ou concedê-lo diretamente à pessoa falha.
- [x] [**A25**](../PRD.md#a25) · O Admin de A não consegue editar contas, grupos ou membros da empresa B mesmo quando a identidade de login tem também um vínculo em B.
- [x] [**A25**](../PRD.md#a25) · Incluir membro de outra empresa ou vínculo reservado pela edição comum de membros é recusado.

### Atribuições exclusivas

- [x] [**A36**](../PRD.md#a36) · Nomear um segundo Admin produz registro auditável. Remover ou desativar o último Admin ativo é recusado. Uma alteração comum de grupo não atribui nem remove o bloco protegido.
- [x] [**A36**](../PRD.md#a36) · Dois Admins ativos tentam remover um ao outro ao mesmo tempo. Resta ao menos um ativo, e cada mudança concluída tem autor e instante.
- [x] [**A36**](../PRD.md#a36) · Tentar modificar o bloco protegido ou desativar o grupo reservado falha. Desativar grupo personalizado preserva os acessos dos demais grupos e o histórico.
- [x] [**A37**](../PRD.md#a37) · Remover o Gestor Geral sem substituto é permitido. A empresa fica sem titular e o Admin não pode aprovar pedidos por causa dessa vacância.
- [x] [**A37**](../PRD.md#a37) · Uma conta de filial, uma conta inativa e uma conta de outra empresa são recusadas na nomeação do Gestor Geral. A tentativa por vínculo genérico de grupo também é recusada.
- [ ] [**A37**](../PRD.md#a37) · Duas nomeações simultâneas deixam no máximo um titular elegível. A nomeação válida libera os avisos pendentes pelos canais aplicáveis.
- [x] [TRD § 7.1](../TRD.md#sgi-7-1) · Uma promoção a Admin não habilita a atuação administrativa antes da verificação adicional.
- [x] [TRD § 6.3](../TRD.md#sgi-6-3) · Mesmo com acesso à manutenção de colaboradores, um grupo sem atribuição de Admin não pode administrar setores. O Admin mantém essa ação protegida sem obter por ela permissão de decisão financeira.

## 4. Open Questions

None.
