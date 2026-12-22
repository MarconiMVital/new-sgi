'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { z } from 'zod'
import type { AllowanceCounts } from '@/lib/allowances/contracts'
import { LoadingRecords } from '@/components/ui/feedback'
import { Button } from '@/components/ui/button'
import { company, type ModuleIssueField } from '@/lib/platform/contracts'
import { errorMessage, PlatformError, request } from './request'

interface Snapshot<T> {
  version: number
  path: string
  context: string
  attempt: number
  data?: T
  total?: number
  counts?: AllowanceCounts
  pendingCents?: string
  cursorRestarted?: boolean
  next?: string | null
  error?: string
  errorCode?: string
}
export function useRead<T>(
  context: string,
  path: string | null,
  schema: z.ZodType<T>,
  directory = false,
  version = 0,
) {
  const [snapshot, setSnapshot] = useState<Snapshot<T>>()
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    setAttempt((n) => n + 1)
  }, [])
  useEffect(() => {
    if (!path) return
    const control = new AbortController()
    void request(context, path, schema, { signal: control.signal, directory })
      .then((reply) => {
        if (!control.signal.aborted)
          setSnapshot({
            version,
            path,
            context,
            attempt,
            data: reply.data,
            next: reply.meta?.next_cursor,
            cursorRestarted: reply.meta?.cursor_restarted,
            total: reply.meta?.total,
            counts: reply.meta?.counts,
            pendingCents: reply.meta?.pending_cents,
          })
      })
      .catch((e: unknown) => {
        if (!control.signal.aborted)
          setSnapshot({
            version,
            path,
            context,
            attempt,
            error: errorMessage(e),
            errorCode: e instanceof PlatformError ? e.code : undefined,
          })
      })
    return () => control.abort()
  }, [context, path, schema, attempt, directory, version])
  const current =
    snapshot?.context === context &&
    snapshot.version === version &&
    snapshot.path === path &&
    (!snapshot.error || snapshot.attempt === attempt)
  return { ...(current ? snapshot : undefined), retry }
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
    <LoadingRecords />
  )
}
export function useCompanyCommand(context: string) {
  return usePlatformCommand(context, company)
}
export function usePlatformCommand<T>(
  context: string,
  schema: z.ZodType<T>,
  directory = false,
  onAccessLost?: () => void,
) {
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState<{
    message: string
    code?: string
    fields: ModuleIssueField[]
    invalidFields: string[]
  }>()
  const intent = useRef<{ payload: string; key: string }>(undefined)
  const inFlight = useRef(false)
  async function send(
    path: string,
    body: object,
    method: 'POST' | 'PATCH' | 'PUT' | 'DELETE' = 'POST',
    onInvalid?: (fields: string[]) => void,
  ) {
    if (inFlight.current) return
    const payload = JSON.stringify([path, method, body])
    if (intent.current?.payload !== payload) intent.current = { payload, key: crypto.randomUUID() }
    inFlight.current = true
    setBusy(true)
    setIssue(undefined)
    try {
      const result = await request(context, path, schema, {
        method,
        body,
        key: intent.current.key,
        directory,
      })
      intent.current = undefined
      return result.data
    } catch (error) {
      if (
        error instanceof PlatformError &&
        ['AUTH_REQUIRED', 'ACTION_FORBIDDEN', 'FEATURE_DISABLED', 'NOT_FOUND'].includes(error.code)
      )
        onAccessLost?.()
      if (error instanceof PlatformError && error.invalidFields.length)
        onInvalid?.(error.invalidFields)
      setIssue({
        message: errorMessage(error),
        fields: error instanceof PlatformError ? error.fields : [],
        invalidFields: error instanceof PlatformError ? error.invalidFields : [],
        code: error instanceof PlatformError ? error.code : undefined,
      })
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  function reset() {
    intent.current = undefined
    setIssue(undefined)
  }
  return { busy, issue, send, reset }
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
