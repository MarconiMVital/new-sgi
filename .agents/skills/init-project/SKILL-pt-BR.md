# Inicializar o projeto no Codex

Versão em português das instruções de `SKILL.md`. O Codex carrega o arquivo em inglês; esta cópia é para consulta.

Use o assistente de configuração do new-sgi no Codex quando o usuário pedir explicitamente para inicializar o projeto ou executar `init-project.mdc`. Não use para programação de rotina, inspeção do repositório ou alterações no próprio assistente.

1. Localize a raiz do repositório Git. Leia `AGENTS.md` e `init-project.mdc` na íntegra. O arquivo `init-project.mdc` na raiz é o fluxo oficial para todas as ferramentas compatíveis.
2. Faça uma pergunta de levantamento por vez, preservando o trabalho existente. Considere o Codex a ferramenta atual e pergunte se o projeto gerado também deve oferecer suporte a Cursor ou Claude Code.
3. Não instale dependências, gere arquivos ou altere o Git durante o levantamento. Resuma a configuração prevista e aguarde confirmação antes de prosseguir.
4. Siga os caminhos e as verificações do assistente para as ferramentas escolhidas. Se um recurso necessário estiver indisponível, registre a etapa bloqueada em vez de dizer que foi concluída.

Para executar o mesmo assistente sem o seletor de skills, peça ao Codex: `Execute init-project.mdc no Codex.`
