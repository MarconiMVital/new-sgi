import { strict as assert } from 'node:assert'
import { recipientPolicy } from '../_shared/recipients.ts'

function policy(base?: string, extra?: string, local = false) {
  const env = new Map([['SGI_ALLOWED_RECIPIENTS', base], ['SGI_EXTRA_ALLOWED_RECIPIENTS', extra]])
  return recipientPolicy(env, local)
}

Deno.test('listas exatas preservam a base, normalizam e deduplicam os aliases expressos do Dev', () => {
  const base = 'titular@sgi.example', alias = 'titular+filial@sgi.example'
  const active = policy(base.toUpperCase(), ' ' + alias.toUpperCase() + ', ' + base)
  assert.deepEqual([...active.base], [base])
  assert.deepEqual([...active.permitted], [base, alias])
  assert.equal(active.permitted.has('titular+outra@sgi.example'), false)
  assert.deepEqual([...policy(base, alias, true).permitted], [base])
  assert.deepEqual([...policy(base).permitted], [base])
  for (const bad of ['*@sgi.example', 'nome+*@sgi.example', 'sgi.example', 'nome@*.example']) {
    assert.equal(policy(bad, alias).permitted.size, 0)
    assert.deepEqual([...policy(base, alias + ',' + bad).permitted], [base])
  }
  assert.equal(policy(undefined, alias).permitted.size, 0)
  assert.equal(policy(' , ', alias).permitted.size, 0)
})
