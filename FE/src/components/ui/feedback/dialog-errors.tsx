import { useEffect, useState, type RefObject } from 'react'
import { Toast } from './toast'
import { errorToast } from './toast-content'

// Legacy forms expose errors as live regions or field descriptions.
const selector = [
  '[role="alert"]', '.expert-field-error', 'p.text-danger', 'span.text-danger[id$="-error"]',
  '.text-ex-error-text[id]', 'p[id$="-error"]',
].join(',')

export function DialogErrors({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const [message, setMessage] = useState('')

  useEffect(() => {
    const root = dialog.current
    if (!root) return
    let previous = ''
    let timer: number | undefined
    let invalid = false

    const sync = () => {
      const errors = new Set<string>()
      root.querySelectorAll('[data-dialog-error]').forEach(node => {
        if (node.closest('dialog') === root) node.removeAttribute('data-dialog-error')
      })
      for (const node of root.querySelectorAll<HTMLElement>(selector)) {
        if (node.closest('dialog') !== root || node.closest('[popover], [role="status"]')) continue
        const text = node.textContent?.trim()
        const actionable = node.querySelector('button, a, input, select, textarea, [tabindex]')
        if (!text || node.matches('.text-warning, .bg-warning-soft, .text-success, .bg-info-soft, [aria-hidden="true"]') ||
          node.closest('[hidden], .hidden, .sr-only') || node.parentElement?.closest('[data-dialog-error]')) {
          continue
        }
        if (!actionable && !node.querySelector('ul, ol, table, form')) {
          node.setAttribute('data-dialog-error', '')
        } else {
          continue
        }
        errors.add(text)
      }
      const next = [...errors].join(' · ')
      if (next === previous) return
      previous = next
      window.clearTimeout(timer)
      if (!next) setMessage('')
      else timer = window.setTimeout(() => setMessage(next), 400)
    }

    const onInvalid = (event: Event) => {
      const field = event.target
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ||
        field instanceof HTMLSelectElement) || field.closest('dialog') !== root || event.defaultPrevented) return
      event.preventDefault()
      if (invalid) return
      invalid = true
      queueMicrotask(() => {
        invalid = false
        if (!field.isConnected || field.validity.valid) return
        field.focus()
        window.clearTimeout(timer)
        setMessage(previous || field.validationMessage)
      })
    }
    const onInput = () => {
      if (!previous) setMessage('')
    }
    const observer = new MutationObserver(sync)
    observer.observe(root, { childList: true, subtree: true, characterData: true })
    root.addEventListener('invalid', onInvalid, true)
    root.addEventListener('input', onInput)
    sync()
    return () => {
      window.clearTimeout(timer)
      observer.disconnect()
      root.removeEventListener('invalid', onInvalid, true)
      root.removeEventListener('input', onInput)
    }
  }, [dialog])

  return message ? <Toast message={errorToast(message)} onDone={() => setMessage('')} /> : null
}
