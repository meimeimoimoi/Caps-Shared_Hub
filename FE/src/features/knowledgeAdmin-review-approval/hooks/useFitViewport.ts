import { useEffect, useRef } from 'react'

const STICKY_TOP = 80 // xl:top-20, below the sticky app header
const GAP = 8

/**
 * Caps a sticky side panel to the part of the screen it can actually show: from where it sits
 * (or its sticky top) down to the sticky decision bar. The panel then scrolls on its own, all
 * the way to its last item, without the page having to move. Desktop layout (xl) only.
 */
export function useFitViewport<T extends HTMLElement>() {
  const ref = useRef<T>(null)

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1280px)')
    let frame = 0
    const fit = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const el = ref.current
        if (!el) return
        if (!desktop.matches) {
          el.style.maxHeight = ''
          return
        }
        const top = Math.max(el.getBoundingClientRect().top, STICKY_TOP)
        const bar = document.querySelector('.decision-bar')
        const bottom = bar
          ? Math.min(window.innerHeight, bar.getBoundingClientRect().top)
          : window.innerHeight
        el.style.maxHeight = `${Math.max(160, bottom - top - GAP)}px`
      })
    }
    fit()
    window.addEventListener('scroll', fit, { passive: true })
    window.addEventListener('resize', fit)
    desktop.addEventListener('change', fit)
    // The decision bar grows to two rows when its blockers wrap
    const bar = document.querySelector('.decision-bar')
    const observer = new ResizeObserver(fit)
    if (bar) observer.observe(bar)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', fit)
      window.removeEventListener('resize', fit)
      desktop.removeEventListener('change', fit)
      observer.disconnect()
    }
  }, [])

  return ref
}
