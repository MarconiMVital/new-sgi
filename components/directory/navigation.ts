import type { DirectoryAccess } from '@/lib/directory/contracts'
export function directoryLinks(a: DirectoryAccess, managesCatalogs = false) {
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
  if (a.admin || managesCatalogs)
    result.push({
      path: '/workspace/catalogs',
      label: 'Cadastros da empresa',
      icon: '/auth/layers.svg',
    })
  return result
}
