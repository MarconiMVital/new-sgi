import { randomUUID } from 'node:crypto'
import { expect, test } from 'vitest'
import { createEmployee, editEmployee, createUnit, editUnit } from '@/lib/directory/contracts'
const id = randomUUID()
test('cadastro exige referências e normaliza nome e endereço pelos mesmos schemas', () => {
  const base = { full_name: '  Nome  ', unit_id: id, department_id: id }
  expect(createEmployee.parse(base).full_name).toBe('Nome')
  expect(
    createEmployee.parse({ ...base, corporate_email: ' PESSOA@EXAMPLE.ORG ' }).corporate_email,
  ).toBe('pessoa@example.org')
  expect(createEmployee.safeParse({ ...base, department_id: null }).success).toBe(false)
  expect(createEmployee.safeParse({ ...base, corporate_email: 'invalido' }).success).toBe(false)
  for (const key of [
    'is_finance',
    'org_id',
    'corporate_email_verified_at',
    'corporate_email_revision',
    'login_enabled',
    'group_ids',
  ])
    expect(createEmployee.safeParse({ ...base, [key]: true }).success).toBe(false)
})
test('edição aceita um campo cadastral com a revisão e distingue e-mail omitido de removido', () => {
  for (const change of [
    { full_name: 'Novo nome' },
    { unit_id: id },
    { department_id: id },
    { corporate_email: null },
  ])
    expect(editEmployee.parse({ revision: 2, ...change })).toEqual({ revision: 2, ...change })
  expect(editEmployee.safeParse({ revision: 2 }).success).toBe(false)
  expect(editUnit.safeParse({ revision: 1 }).success).toBe(false)
  expect(editUnit.parse({ revision: 1, city: '3550308' })).toEqual({ revision: 1, city: '3550308' })
  expect(createUnit.parse({ name: 'Filial', city: '3550308' }).kind).toBe('branch')
})
