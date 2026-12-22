'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from './button'

export function LoadingRecords() {
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setWaiting(true), 300)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div>
      <span className="sr-only" role="status">
        {waiting ? 'Carregando…' : ''}
      </span>
      {waiting && (
        <div className="sgi-loading-records" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      )}
    </div>
  )
}

export function SuccessNotice({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(true)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const origin = useRef<HTMLElement | null>(null)
  const remaining = useRef(5000)
  const paused = hovered || focused
  useEffect(() => {
    if (!visible || paused) return
    const start = performance.now()
    const timer = window.setTimeout(() => setVisible(false), remaining.current)
    return () => {
      window.clearTimeout(timer)
      remaining.current -= performance.now() - start
    }
  }, [paused, visible])
  if (!visible) return null
  return (
    <div
      className="sgi-success"
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={(event) => {
        if (
          event.relatedTarget instanceof HTMLElement &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          origin.current = event.relatedTarget
        setFocused(true)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
      }}
    >
      <div role="status" aria-atomic="true">
        {children}
      </div>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Dispensar mensagem"
        onClick={(event) => {
          if (event.currentTarget === document.activeElement && origin.current?.isConnected) {
            origin.current.focus({ preventScroll: true })
          }
          setVisible(false)
        }}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}
