/** The keys of a pressed shortcut, as KeyboardEvent carries them. */
export interface Shortcut {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

/** DevTools (F12, Ctrl/Cmd+Shift+I/J/C), save, print and view source (Ctrl/Cmd+S/P/U). */
export const blockedShortcut = (e: Shortcut) => {
  const key = e.key.toUpperCase()
  const mod = e.ctrlKey || e.metaKey
  return (
    e.key === 'F12' ||
    (mod && e.shiftKey && ['I', 'J', 'C'].includes(key)) ||
    (mod && !e.shiftKey && ['S', 'P', 'U'].includes(key))
  )
}

// Docked DevTools take this much of the window; the browser's own toolbars stay below it
const DEVTOOLS_GAP = 200

/** Docked DevTools shrink the page well inside the window; undocked ones cannot be seen. */
export const devtoolsLookOpen = (w: {
  outerWidth: number
  innerWidth: number
  outerHeight: number
  innerHeight: number
}) =>
  w.outerWidth - w.innerWidth > DEVTOOLS_GAP ||
  w.outerHeight - w.innerHeight > DEVTOOLS_GAP
