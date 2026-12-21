import type { DirectoryAccess } from '@/lib/directory/contracts'
import type { SessionPermissions } from '@/lib/permissions/contracts'

export function workspaceAccess(permissions: SessionPermissions) {
  const granted = (code: string) =>
    permissions.actions.some((g) => g.permission === code && g.scope === 'org')
  const allows = (code: string) => permissions.admin || granted(code)
  const fleetRead = granted('fleet.read')
  return {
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
    case 'vehicles':
      return target === 'new' || action === 'edit' ? access.fleet_write : access.fleet_read
    case 'notifications':
      return access.lead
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
    Partial<Pick<ReturnType<typeof workspaceAccess>, 'fleet_read' | 'fleet_write' | 'lead'>>,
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
  if (a.lead)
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
