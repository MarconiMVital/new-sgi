import { defineConfig } from '@playwright/test'

const preview = process.env.SGI_PREVIEW_URL
const local = 'http://127.0.0.1:3177'
if (
  preview &&
  (!/^[a-z0-9]{20}$/.test(process.env.SGI_DEV_PROJECT_REF ?? '') ||
    !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(preview) ||
    !/^[a-f0-9]{40}$/.test(process.env.SGI_PREVIEW_SHA ?? ''))
) {
  throw new Error('Informe o projeto de desenvolvimento, a Preview verificada e o SHA completo.')
}

export default defineConfig({
  testDir: './tests/e2e',
  timeout: preview ? 60000 : 30000,
  forbidOnly: !!process.env.CI,
  workers: 2,
  reporter: 'list',
  use: {
    baseURL: preview || local,
    browserName: 'chromium',
    // O Headless Shell 1259 do macOS não localiza o ICU no subprocesso de GPU ao capturar a tela.
    launchOptions: !preview && process.platform === 'darwin' ? { args: ['--in-process-gpu'] } : {},
    serviceWorkers: 'block',
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    reducedMotion: 'reduce',
    trace: preview ? 'off' : 'retain-on-failure',
  },
  webServer: preview
    ? undefined
    : {
        command: 'npx --no-install next start --hostname 127.0.0.1 --port 3177',
        url: local,
        reuseExistingServer: false,
        env: { SGI_ENV: 'local', SGI_APP_ORIGIN: local },
        timeout: 60000,
      },
})
