# SPEC 10 · Leitura com Orca

Em 21/12/2026, o Orca 43.1 leu quatro componentes da feature em Firefox 153.9.0esr no Debian 12. O ensaio usou teclado virtualizado, AT-SPI, uma tela Xvfb de 1360 × 900 e dados sintéticos. A síntese passou pelo Speech Dispatcher 0.11.4 e eSpeak NG com saída ALSA nula. Os trechos abaixo vêm do registro `SPEECH OUTPUT` do Orca. O leitor usou nomes de papéis em inglês e os componentes forneceram seus textos em português.

| Componente e interação | Evidência observada |
| --- | --- |
| Abrir `AttachmentPicker` com Enter | O Orca disse “Cancelar push button.”. O estado de foco do AT-SPI mostrou Cancelar → Nome do documento com Tab e Nome do documento → Cancelar com Shift+Tab. |
| Salvar e consultar novamente a inspeção | O foco permaneceu em Cancelar durante o envio. O Orca disse “Verificando inspeção…” e “Inspeção pendente. O arquivo permanece indisponível.”. Após Verificar inspeção, disse “Arquivo recusado pela inspeção. Escolha outro arquivo.”. O seletor recebeu foco e o leitor apresentou seu limite e a correção. Escape devolveu o foco ao botão Adicionar documento. |
| Percorrer `UsageSummary` com setas | O leitor identificou os termos “Documentos de veículos” e “Relatórios”. Os respectivos valores foram “0 arquivos · 0 bytes description value.” e “2 arquivos · 20 bytes description value.”. O Orca leu “Medição de 20/12/2026, 06:10 (São Paulo).”, “Crítico.” e “Recurso compartilhado · 95% de 100 bytes.”. |
| Ler `LinkStatus` ao entrar e mudar o estado | A leitura por linhas anunciou “Acesso mediante autenticação até 21/12/2026, 10:00 (São Paulo).”. As atualizações anunciaram “Link expirado. O prazo de acesso terminou.” e “Link revogado. O acesso foi encerrado.”. |
| Entrar na tabela de `UnitList` com T e navegar com Alt+Shift+setas | O Orca disse “table with 2 rows 3 columns”, “Unidade column header.” e “Unidade demonstrativa link.”. Ao mover para a direita, leu “Tipo”, “Matriz.” e “Row 2, column 2.”. Na coluna seguinte leu “Município / UF”, “Não informado.” e “Row 2, column 3.”. |

O ensaio encontrou perda de foco para o documento quando o botão de envio se desabilitava e passagem de Tab para a barra do Firefox no limite do diálogo. Depois dos ajustes, o foco percorreu os controles descritos na tabela. O Orca também anunciava apenas “statusbar.” ao ler o nível de consumo e o estado inicial do link por linhas. Os parágrafos com `aria-live="polite"` e `aria-atomic="true"` passaram a fornecer o conteúdo tanto na leitura inicial quanto, para o link, nas mudanças de estado.

## Reprodução

1. Em uma sessão gráfica descartável de Debian 12, iniciar D-Bus, AT-SPI, Firefox ESR e Orca com `orca -e speech -d braille --debug-file /tmp/orca.log`. Para um display virtual sem saída física, configurar o Speech Dispatcher com `AudioOutputMethod "alsa"`, `AudioALSADevice "null"` e `DefaultModule espeak-ng`.
2. Montar os componentes do checkout com Vite e React no padrão de [tests/files-browser](../../../tests/files-browser). Servir em loopback. No anexo, usar um arquivo PDF sintético, uma resposta de reserva, transferência TUS local e duas respostas sucessivas na conclusão, primeiro `pending` e depois `FILE_UNSAFE`. Nesta execução, a montagem preencheu nome e arquivo programaticamente.
3. Para consumo, passar duas categorias agregadas, dois arquivos de 20 bytes no total, capacidade compartilhada de 100 bytes, 95% e nível crítico. Para o link, começar em `active` com expiração em `2026-12-21T13:00:00Z` e atualizar para `expired` e `revoked`. Para unidades, fornecer uma matriz fictícia sem município à resposta da lista.
4. Repetir as teclas da tabela. Conferir o controle focado em AT-SPI e extrair as linhas de fala com `rg 'SPEECH OUTPUT' /tmp/orca.log`. O ensaio usou os componentes e seus manipuladores de eventos do checkout. Reserva, serviço de arquivos e medição foram simulados localmente.

Esta evidência cobre a apresentação com Orca em Firefox de desktop. Leitor em telefone físico, transporte hospedado, varredura de malware, produção do evento de negócio, autorização de acesso ao arquivo e entrega de link exigem ensaios próprios.
