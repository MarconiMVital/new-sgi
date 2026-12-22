// Somente um sinal de revalidação atravessa abas. O servidor continua decidindo o contexto.
export function sessionChannel(platform: boolean) {
  try {
    return new BroadcastChannel(platform ? 'sgi-platform-session' : 'sgi-company-session')
  } catch {
    return null
  }
}
export function notifySessionChange(platform: boolean) {
  const channel = sessionChannel(platform)
  if (channel) {
    channel.postMessage('revalidate')
    channel.close()
  }
}

export const privateAccessCheck = 'sgi:private-access-check'
