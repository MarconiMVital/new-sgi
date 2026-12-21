import assert from 'node:assert/strict'
import type { Page } from '@playwright/test'

// Uma aba permanece na área privada enquanto outra deixa essa página no histórico.
export async function checkWorkspaceLogout(
  owner: Page,
  origin: string,
  companyName: string,
  prepare?: (tab: Page) => Promise<void>,
  onStage?: (stage: string) => void,
) {
  onStage?.('abertura das duas abas')
  const sibling = await owner.context().newPage()
  const history = await owner.context().newPage()
  try {
    for (const [index, tab] of [sibling, history].entries()) {
      onStage?.('verificação protegida da aba ' + (index + 1))
      tab.setDefaultTimeout(45000)
      await tab.bringToFront()
      await prepare?.(tab)
      await tab.goto(origin + '/workspace', { waitUntil: 'domcontentloaded' })
      await tab.getByText(companyName, { exact: true }).filter({ visible: true }).first().waitFor()
    }
    // A navegação completa também exercita o mecanismo de restauração disponível no navegador.
    onStage?.('navegação pública anterior à saída')
    await history.goto(origin + '/login', { waitUntil: 'domcontentloaded' })
    await owner.bringToFront()
    const exit = owner.getByRole('button', { name: 'Sair', exact: true })
    const menu = owner.getByRole('button', { name: 'Abrir menu' })
    await exit.or(menu).first().waitFor()
    if (!(await exit.isVisible())) await menu.click()
    onStage?.('saída da aba original')
    await exit.click()
    await owner.waitForURL('**/login')
    onStage?.('revogação da aba irmã')
    await sibling.bringToFront()
    await sibling.waitForURL('**/session-ended')
    assert.equal(await sibling.getByText(companyName, { exact: true }).count(), 0)
    onStage?.('retorno pelo histórico')
    await history.bringToFront()
    await history.goBack({ waitUntil: 'domcontentloaded' })
    await history.waitForURL((url) => ['/login', '/session-ended'].includes(url.pathname))
    assert.equal(await history.getByText(companyName, { exact: true }).count(), 0)
    onStage?.('reabertura pela URL privada')
    await history.goto(origin + '/workspace', { waitUntil: 'domcontentloaded' })
    await history.waitForURL('**/login')
    assert.equal(await history.getByText(companyName, { exact: true }).count(), 0)
  } finally {
    await sibling.close()
    await history.close()
  }
}
