# SGI · Manual setup

Para configurar Auth, remetente e credenciais do SGI, siga o [roteiro da autenticação em desenvolvimento](./docs/autenticacao.md#aplicar-ao-supabase-de-desenvolvimento).


The [Portuguese quick start](./README.md) runs locally with synthetic data and no credentials. This checkout has a Git remote, local `develop` and `feature/sgi-foundation` branches and a link to the existing development Supabase project. See the [verified configuration](./implementation.md#supabase-de-desenvolvimento). Hosting, email delivery and production remain separate steps.

## 1. Quick Checklist

- [ ] Confirm Git identity, GitHub account and Vercel team before publishing branches or configuring hosting. Keep unrelated sessions separate.
- [ ] Select the pinned Node and Deno versions. Run the local checks in the [README](./README.md). Review the existing product documents and the new foundation separately.
- [ ] Publish the reviewed branches when authorized. Protect `develop` and `main`. Restrict the GitHub environment `sgi-dev` to reviewed code on `develop`.
- [x] Check the personal Supabase account and link the existing **SGI** project as `sgi-dev`. Verify Auth, Data API, migrations, extensions and four private buckets.
- [ ] Add the verified Preview origin to Auth when available. Provision integration secrets and controlled recipients before enabling any external delivery.
- [ ] Verify hosting eligibility. Configure Vercel Preview, the protected CI environment and the Git integration before enabling hosted tests.
- [ ] Validate the merged `develop` SHA in the cloud. Record functional acceptance, repeat the report experiment in the hosted runtime and resolve any limits.
- [ ] At the authorized real-user pilot, arrange the approved paid plans, legal review, monitoring, recovery rehearsals and restricted access.
- [ ] Only when preparing to publish, create an independent `sgi-prod` project. Obtain Marconi Vital’s explicit release approval before production changes.

## 2. GitHub & Git Strategy

The configured repository is [MarconiMVital/new-sgi](https://github.com/MarconiMVital/new-sgi). Verify it in this checkout. Check the credentials used by Git, the terminal and each plugin separately. A different window may share global configuration.

```sh
git remote get-url origin
git status --short --branch
git branch -vv
git config --get user.name
git config --get user.email
```

Set missing identity values with `git config --local` in this repository. Use separate terminal credentials for unrelated accounts. For LowCode Agency projects use the plugin accounts for `marconi@lowcode.agency`. Avoid global account changes.

1. Fetch the remote and verify whether a remote `develop` exists. If it does, reconcile its history first. With authorization and no conflicting remote branch, use `git push -u origin develop` to establish the baseline. Avoid force pushes.
2. On `feature/sgi-foundation`, review the pre-existing PRD, architecture decisions, TRD, SPECs and SDD skills alongside the changes. Stage selected paths and hunks. Include the lockfiles, agent manifests and tests. Inspect `git diff --cached --check` and `git diff --cached` before creating atomic Conventional Commits in English. Keep private keys, real data and local artifacts out of Git.
3. Run all [local checks](./README.md#verificações-locais). After authorization, push the work with `git push -u origin feature/sgi-foundation` and open a PR into `develop`. For later work start from an up-to-date `develop` using `feature/`, `fix/`, `hotfix/`, `refactor/` or `docs/`.
4. In [GitHub settings](https://github.com/MarconiMVital/new-sgi/settings/rules), protect both branches. Require PR review, successful **Qualidade SGI**, up-to-date branches, renewed approval after changes, and block direct pushes, deletion and force pushes. Review workflow files, deployment settings and scripts closely. Select the named check after its first run. Restrict production approvals to Marconi Vital.
5. After integration, verify **Preview SGI** on the push to `develop`. It is a post-merge check. The PR to `main` checks that this job actually passed on the source SHA and that the merge would preserve the tested file tree. Keep evidence of the Preview URL, SHA, applicable SPECs, negative tests, reviewer and result. If cloud checks are unavailable, hold the promotion. Resolve conflicts in `develop` and repeat validation.
6. A successful PR allows review of the release. Production deployment is a separate manual action. Follow [the release plan](./implementation.md) and record authorization.

## 3. Environment Variables

Copy [.env.local.example](./.env.local.example) with `cp -n .env.local.example .env.local`. Leave unneeded credentials unset. Configure each value only in the service that consumes it. Never use the browser, chat, version control, screenshots or CI logs to transport privileged keys.

| Values | Source and scope |
| --- | --- |
| `SGI_ENV`, `SGI_APP_ORIGIN` | Use `local` and `http://127.0.0.1:3107` locally. Use `development` and the approved Preview origin in development. Reserve `production` and its HTTPS origin for release. The origin is reserved for the authentication layer. |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Use the local API and publishable key from `supabase status`, or the project URL and public key from the project’s Connect dialog and Settings → API Keys. Preview must point to `https://<dev-ref>.supabase.co`. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Optional legacy JWT with role `anon` from API Keys. The web factory prefers the publishable key. The hosted verification uses the publishable key. |
| `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | Administrative use only. Legacy service-role key under API Keys and a database URI from Connect → Connection String. Keep both outside the interactive app and ordinary CI. The local integration test reads the emulator credentials directly. |
| `SGI_REPORT_PROBE_KEY` | Generate with `openssl rand -hex 32`. Use a separate random value for each test environment. This is an extra check in addition to gateway JWT verification. Remove it after testing. Never enable the probe in production. |
| `SGI_SESSION_ENCRYPTION_KEY`, `SGI_OTP_PEPPER` | Future auth broker secrets. Generate independent high-entropy keys in the secret manager, document rotation and confirm encoding with the Stage 1 implementation. |
| `BREVO_API_KEY` and `BREVO_ACCESS_FROM`, `BREVO_NOTIFICATIONS_FROM`, `BREVO_REPORTS_FROM` | Generate a transactional API key in Brevo and verify senders there. Configure the project’s Edge Function secrets when implementing delivery. Store SMTP credentials separately in Supabase Auth. |
| `SGI_ALLOWED_RECIPIENTS`, `SGI_JOB_SECRET` | Maintain a development allowlist of controlled inboxes. Generate a separate high-entropy credential for authenticated internal jobs and provision it in Supabase Vault and the intended functions. These controls belong to the future dispatcher. |
| `SENTRY_DSN`, `BETTER_STACK_HEARTBEAT_URL` | Future monitoring values from the matching Sentry project and Better Stack heartbeat. Configure separately after privacy filters are tested. |
| CI variables and secrets | See section 5. Do not copy a complete application environment into CI. The workflow generates `SGI_PREVIEW_URL` and `SGI_PREVIEW_SHA` from the verified deployment and commit. |

To run the local proof, follow [Testes com Supabase local](./README.md#testes-com-supabase-local). The only values the synthetic functions need from the local file are `SGI_ENV` and `SGI_REPORT_PROBE_KEY`. Keep Docker on the intended local socket.

## 4. Supabase and Brevo

### Development now

1. Select the existing **SGI** project in the personal [Supabase Dashboard](https://supabase.com/dashboard). It is the development project on the Free plan in `us-west-2` with PostgreSQL 17.12. Keep its reference separate from the local ID `new-sgi`. Follow the [read-only verification guide](./README.md#verificar-o-supabase-de-desenvolvimento) to run `npm run check:dev` without a personal access token.
2. Under Authentication → Providers, enable email and password. Disable public registration and anonymous users. Require verification and the approved password policy. In URL Configuration, set the correct site and allow only the intended return URLs. Test locally with the configured loopback ports. Keep SGI’s additional administrative OTP and session revocation under the application’s own checks.
3. Keep only `public` exposed. Review grants, RLS, functions, private buckets and Storage access. The two foundation migrations and the four buckets declared in [config.toml](./supabase/config.toml) have already been applied. Before any later `supabase seed buckets --linked`, compare settings with the intended project. The command can overwrite existing bucket properties. Keep the 25 MiB development ceiling separate from the 10,000,000-byte limit per new operational attachment.
4. Authenticate the CLI in an isolated profile or terminal. If another login is active, use a dedicated shell and a scoped `SUPABASE_ACCESS_TOKEN` from the Supabase account settings, or use `supabase login` in the intended profile. Do not sign another project out. For the following commands, set `SGI_DEV_PROJECT_REF` to the verified dev reference in that shell. Check the displayed target before every linked command.

```sh
supabase link --project-ref "${SGI_DEV_PROJECT_REF:?Set the dev project reference}"
supabase migration list --linked
supabase db push --linked --dry-run
```

5. Develop schema changes against `supabase start`. Use `supabase migration new descriptive_name` for a new versioned migration, or use `supabase db pull descriptive_name --local --yes` to capture a reviewed local change. Inspect generated SQL and permissions. Apply from scratch in a disposable local database and run `npm run test:db`. Keep remote changes behind review.
6. After approval of the target and migration diff, apply the reviewed migrations with `supabase db push --linked` against `sgi-dev` only. Confirm the history with `supabase migration list --linked`. Test denial, revocation and cross-company access with synthetic data. Use Supabase’s advisors. Never run a local fixture suite on a hosted database.
7. For the hosted report experiment, provision only the development probe secrets in Edge Functions → Secrets. When authorized, deploy `report-pdf` and `report-xlsx` separately with `supabase functions deploy report-pdf --project-ref "$SGI_DEV_PROJECT_REF"` and the matching XLSX command. Keep JWT verification enabled. Invoke from a trusted test runner using a valid JWT and the dedicated `x-sgi-probe-key` header. The request body accepts only `rows` with a supported size. Remove the probe key after the test. Never publish the probe to production. The full queue-to-storage benchmark still needs the real dispatcher.
8. In [Brevo](https://app.brevo.com/), verify a common sender and controlled test inboxes. Use a separate API key for the future [transactional HTTPS integration](https://developers.brevo.com/reference/send-transac-email). Enter Brevo’s SMTP host, port, login, SMTP key and sender in [Supabase Auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp). Do not put the SMTP key in the web app. Start with captured mail locally. Before enabling external delivery, require an explicit recipient allowlist, reconciliation for ambiguous results and logs free of personal data.

### Production later

Prepare **sgi-prod** only for the approved release. Use a separate database, Auth configuration, Storage, Vault, keys, jobs, mail routes, backups and access list. Keep an isolated release checkout. Confirm the production reference, reviewed commit, backup and recovery plan. After explicit release authorization, use `supabase link --project-ref "${SGI_PROD_PROJECT_REF:?Set the approved production reference}"`, verify `supabase migration list --linked` and `supabase db push --linked --dry-run`, then apply the approved migrations with `supabase db push --linked`. Deploy production functions only after review. Keep the development checkout linked exclusively to development.

## 5. Vercel and GitHub Actions

1. Check [Vercel plan eligibility](https://vercel.com/docs/plans/hobby). Hobby is for personal, non-commercial work. For this business application, keep testing locally unless an eligible arrangement is available. Do not buy a plan early or bypass the required cloud check.
2. In the intended [Vercel team](https://vercel.com/new), prepare a Next.js project for the repository root. Use Node.js 24, npm and the default Next build. Prefer [São Paulo, gru1](https://vercel.com/docs/regions). Next.js 16 uses the Proxy convention. Follow [the SGI rule](./.cursor/rules/nextjs-proxy.mdc) and avoid `middleware.ts`.
3. Check the initial deployment path before connecting GitHub. The original `main` may predate [vercel.json](./vercel.json). If import would publish that branch immediately, set up the project without a production deployment first. Keep `main` as the production branch. Disable [automatic production domain assignment](https://vercel.com/docs/deployments/promoting-a-deployment). Use the project’s [Ignored Build Step](https://vercel.com/kb/guide/how-do-i-use-the-ignored-build-step-field-on-vercel) as an additional Git safeguard with `test "$VERCEL_GIT_COMMIT_REF" != "develop"`. Exit 0 skips a build. Connect the intended repository only after the safeguards are ready. Confirm [Git deployment rules](https://vercel.com/docs/project-configuration/git-configuration) permit only `develop` automatically. Review the first Preview before adding secrets.
4. Under Settings → Environment Variables, scope `SGI_ENV=development` and the public dev Supabase values to Preview on `develop`. Set the approved origin when needed. Enable [system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables), including `VERCEL_ENV` and `VERCEL_GIT_COMMIT_SHA`. Keep deployment protection on. Leave Production unconfigured until release, then provide independent production values. Never promote a development environment file.
5. Under [GitHub environments](https://github.com/MarconiMVital/new-sgi/settings/environments), create `sgi-dev` with deployment branch `develop` and appropriate reviewers. Under **Settings → Secrets and variables → Actions**, use protected environment scopes for the following values. Never put credentials in a PR, issue or artifact.

| Name | GitHub scope and source |
| --- | --- |
| `SGI_DEV_PROJECT_REF`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Environment variables from the development project’s Settings and API Keys. The ref is the 20-character project identifier. |
| `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | Environment variables from the Vercel team and project settings. Verify the organization and project independently. |
| `VERCEL_TOKEN` | Environment secret scoped to the correct team with the minimum access needed to [list deployments](https://vercel.com/docs/rest-api/reference/endpoints/deployments/list-deployments). The verification step only reads metadata. |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Environment secret from [Protection Bypass for Automation](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation) for the protected Preview. The test exchanges it for a scoped cookie without following redirects. |
| `GITHUB_TOKEN` | Generated per job by GitHub. Read-only access to contents and [workflow runs](https://docs.github.com/en/rest/actions/workflow-runs) as configured. |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` | Reserved for future, separately approved migration automation. Use the account’s access token settings and the project database password manager. The current CI does not require these secrets. |

6. Verify the first `develop` push. Confirm the quality job passes, then review Preview access. The workflow locates the ready GitHub deployment by team, project, repository, branch and commit. It checks email confirmation, permitted login methods, disabled public registration and eight denied Data API schemas. It compares the rendered commit and Supabase hostname before running browser tests. Review actual integrations separately. If the job cannot run, correct the configuration and rerun on the same SHA. Never substitute another deployment or mark an unexecuted check as passed.

## 6. Pilot and release gates

- **Before real users** — validate retention rules, lawful handling, recipients, support ownership, incident response and access lists. Stop destructive dev tests. At the agreed pilot milestone arrange Vercel Pro, Supabase Pro with PITR and paid transactional Brevo. Keep the pilot inside a controlled `sgi-dev` phase. Split verified sender identities for access, notifications and reports.
- **Before release** — configure [Sentry](https://sentry.io/) and [Better Stack](https://betterstack.com/) for each environment. Validate scrubbing, resource alerts, delivery failures, queue age and backup freshness. Test database and object restoration independently. Verify capacity and [report budgets](./docs/relatorios.md) with the target workload.
- **Release only** — follow Stage 6 and the approved migration plan. Complete both rehearsals, reconciliation and a timed rollback. Verify the domain, DNS, certificates, callbacks and production secrets. Confirm the tested file tree and Marconi Vital’s approval. Stage a production build with its own settings, test it, and manually assign production traffic. Verify access, isolation, reports, backups and monitoring. Keep the previous system read-only after cutover.

## 7. Next Steps: Your PRD & Implementation Plan

The [PRD](./PRD.md) and [implementation plan](./implementation.md) already contain SGI requirements. Keep the existing 30 specifications and their 60 acceptance scenarios. Preserve the history of decisions and test evidence.

1. Review PRD sections 1–3 for users, outcomes, features and rules, sections 4–6 for data, APIs and UX, sections 7–8 for service levels and technology, and sections 9–10 for deferred work and technical decisions. Ask “Help me fill in the PRD” for a guided review of changes.
2. After a material product change, ask “Regenerate implementation.md from the PRD”. Reconcile the TRD, SPECs, the seven implementation stages, AGENTS.md and the architecture log. Preserve completed work and distinguish proposed requirements from measured results.
3. Verify that each F01–F06 feature has a Stage 4 task, each rule and scenario has an owner, actual schema changes have tests, and the [decision record](./architecture-decisions.md#fundacao-sgi) reflects the current scope. Continue Stage 0 with the cloud checks that remain open.
