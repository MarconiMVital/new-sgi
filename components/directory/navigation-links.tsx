import Image from 'next/image'
import { ClipboardList, Truck, Wallet } from 'lucide-react'
import Link from 'next/link'
import type { directoryLinks } from './navigation'

export function NavigationLinks({
  links,
  active,
}: {
  links: ReturnType<typeof directoryLinks>
  active: string
}) {
  return links.map((link) => (
    <Link
      key={link.path}
      href={link.path}
      className="platform-current directory-nav"
      aria-current={
        (link.path === '/workspace/requests/queue' || link.path === '/workspace/requests/transport'
          ? active === link.path.split('/')[3]
          : link.path.split('/')[2] === active) ||
        (active === 'home' && link.path === '/workspace')
          ? 'page'
          : undefined
      }
    >
      {link.path.startsWith('/workspace/requests') ? (
        <ClipboardList size={22} aria-hidden="true" />
      ) : link.path.startsWith('/workspace/vehicles') ? (
        <Truck size={22} aria-hidden="true" />
      ) : link.path === '/workspace/allowances' ? (
        <Wallet size={22} aria-hidden="true" />
      ) : (
        <Image alt="" src={link.icon} width={22} height={22} />
      )}
      {link.label}
    </Link>
  ))
}
