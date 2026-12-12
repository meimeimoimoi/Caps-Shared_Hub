/**
 * A focused button that turns disabled while it works (refresh, retry) drops focus to <body>,
 * so keyboard users restart from the top of the page. Hand focus back when it is enabled again.
 * Installed once for the whole app instead of patching every busy button.
 */
export function installKeepFocus(root: Document = document) {
  let last: Element | null = null
  let pending: HTMLButtonElement | null = null

  root.addEventListener('focusin', (e) => {
    last = e.target as Element
    pending = null
  })

  new MutationObserver((records) => {
    for (const { target } of records) {
      if (!(target instanceof HTMLButtonElement)) continue
      if (target.disabled && target === last) pending = target
      else if (!target.disabled && target === pending) {
        pending = null
        const active = root.activeElement
        if (target.isConnected && (!active || active === root.body))
          target.focus({ preventScroll: true })
      }
    }
  }).observe(root.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled'],
  })
}
