import { useEffect } from 'react'

// Time alone can change a scheduled status without any server write.
export function useDeadlineRefresh(next: number, refresh: () => unknown) {
  useEffect(() => {
    if (!Number.isFinite(next)) return
    let timer: ReturnType<typeof setTimeout>
    const run = () => {
      const remaining = next - Date.now()
      if (remaining > 0) timer = setTimeout(run, Math.min(remaining + 500, 2_147_483_647))
      else if (document.hidden) document.addEventListener('visibilitychange', run)
      else {
        document.removeEventListener('visibilitychange', run)
        void refresh()
      }
    }
    run()
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [next, refresh])
}

export const nextDeadline = (dates: (string | null)[]) => {
  const now = Date.now()
  return dates.reduce((next, value) => {
    const at = value ? Date.parse(value) : NaN
    return at > now ? Math.min(next, at) : next
  }, Infinity)
}
