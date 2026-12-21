import type { KeyboardEvent } from 'react'

export function keepDialogFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return
  const elements = event.currentTarget.querySelectorAll<HTMLElement>(
    'button:enabled, input:enabled:not([type="hidden"]), select:enabled, textarea:enabled, a[href]',
  )
  const controls = Array.from(elements).filter(
    (node) => node.tabIndex >= 0 && !node.closest('[hidden], [inert]'),
  )
  const first = controls.at(0)
  const last = controls.at(-1)
  if (!first || !last) return
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}
