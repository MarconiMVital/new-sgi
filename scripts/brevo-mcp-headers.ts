import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { z } from 'zod'

export function brevoMcpHeaders(dotenv: string) {
  const key = z
    .string()
    .regex(/^[!-~]+$/)
    .safeParse(parseEnv(dotenv).BREVO_MCP_KEY)
  if (!key.success) throw new Error('Confira BREVO_MCP_KEY no .env.local do SGI.')
  return { Authorization: `Bearer ${key.data}` }
}

if (import.meta.main) {
  try {
    if (process.stdout.isTTY) throw new Error()
    const dotenv = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    process.stdout.write(JSON.stringify(brevoMcpHeaders(dotenv)))
  } catch {
    console.error(
      'O MCP da Brevo precisa de BREVO_MCP_KEY no .env.local do SGI e de uma saída privada.',
    )
    process.exitCode = 1
  }
}
