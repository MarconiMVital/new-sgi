import type { DirectoryAccess } from '@/lib/directory/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'

export function workspaceAccess(permissions: SessionPermissions) {
  const granted = (code: string) =>
    permissions.actions.some((g) => g.permission === code && g.scope === 'org')
  const allows = (code: string) => permissions.admin || granted(code)
  const fleetRead = granted('fleet.read')
  const requestGrant = (permission: string, scope: string) =>
    permissions.actions.some((g) => g.permission === permission && g.scope === scope)
  const readRequests = granted('request.read') || requestGrant('request.read', 'self')
  const readProtocols = granted('protocol.read') || requestGrant('protocol.read', 'party')
  const direct = permissions.lead && requestGrant('request.create', 'own_direct')
  const review = permissions.lead && requestGrant('request.review', 'lead')
  return {
    allowance_decide: granted('allowance.decide'),
    settlement_read: granted('settlement.read'),
    settlement_write: granted('settlement.write'),
    request_read: readRequests,
    request_org: granted('request.read'),
    request_create: requestGrant('request.create', 'self') || direct,
    request_review: review,
    trip_usage: permissions.lead && requestGrant('trip.usage', 'lead'),
    request_direct: direct && review,
    protocol_read: readProtocols,
    notifications: (permissions.lead && fleetRead) || readRequests || readProtocols,
    admin: permissions.admin,
    employee_read: allows('employee.read'),
    employee_write: allows('employee.write'),
    fleet_read: fleetRead,
    fleet_write: granted('fleet.write'),
    lead: permissions.lead && fleetRead,
    clients: allows('client.manage'),
    projects: allows('project.manage'),
  }
}

export function canOpenWorkspace(path: string[], access: ReturnType<typeof workspaceAccess>) {
  const [area, target, action] = path
  switch (area) {
    case undefined:
      return true
    case 'finance':
      return access.allowance_decide || access.settlement_read || access.settlement_write
    case 'settlements':
      return target === 'new' ? access.settlement_write : access.settlement_read
    case 'allowances':
      return access.allowance_decide
    case 'vehicles':
      return target === 'new' || action === 'edit' ? access.fleet_write : access.fleet_read
    case 'requests':
      if (target === 'new') return access.request_create
      if (target === 'transport') return access.trip_usage || access.request_review
      if (action === 'usage') return access.trip_usage
      if (action === 'transport' || action === 'return-date') return access.request_review
      if (action === 'correct') return access.request_create && access.request_read
      if (target === 'queue') return access.request_review && access.request_read
      return access.request_read
    case 'notifications':
      return access.notifications
    case 'employees':
      return target === 'new' || action === 'edit' ? access.employee_write : access.employee_read
    case 'catalogs':
      if (!target) return access.clients || access.projects
      if (target === 'clients') return access.clients
      if (target === 'projects') return access.projects
      return access.admin
    default:
      return access.admin
  }
}

export function directoryLinks(
  a: DirectoryAccess &
    Partial<
      Pick<
        ReturnType<typeof workspaceAccess>,
        | 'allowance_decide'
        | 'settlement_read'
        | 'settlement_write'
        | 'fleet_read'
        | 'fleet_write'
        | 'lead'
        | 'notifications'
        | 'request_read'
        | 'request_org'
        | 'request_create'
        | 'request_review'
        | 'trip_usage'
      >
    >,
  managesCatalogs = false,
) {
  const result = [{ path: '/workspace', label: 'Visão geral', icon: '/directory/overview.svg' }]
  if (a.admin)
    result.push({ path: '/workspace/units', label: 'Unidades', icon: '/auth/layers.svg' })
  if (a.admin)
    result.push({ path: '/workspace/accounts', label: 'Usuários', icon: '/directory/people.svg' })
  if (a.admin || a.employee_read)
    result.push({
      path: '/workspace/employees',
      label: 'Colaboradores',
      icon: '/directory/people.svg',
    })
  else if (a.employee_write)
    result.push({
      path: '/workspace/employees/new',
      label: 'Cadastrar colaborador',
      icon: '/directory/people.svg',
    })
  if (a.admin)
    result.push({
      path: '/workspace/departments',
      label: 'Setores',
      icon: '/directory/settings.svg',
    })
  if (a.admin)
    result.push(
      { path: '/workspace/groups', label: 'Grupos e permissões', icon: '/directory/settings.svg' },
      {
        path: '/workspace/administration',
        label: 'Administração protegida',
        icon: '/directory/settings.svg',
      },
    )
  if (a.fleet_read || a.fleet_write)
    result.push({
      path: a.fleet_read ? '/workspace/vehicles' : '/workspace/vehicles/new',
      label: a.fleet_read ? 'Registro veicular' : 'Cadastrar veículo',
      icon: '/auth/layers.svg',
    })
  if (a.request_read || a.request_create)
    result.push({
      path: a.request_read ? '/workspace/requests' : '/workspace/requests/new',
      label: a.request_read
        ? a.request_org
          ? 'Solicitações'
          : 'Minhas solicitações'
        : 'Nova solicitação',
      icon: '/directory/overview.svg',
    })
  if (a.request_review && a.request_read)
    result.push({
      path: '/workspace/requests/queue',
      label: 'Fila da matriz',
      icon: '/auth/layers.svg',
    })
  if (a.trip_usage || a.request_review)
    result.push({
      path: '/workspace/requests/transport',
      label: 'Transporte e uso',
      icon: '/auth/layers.svg',
    })
  if (a.allowance_decide || a.settlement_read || a.settlement_write)
    result.push({
      path: '/workspace/finance',
      label: 'Painel financeiro',
      icon: '/directory/overview.svg',
    })
  if (a.allowance_decide)
    result.push({
      path: '/workspace/allowances',
      label: 'Verbas individuais',
      icon: '/auth/layers.svg',
    })
  if (a.settlement_read || a.settlement_write)
    result.push({
      path: a.settlement_read ? '/workspace/settlements' : '/workspace/settlements/new',
      label: a.settlement_read ? 'Prestações de contas' : 'Registrar prestação',
      icon: '/auth/layers.svg',
    })
  if (a.notifications || a.lead)
    result.push({
      path: '/workspace/notifications',
      label: 'Notificações',
      icon: '/directory/bell.svg',
    })
  if (a.admin || managesCatalogs)
    result.push({
      path: '/workspace/catalogs',
      label: 'Cadastros da empresa',
      icon: '/auth/layers.svg',
    })
  return result
}
