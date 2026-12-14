import { spawnSync } from 'node:child_process'
import { expect, test } from 'vitest'

const zero = '0'.repeat(40)
const before = 'a'.repeat(40)
const after = 'b'.repeat(40)
const feature = `refs/heads/feature/sgi ${after} refs/heads/feature/sgi ${zero}`

// Git passa uma linha por referência ao hook pre-push.
function checkPush(...updates: string[]) {
  const result = spawnSync('sh', ['.husky/pre-push', 'origin', 'file:///sgi-test'], {
    input: updates.map((update) => update + '\n').join(''),
    encoding: 'utf8',
  })
  if (result.error) throw result.error
  return result
}

test.each(['main', 'develop'])('bloqueia a criação, atualização e exclusão de %s', (branch) => {
  const target = 'refs/heads/' + branch
  for (const update of [
    `HEAD ${after} ${target} ${zero}`,
    `refs/heads/feature/sgi ${after} ${target} ${before}`,
    `(delete) ${zero} ${target} ${before}`,
  ]) {
    const result = checkPush(update)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`Push direto para ${branch} bloqueado`)
  }
})

test('recusa todo o envio se uma das referências posteriores atingir uma branch protegida', () => {
  const result = checkPush(feature, `HEAD ${after} refs/heads/develop ${before}`)
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('develop')
})

test('considera o destino exato e permite branches de trabalho e tags de mesmo nome', () => {
  expect(checkPush().status).toBe(0)
  const result = checkPush(
    feature,
    `refs/heads/main ${after} refs/heads/fix/main ${before}`,
    `refs/heads/develop ${after} refs/heads/development ${before}`,
    `refs/tags/main ${after} refs/tags/main ${zero}`,
  )
  expect(result.status).toBe(0)
  expect(result.stderr).toBe('')
})
