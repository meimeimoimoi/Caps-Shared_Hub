import { useEffect, useState } from 'react'
import { motionTokens } from './tokens'
import { useReducedMotion } from './use-motion'

/** Keep popup geometry and top-layer placement until its exit transition ends. */
export function usePopupPresence(open: boolean) {
  const [present, setPresent] = useState(open)
  const reduced = useReducedMotion()
  useEffect(() => {
    if (open) {
      setPresent(true)
      return
    }
    const timer = window.setTimeout(() => setPresent(false), reduced ? 0 : motionTokens.duration.popup)
    return () => window.clearTimeout(timer)
  }, [open, reduced])
  return open || present
}
