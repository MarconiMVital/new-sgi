import Link from 'next/link'
import { AccessLayout } from '@/components/auth/layout'
import { Button } from '@/components/ui/button'
export default async function Ended({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string; reason?: string }>
}) {
  const params = await searchParams
  const login = params.scope === 'platform' ? '/platform/login' : '/login'
  return (
    <AccessLayout
      className="session-ended"
      trail={
        <>
          <span className="session-trail">Identificação / </span>Acesso
        </>
      }
      label="Acesso"
      heading="Sua sessão terminou"
      description={
        params.reason === 'suspended'
          ? 'O acesso a esta empresa está suspenso.'
          : 'Entre novamente para continuar.'
      }
      back={login}
      aside={
        <>
          <h2>Tempo de sessão</h2>
          <dl className="grid gap-4">
            <div>
              <dt className="type-caption">Inatividade</dt>
              <dd className="type-control">30 minutos</dd>
            </div>
            <div>
              <dt className="type-caption">Duração máxima</dt>
              <dd className="type-control">12 horas após o login</dd>
            </div>
          </dl>
          <p>Após uma suspensão, aguarde a reativação e faça um novo login.</p>
        </>
      }
    >
      <h2>Autenticação necessária</h2>
      <div className="auth-notice session-notice">
        <strong>Sessão encerrada</strong>
        <p>Por segurança, os dados da empresa foram removidos desta tela.</p>
      </div>
      <div className="auth-actions">
        <Button asChild>
          <Link href={login}>Voltar ao login</Link>
        </Button>
      </div>
    </AccessLayout>
  )
}
