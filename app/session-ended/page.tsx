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
          <p>30 minutos de inatividade ou 12 horas após o login.</p>
          <p>Após uma suspensão, aguarde a reativação e faça um novo login.</p>
        </>
      }
    >
      <h2>Sessão encerrada</h2>
      <p>Por segurança, os dados da empresa foram removidos desta tela.</p>
      <div className="auth-actions">
        <Button asChild>
          <Link href={login}>Voltar ao login</Link>
        </Button>
      </div>
    </AccessLayout>
  )
}
