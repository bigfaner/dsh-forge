export const WORKBENCH_COLLAPSED_KEY = 'dswf-forge.workbench.collapsed'

export function readCollapsed(): boolean {
  if (typeof localStorage === 'undefined') return false
  try {
    return localStorage.getItem(WORKBENCH_COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

export function writeCollapsed(collapsed: boolean): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(WORKBENCH_COLLAPSED_KEY, collapsed ? '1' : '0')
  } catch {
    return
  }
}
