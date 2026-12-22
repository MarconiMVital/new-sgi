# Cadastro global, primeiro Admin e suspensão

**Stage:** 2<br>
**Depends on:** [Isolamento de empresas e integridade das operações](./SPEC_01_Isolamento.md), [Primeiro acesso, login e recuperação de senha](./SPEC_02_Autenticacao.md)<br>
**Source:** [PRD F06](../PRD.md#f06) · [PRD § 7](../PRD.md#prd-7) · [RN01](../PRD.md#rn01), [RN11](../PRD.md#rn11), [RN12](../PRD.md#rn12) · TRD [§ 4.2](../TRD.md#sgi-4-2), [§ 5.7](../TRD.md#sgi-5-7), [§ 6.3](../TRD.md#sgi-6-3), [§ 7.6](../TRD.md#sgi-7-6), [§ 8.0](../TRD.md#sgi-8-0), [§ 8.6](../TRD.md#sgi-8-6), [§ 11.1](../TRD.md#sgi-11-1), [§ 12.1](../TRD.md#sgi-12-1), [§ 18.11](../TRD.md#sgi-18-11) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-10502) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=97-14563) · [Índice](./SPEC_INDEX.md#fluxo-03)

## 1. Business Rules

1. Representar em `companies` uma empresa com código curto, exclusivo e imutável, nome, CNPJ e situação. Permitir a edição global somente do nome e do CNPJ. Manter as unidades sob a mesma empresa.
2. Reservar em `provisioning` a configuração inicial única de matriz, primeiro colaborador, conta e atribuição protegida de Admin. Uma falha no envio de ativação permite retomar a mesma conta.
3. Na empresa que recebe o Bubble, conciliar a matriz e a primeira pessoa com o mapa de migração. Uma mesma pessoa conciliada não pode ser duplicada pelo provisionamento.
4. Ao suspender, preservar registros e acessos configurados, impedir novas sessões internas e revogar imediatamente todas as sessões da empresa. Reativar somente a possibilidade de novo login.
5. Apresentar consumo por empresa e categoria em bytes e quantidade de arquivos, com instante da medição e alertas. Não impor cota comercial agregada na v1.
6. No provisionamento, carregar sete setores, nove tipos de veículo e sete modalidades da § 8.0, uma única vez, inclusive sem RH. O Superadmin não administra essas listas internas.
7. Comparar consumo com a capacidade técnica efetiva do recurso. Para capacidade compartilhada, calcular o percentual no conjunto e manter a visão por empresa agregada. Informar no painel a partir de 70%, alertar no painel e por e-mail a partir de 85% e elevar para crítico nos dois canais a partir de 95%. Não bloquear a empresa por atingir uma faixa.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Usar `platform.company` na sessão global verificada. Restringir o Superadmin a F06, inclusive quando a empresa estiver suspensa.
- Reservar ao Admin da empresa as operações internas após a configuração inicial. Impedir que o Superadmin se conceda acesso operacional ou consulte arquivos, relatórios, pessoas e grupos internos.
- Nenhum perfil pode excluir empresas.

## 3. Acceptance Criteria

O [registro de validação de F06](../empresas.md) reúne os testes do emulador, a comparação visual e o percurso do primeiro Admin no `sgi-dev`, incluindo o estado da entrega pela Brevo.

- [ ] [**A24**](../PRD.md#a24) · Uma empresa cadastrada com matriz e duas filiais aparece em uma única linha global. As três unidades continuam distinguíveis internamente.
- [ ] [TRD § 8.6](../TRD.md#sgi-8-6) · Na proposta de formato, aceitar códigos alfanuméricos de três e doze posições. Recusar duas e treze posições. Ao variar apenas a caixa das letras, impedir um segundo cadastro equivalente.
- [ ] [**A28**](../PRD.md#a28) · Criar empresa com código repetido ou editar o código de uma empresa existente falha. Alterar somente nome ou CNPJ preserva os vínculos.
- [ ] [**A28**](../PRD.md#a28) · Uma falha após a criação da conta seguida de repetição conserva uma matriz, um primeiro colaborador e um Admin. Uma segunda configuração independente é recusada.
- [ ] [**A28**](../PRD.md#a28) · O Superadmin vê a situação da configuração, sem obter senha, código de ativação ou listagem interna. A tentativa de designar a si mesmo é negada.
- [ ] [**A28**](../PRD.md#a28) · Tentar excluir a empresa com qualquer perfil ou abrir seu conteúdo operacional com acesso global não altera nem revela dados.
- [ ] [**A29**](../PRD.md#a29) · Com duas sessões de A e uma de B, suspender A informa a suspensão e encerra as duas sessões de A imediatamente. Novas entradas em A são negadas. B continua a operar.
- [ ] [**A30**](../PRD.md#a30) · Reativar A mantém as duas sessões anteriores inválidas. Uma nova sessão encontra os arquivos, permissões e históricos preservados.
- [ ] [**A54**](../PRD.md#a54) · O painel global apresenta totais e alertas da medição sem nome, caminho, identificador ou link de nenhum arquivo.

### Provisionamento e consumo

- [ ] [**A28**](../PRD.md#a28) · Repetir a configuração não duplica setores ou catálogos nem substitui a personalização da empresa. O Superadmin não consegue alterá-los.
- [ ] [**A54**](../PRD.md#a54) · Com limite de 1.000 unidades de armazenamento, 699 não geram alerta, 700 geram informação no painel, 850 geram atenção nos dois canais e 950 geram alerta crítico nos dois canais.
- [ ] [TRD § 12.1](../TRD.md#sgi-12-1) · Repetir uma medição na mesma faixa não duplica aviso. Um salto direto para a crítica comunica a maior faixa. Não expor dados pessoais ou documentos, criar cota comercial nem bloquear a empresa.

## 4. Open Questions

None.
