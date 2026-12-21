// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import {
  listReturnHref,
  upgradeListLocation,
  useListFocus,
  useListNavigation,
} from '@/components/ui/list-navigation'
import {
  clearListNavigation,
  getListPosition,
  saveListPosition,
  verifyListNavigation,
} from '@/lib/list-navigation'

test('o retorno por URL opaca restaura a busca, a página e o foco no registro', () => {
  const root = '/workspace/people'
  history.replaceState(null, '', root)
  const row = document.createElement('a')
  row.id = 'entry-person'
  row.href = root + '/person'
  document.body.append(row)
  const list = renderHook(() => useListNavigation('tenant', root, ['q', 'cursor']))
  const params = new URLSearchParams({ q: 'Consulta', cursor: 'pagina-dois' })
  act(() => list.result.current.update(params))
  act(() => list.result.current.remember('person'))
  const reference = list.result.current.detailQuery
  list.unmount()
  expect(location.search).toMatch(/^\?view=[a-f0-9-]+$/)
  history.replaceState(null, '', row.href + reference)
  const back = listReturnHref(root, 'person')
  expect(back).toBe(root + reference + '#entry-person')
  history.replaceState(null, '', back)
  const returned = renderHook(() => {
    const navigation = useListNavigation('tenant', root, ['q', 'cursor'])
    useListFocus(true, navigation.position)
    return navigation
  })
  expect(returned.result.current.params.toString()).toBe(params.toString())
  expect(document.activeElement).toBe(row)
  returned.unmount()
  clearListNavigation('tenant')
  const revoked = renderHook(() => useListNavigation('tenant', root, ['q', 'cursor']))
  expect(revoked.result.current.params.size).toBe(0)
  expect(revoked.result.current.detailQuery).not.toBe(reference)
  revoked.unmount()
  row.remove()
})

test('o retorno pertence à sessão, rota e revisão de direitos verificada', () => {
  const a = {
    context: 'A',
    root: '/workspace/a',
    filters: 'q=Pessoa&cursor=2',
    rowId: 'r',
    offset: 80,
  }
  const b = { context: 'B', root: '/workspace/a', filters: '' }
  verifyListNavigation('A', '1')
  saveListPosition('token-A', a)
  saveListPosition('token-B', b)
  expect(getListPosition('token-A', 'B', a.root)).toBeUndefined()
  expect(getListPosition('token-A', 'A', '/workspace/b')).toBeUndefined()
  verifyListNavigation('A', '1')
  expect(getListPosition('token-A', 'A', a.root)).toEqual(a)
  verifyListNavigation('A', '2')
  expect(getListPosition('token-A', 'A', a.root)).toBeUndefined()
  expect(getListPosition('token-B', 'B', b.root)).toEqual(b)
  clearListNavigation('B')
  expect(getListPosition('token-B', 'B', b.root)).toBeUndefined()
})

test('mantém uma janela de até cem retornos por aba', () => {
  for (let i = 0; i < 101; i++)
    saveListPosition(String(i), { context: 'teste', root: '/lista', filters: '' })
  expect(getListPosition('0', 'teste', '/lista')).toBeUndefined()
  expect(getListPosition('100', 'teste', '/lista')).toBeDefined()
  clearListNavigation('teste')
})

test('abrir uma busca legada remove os filtros do histórico antes de qualquer interação', () => {
  const root = '/workspace/catalogs/projects'
  history.replaceState(null, '', root + '?q=Contato-sintetico&cursor=2&status=active')
  upgradeListLocation('A')
  const sanitized = window.location.href
  expect(location.search).toMatch(/^\?view=[a-f0-9-]+$/)
  const owner = renderHook(() => useListNavigation('A', root, ['q', 'cursor']))
  expect(owner.result.current.params.get('q')).toBe('Contato-sintetico')
  expect(owner.result.current.params.has('status')).toBe(false)
  owner.unmount()
  clearListNavigation('A')
  history.replaceState(null, '', sanitized)
  const other = renderHook(() => useListNavigation('B', root, ['q', 'cursor']))
  expect(other.result.current.params.size).toBe(0)
  expect(location.href).not.toContain('Contato-sintetico')
  other.unmount()
})
