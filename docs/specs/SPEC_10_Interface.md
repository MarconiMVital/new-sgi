# Navegação, formulários e estados acessíveis

**Stage:** 3<br>
**Depends on:** [Primeiro acesso, login e recuperação de senha](./SPEC_02_Autenticacao.md), [Grupos, bloco do Admin e designação do Gestor Geral](./SPEC_07_Permissoes.md)<br>
**Source:** [PRD § 6](../PRD.md#prd-6) · [PRD § 7](../PRD.md#prd-7) · [RN11](../PRD.md#rn11), [RN12](../PRD.md#rn12) · TRD [§ 6.4](../TRD.md#sgi-6-4), [§ 16.2](../TRD.md#sgi-16-2), [§ 16.3](../TRD.md#sgi-16-3), [§ 18.0](../TRD.md#sgi-18-0), [§ 18.1](../TRD.md#sgi-18-1), [§ 18.9](../TRD.md#sgi-18-9), [§ 18.10](../TRD.md#sgi-18-10), [§ 18.11](../TRD.md#sgi-18-11) · Figma [Desktop](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-13036) · [Celular](https://www.figma.com/design/lLxE6H2UubCmbx4Qy40YCr/New-SGI?node-id=104-19568) · [Índice](./SPEC_INDEX.md#fluxo-10)

## 1. Business Rules

1. Determinar navegação, consultas e ações pelos direitos atuais da sessão. Manter as funções autorizadas disponíveis nas três faixas da § 18.9. Atalhos de demonstração pertencem apenas ao protótipo.
2. Exibir datas brasileiras, valores em reais e quilômetros. Considerar o dia de São Paulo. Diferenciar ausência de valor, zero, pendência e falha.
3. Conservar seleção, posição e entradas recuperáveis durante navegação, redimensionamento e erros. Ao terminar a sessão, limpar conteúdo protegido e segredos.
4. Exigir confirmação das operações indicadas na § 16.2. Prevenir repetição durante o processamento. Iniciar aceites de risco desmarcados e limitar cada aceite à revisão apresentada.
5. Usar a Biblioteca SGI 0.3 como referência web aprovada para a v1, com Tailwind CSS, shadcn/ui, DM Sans e IBM Plex Mono locais. Manter os 67 tokens e os oito estilos de texto da § 18. Excluir dados de demonstração.
6. Admitir ajustes técnicos de acessibilidade após conferir contraste, foco, teclado, leitor de tela, toque e fidelidade visual, sem alterar silenciosamente a referência.

## 2. Permissions

Conforme a [matriz do TRD, § 6](../TRD.md#sgi-6), aplicar as seguintes restrições.

- Aplicar as permissões da operação em cada tela. Uma opção indisponível só pode revelar o motivo se a pessoa puder conhecer o dado. A ocultação do controle não decide o acesso.
- Apresentar somente itens, filtros, quantidades e arquivos do escopo permitido. Aplicar a mesma regra à abertura por link e à volta pelo histórico.

## 3. Acceptance Criteria

### Navegação e conteúdo

- [x] [TRD § 18.9](../TRD.md#sgi-18-9) · Em 390 × 844 e 1.360 × 900, a última ação de cada fluxo fica alcançável sem encobrir o foco. Em 767, 768, 1.199 e 1.200 px a transição preserva busca, foco, seleção e edição.
- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · Pelo teclado, o menu identifica a página atual e percorre os itens na ordem visual. Escolher uma página fecha o menu. Reabrir e cancelar com Esc devolve o foco ao botão de origem.
- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · O leitor de tela associa cada célula ao cabeçalho. No cartão móvel, a mesma identidade, situação, valores e ações permanecem rotulados. Voltar do detalhe recupera filtro, página e posição.
- [x] [TRD § 16.2](../TRD.md#sgi-16-2) · Um evento às 23h59 de São Paulo permanece no dia indicado. O minuto seguinte inicia o novo dia. Verificar na tela “R$ 1.234,56”, “0 km” e um valor ausente distinguível de zero.
- [x] [**A29**](../PRD.md#a29) · Encerrar a sessão em outra aba remove o conteúdo protegido ao receber a revogação. Reabrir o endereço não revela o último resultado.

### Interação e recuperação

- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · Buscar no seletor, percorrer com as setas e confirmar com Enter seleciona o identificador exibido. Esc cancela a escolha seguinte e mantém a anterior.
- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · Submeter dois campos inválidos direciona o foco para o primeiro. Os erros ficam associados aos campos, são anunciados com texto e os dados válidos permanecem preenchidos.
- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · Abrir uma confirmação destrutiva mostra o alvo, o efeito e o foco inicial na saída segura. Tab permanece no diálogo. Esc e Cancelar devolvem o foco à origem sem gravar.
- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · Confirmar duas vezes enquanto a operação está pendente gera um único resultado. Um erro recuperável oferece nova tentativa e mantém o motivo ou a correção visível.
- [x] [TRD § 18.9](../TRD.md#sgi-18-9) · Com espera superior a 300 ms, a lista reserva espaço e comunica carregamento uma vez. Os estados vazio, filtro sem resultado e falha oferecem respectivamente criação se permitida, limpar filtro e tentar novamente.
- [x] [TRD § 18.9](../TRD.md#sgi-18-9) · O sucesso anunciado não move o foco, permite dispensa e some após 5 s sem interação. O temporizador pausa sob o ponteiro ou com foco. Um impedimento continua legível depois desse prazo.

### Tema e acessibilidade

- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · O campo único de código permite colar, editar e corrigir seis dígitos com zero inicial. O nome do campo, o erro e a possibilidade de reenvio são anunciados sem depender da cor.
- [x] [TRD § 18.9](../TRD.md#sgi-18-9) · Cada alvo de toque mede ao menos 44 × 44 px. O foco tem contorno contínuo de 2 px e separação de 2 px. A lista do controle ativo aparece sobre o diálogo sem liberar o fundo.
- [x] [TRD § 18.9](../TRD.md#sgi-18-9) · Com movimento padrão, controle e painel usam 120 e 180 ms. Com redução de movimento ativa, ambos usam 0 ms e mantêm a mesma resposta.
- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · Conferir os estados padrão, sob ponteiro, pressionado, com foco, inativo e em envio. Texto normal mantém contraste de 4,5∶1 e limites funcionais de 3∶1 nos fundos previstos, inclusive no destaque aqua.
- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · Sem imagem, o avatar mostra as iniciais do nome permitido. Sem nome acessível, o ícone neutro tem descrição. Um ícone de ação tem nome anunciado pelo leitor de tela.
- [x] [TRD § 18.10](../TRD.md#sgi-18-10) · A comparação do tema com a biblioteca encontra as 67 propriedades documentadas no contrato, com os nomes, valores, unidades e referências da § 18.10.

### Referência web aprovada

- [x] [TRD § 18.1](../TRD.md#sgi-18-1) · Com requisições externas de fontes bloqueadas, conferir as duas famílias locais, pesos, carregamento alternativo e ausência de corte de rótulos em desktop e celular.
- [x] [TRD § 18.11](../TRD.md#sgi-18-11) · Comparar os componentes renderizados com as variantes e tokens da biblioteca. Documentar ajustes de acessibilidade. Conferir que leitor de tela anuncia inspeção, recusa, estado do link e faixa de consumo sem depender apenas de cores.

Os ambientes, as comparações visuais, as provas de revogação, o ensaio de leitor de tela e os limites de integração dos 19 itens estão na [matriz de evidências](../evidencias/interface/README.md).

## 4. Open Questions

None.
