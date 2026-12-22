# Ensaio autenticado da SPEC 08 no Dev

Use o projeto pessoal `sgi-dev`, referência `voiwimgnyneiakdcksot`. A conta de teste é o Admin da empresa sintética `F06DEV01`. O roteiro lê a credencial dedicada e confirma que o destino coincide com o destinatário controlado em `artifacts/auth`. Ambos os arquivos devem ser privados, com modo `0600`. Preserve as sessões dos outros usuários durante o ensaio.

## Front local com o banco de Dev

Com Node 24 e o build da feature já existente, inicie em um terminal o servidor local ligado às credenciais de Dev.

```sh
SGI_APP_ORIGIN=http://127.0.0.1:3196 NODE_EXTRA_CA_CERTS=supabase/.temp/sgi-dev-root.crt \
node --env-file=.env.sgi-dev.local --env-file=.env.sgi-dev.runtime.local \
node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3196
```

Em outro terminal da mesma conta, faça o preflight. Ele verifica o ambiente, a referência do banco, o papel do broker e as negativas das seis rotas.

```sh
SGI_APP_ORIGIN=http://127.0.0.1:3196 \
node --env-file=.env.sgi-dev.local --env-file=.env.sgi-dev.runtime.local \
scripts/catalogs-dev-check.ts --dev --preflight
```

Após a aplicação e conferência das migrations aprovadas, repita o último comando sem `--preflight` para executar o smoke autenticado. Quando o roteiro informar que aguarda o código, o titular fornece pelo mecanismo privado `.env.sgi-dev.catalogs-otp.json`, com modo `0600`, uma propriedade `code` contendo os seis dígitos recebidos. O roteiro aceita apenas um arquivo atualizado depois do início dessa tentativa. O roteiro consome e remove o arquivo temporário após ler o código da tentativa. Mantenha credenciais e mensagens fora dos artefatos de revisão.

## Preview da develop

No push integrado, acompanhe os jobs Qualidade SGI e Preview SGI, anote o SHA e o ID do deployment imutável da equipe pessoal. Use o ambiente protegido do projeto com `SGI_PREVIEW_SHA`, `SGI_PREVIEW_DEPLOYMENT_ID` e a proteção de Preview já existente. O comando confere o projeto, repositório, branch, SHA, deployment e host do Supabase na aplicação. A sessão usa a origem configurada para a branch. O roteiro confere o seu vínculo ao deployment antes da autenticação e ao concluir o ensaio.

```sh
node scripts/catalogs-dev-check.ts --preview --preflight
node scripts/catalogs-dev-check.ts --preview
```

## Evidências e limites

O ensaio cria somente cadastros sintéticos na empresa da fixture. A cada execução há dois clientes e três projetos com o mesmo código exclusivo daquela rodada. Confere a resposta do replay, a recusa da duplicata normalizada e a associação de cada nome de cliente ao UUID esperado. Confere também a leitura autenticada de municípios homônimos, tipos, modalidades, grupos e unidades. As capturas de 1.360 e 390 px mostram somente o formulário sintético. O resultado sanitizado fica em `artifacts/preview/spec08-pre-merge` ou em `artifacts/preview/spec08-<sha>`. Registre o caminho, ambiente e resultado na matriz de aceite.

O smoke acima cobre o Admin A. Para validar papéis delegados e acesso cruzado em Dev, identifique dois tenants sintéticos controlados, prepare grants independentes pelo Admin via SPEC 07 e use sessões de navegador separadas. Até esse percurso ocorrer no mesmo deployment, registre o critério hospedado como bloqueado. O percurso autenticado local em dois tenants pode ser repetido com `node scripts/directory-check.ts --catalogs`.
