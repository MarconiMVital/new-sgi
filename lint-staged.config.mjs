export default {
  '*.{js,mjs,ts,tsx}': (files) => {
    const web = files.filter((file) => !file.includes('/supabase/functions/'))
    const commands = []
    if (web.length) {
      const args = web.map((file) => JSON.stringify(file)).join(' ')
      commands.push(`eslint --max-warnings 0 -- ${args}`, `prettier --check -- ${args}`)
    }
    if (web.length !== files.length) commands.push('npm run test:edge')
    return commands
  },
  '*.{css,json}': 'prettier --check',
}
