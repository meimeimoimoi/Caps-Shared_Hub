import { useLayoutEffect, type RefObject } from 'react'

/** Keep a control popup in the top layer without resizing its parent dialog. */
export function useFloatingControl(
  trigger: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  open: boolean,
  enabled: boolean,
  matchWidth = false,
  contentKey = ''
) {
  useLayoutEffect(() => {
    const element = panel.current
    if (!open || !enabled || !element) return
    const position = () => {
      const anchor = trigger.current?.getBoundingClientRect()
      if (!anchor) return
      const margin = 12
      const gap = 8
      Object.assign(element.style, {
        position: 'fixed',
        inset: 'auto',
        margin: '0',
        width: matchWidth ? `${anchor.width}px` : '308px',
        maxWidth: `calc(100vw - ${margin * 2}px)`,
        maxHeight: 'none',
        overflowY: 'auto',
      })
      const height = Math.min(element.scrollHeight, matchWidth ? 288 : 480)
      const below = window.innerHeight - anchor.bottom - gap - margin
      const above = anchor.top - gap - margin
      const openAbove = below < height && above > below
      const available = Math.max(0, openAbove ? above : below)
      element.style.maxHeight = `${Math.min(height, available)}px`
      element.style.left = `${Math.max(margin, Math.min(anchor.left, window.innerWidth - element.offsetWidth - margin))}px`
      element.style.top = `${openAbove ? Math.max(margin, anchor.top - gap - Math.min(height, available)) : anchor.bottom + gap}px`
    }
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && element.contains(event.target)) return
      position()
    }
    element.showPopover()
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      if (element.matches(':popover-open')) element.hidePopover()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open, enabled, matchWidth, contentKey, trigger, panel])
}
