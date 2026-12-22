import { expect, it, vi } from 'vitest'
import { brevoMcpHeaders } from '../scripts/brevo-mcp-headers.ts'

it('usa somente a chave MCP do arquivo do SGI', () => {
  const dotenv = 'BREVO_API_KEY=api-de-teste\nBREVO_MCP_KEY="mcp-de-teste"\nSMTP_PASS=smtp-de-teste'
  expect(brevoMcpHeaders(dotenv)).toEqual({ Authorization: 'Bearer mcp-de-teste' })
})

it('exige a chave no arquivo mesmo que outra conta esteja no ambiente do processo', () => {
  vi.stubEnv('BREVO_MCP_KEY', 'outra-conta')
  try {
    expect(() => brevoMcpHeaders('BREVO_API_KEY=api-de-teste')).toThrow('BREVO_MCP_KEY')
  } finally {
    vi.unstubAllEnvs()
  }
})

it.each(['', 'duas palavras', 'linha\noutra'])('recusa uma chave inválida', (key) => {
  expect(() => brevoMcpHeaders(`BREVO_MCP_KEY="${key}"`)).toThrow('BREVO_MCP_KEY')
})
