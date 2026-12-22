import { formatInstant } from '@/lib/format'

type LinkStatusProps = { state: 'active'; expiresAt: string } | { state: 'expired' | 'revoked' }

// A autorização e a validade são resolvidas pelo servidor em cada abertura.
export function LinkStatus(props: LinkStatusProps) {
  return (
    <p aria-live="polite" aria-atomic="true">
      {props.state === 'active'
        ? 'Acesso mediante autenticação até ' + formatInstant(props.expiresAt) + ' (São Paulo).'
        : props.state === 'expired'
          ? 'Link expirado. O prazo de acesso terminou.'
          : 'Link revogado. O acesso foi encerrado.'}
    </p>
  )
}
