'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { z } from 'zod'
import { Button } from '@/components/ui/button'
import { company } from '@/lib/platform/contracts'
import { errorMessage, PlatformError, request } from './request'

interface Snapshot<T> {
  path: string
  data?: T
  next?: string | null
  error?: string
}
export function useRead<T>(context: string, path: string | null, schema: z.ZodType<T>) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>()
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    setAttempt((n) => n + 1)
  }, [])
  useEffect(() => {
    if (!path) return
    const control = new AbortController()
    void request(context, path, schema, { signal: control.signal })
      .then((reply) => {
        if (!control.signal.aborted)
          setSnapshot({ path, data: reply.data, next: reply.meta?.next_cursor })
      })
      .catch((e: unknown) => {
        if (!control.signal.aborted) setSnapshot({ path, error: errorMessage(e) })
      })
    return () => control.abort()
  }, [context, path, schema, attempt])
  return { ...(snapshot?.path === path ? snapshot : undefined), retry }
}
export function Loading({ error, retry }: { error?: string; retry: () => void }) {
  return error ? (
    <div className="platform-notice error" role="alert">
      <p>{error}</p>
      <Button variant="outline" onClick={retry}>
        Tentar novamente
      </Button>
    </div>
  ) : (
    <p role="status">Carregando…</p>
  )
}
export function useCompanyCommand(context: string) {
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState<{ message: string; code?: string }>()
  const intent = useRef<{ payload: string; key: string }>(undefined)
  const inFlight = useRef(false)
  async function send(path: string, body: object, method: 'POST' | 'PATCH' = 'POST') {
    if (inFlight.current) return
    const payload = JSON.stringify([path, method, body])
    if (intent.current?.payload !== payload) intent.current = { payload, key: crypto.randomUUID() }
    inFlight.current = true
    setBusy(true)
    setIssue(undefined)
    try {
      const result = await request(context, path, company, {
        method,
        body,
        key: intent.current.key,
      })
      intent.current = undefined
      return result.data
    } catch (error) {
      setIssue({
        message: errorMessage(error),
        code: error instanceof PlatformError ? error.code : undefined,
      })
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  return { busy, issue, send }
}
export function CommandError({ issue }: { issue?: { message: string; code?: string } }) {
  if (!issue) return null
  return (
    <div role="alert" className="platform-notice error">
      <p>{issue.message}</p>
      {['STALE_REVISION', 'STATE_CONFLICT', 'INITIAL_SETUP_COMPLETE'].includes(
        issue.code ?? '',
      ) && (
        <Button variant="outline" onClick={() => window.location.reload()}>
          Atualizar empresa
        </Button>
      )}
    </div>
  )
}
