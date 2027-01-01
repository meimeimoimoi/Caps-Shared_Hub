import { useEffect, useState } from 'react'

export function readSidebarSetting(key: string) {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

export function saveSidebarSetting(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value)
  } catch {
    // Navigation remains usable when browser storage is disabled.
  }
}

export function useSidebarCollapsed(home: string) {
  const key = 'sidebar:' + home + ':collapsed'
  const [collapsed, setCollapsed] = useState(() => readSidebarSetting(key) === 'true')
  useEffect(() => saveSidebarSetting(key, String(collapsed)), [key, collapsed])
  return [collapsed, setCollapsed] as const
}
