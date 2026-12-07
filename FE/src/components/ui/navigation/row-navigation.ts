import type { MouseEvent } from 'react'

/** Row activation must not steal nested controls, modified clicks or text selection. */
export function activateTableRow(
  event: MouseEvent<HTMLTableRowElement>,
  activate: () => void
) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey
  )
    return
  if (
    event.target instanceof Element &&
    event.target.closest(
      'a, button, input, select, textarea, label, summary, [role="button"], [role="checkbox"], [role="link"], [contenteditable="true"]'
    )
  )
    return
  if (window.getSelection()?.toString()) return
  activate()
}
