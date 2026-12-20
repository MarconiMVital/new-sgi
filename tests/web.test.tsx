// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import RootLayout, { metadata } from '@/app/layout'
import Home from '@/app/demo/reports/page'
import { Button } from '@/components/ui/button'
import report from '@/lib/fixtures/report.json'
import { formatCents } from '@/lib/report'
import { cn } from '@/lib/utils'

beforeEach(() => {
  vi.stubEnv('SGI_ENV', 'local')
  vi.stubEnv('VERCEL', undefined)
  vi.stubEnv('VERCEL_ENV', undefined)
})
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

describe('Base do SGI', () => {
  test('usa o idioma do produto e impede indexação', () => {
    expect(metadata.title).toBe('SGI')
    expect(metadata.robots).toEqual({ index: false, follow: false })
    const markup = renderToStaticMarkup(<RootLayout>Conteúdo</RootLayout>)
    expect(markup).toContain('<html lang="pt-BR">')
    expect(markup).toContain('<body>Conteúdo</body>')
  })
  test('combina utilitários e mantém o tipo seguro do botão', () => {
    expect(cn('p-4', false, 'p-2')).toBe('p-2')
    render(
      <>
        <Button>Teste</Button>
        <Button type="submit">Enviar</Button>
      </>,
    )
    expect(screen.getByText('Teste')).toHaveAttribute('type', 'button')
    expect(screen.getByText('Enviar')).toHaveAttribute('type', 'submit')
  })
  test('identifica o projeto de desenvolvimento e a revisão na Preview', () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('SGI_ENV', 'development')
    vi.stubEnv('VERCEL_GIT_COMMIT_SHA', 'a'.repeat(40))
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://dev.example.invalid')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_fake')
    render(<Home />)
    expect(screen.getByRole('main')).toHaveAttribute('data-project-host', 'dev.example.invalid')
    expect(screen.getByRole('main')).toHaveAttribute('data-revision', 'a'.repeat(40))
  })
  test('omite a demonstração em produção, inclusive os dados para download', () => {
    vi.stubEnv('SGI_ENV', 'production')
    const { container } = render(<Home />)
    expect(screen.getByRole('main')).toHaveTextContent('SGI')
    expect(container.innerHTML).not.toMatch(/base64|SIM-2026/)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('Relatório sintético', () => {
  test('valores e arquivos são os da mesma versão', () => {
    render(<Home />)
    expect(screen.getByText(report.version)).toBeInTheDocument()
    const summary = screen.getByRole('region', { name: 'Resumo do relatório' })
    expect(summary).toHaveTextContent('R$ 44.308,50')
    expect(summary).toHaveTextContent('100 lançamentos em 12 projetos')
    for (const [source, cents] of [
      ['Combustível', 1495209],
      ['Manutenção', 1428534],
      ['Verba de logística', 1507107],
    ] as const) {
      expect(within(summary).getByText(source).parentElement).toHaveTextContent(
        formatCents(cents).replaceAll('\u00a0', ' '),
      )
    }
    for (const ext of ['pdf', 'xlsx'] as const) {
      const link = screen.getByRole('link', { name: `Baixar ${ext.toUpperCase()}` })
      expect(link).toHaveAttribute('download', `sgi-100.${ext}`)
      expect(link.getAttribute('href') === report.downloads[ext]).toBe(true)
    }
    expect(formatCents(1)).toMatch(/R\$\s0,01/)
  })
  test('o filtro reinicia a paginação e deixa o resumo geral intacto', async () => {
    const user = userEvent.setup()
    render(<Home />)
    const prev = screen.getByRole('button', { name: 'Página anterior' })
    const next = screen.getByRole('button', { name: 'Próxima página' })
    const status = screen.getByRole('status')
    const filter = screen.getByRole('combobox')
    expect(prev).toBeDisabled()
    await user.click(next)
    expect(status).toHaveTextContent('9–16 de 100')
    await user.selectOptions(filter, 'PRJ-101')
    expect(status).toHaveTextContent('1–8 de 9')
    expect(prev).toBeDisabled()
    const subtotal = report.entries
      .filter((row) => row.project === 'PRJ-101')
      .reduce((sum, row) => row.cents + sum, 0)
    expect(status.textContent).toContain(formatCents(subtotal))
    await user.click(next)
    expect(next).toBeDisabled()
    expect(status).toHaveTextContent('9–9 de 9')
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2)
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1)
    await user.click(prev)
    expect(status).toHaveTextContent('1–8 de 9')
    await user.selectOptions(filter, '')
    expect(status).toHaveTextContent('1–8 de 100')
    expect(screen.getByRole('region', { name: 'Resumo do relatório' })).toHaveTextContent(
      'R$ 44.308,50',
    )
  })
})
