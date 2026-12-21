import Image from 'next/image'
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
        link.path.split('/')[2] === active || (active === 'home' && link.path === '/workspace')
          ? 'page'
          : undefined
      }
    >
      <Image alt="" src={link.icon} width={22} height={22} />
      {link.label}
    </Link>
  ))
}
