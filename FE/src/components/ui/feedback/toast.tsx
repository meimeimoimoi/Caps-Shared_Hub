import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Check, Info, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useMotion } from '@/components/ui/motion'
import type { ToastContent } from './toast-content'

interface ToastProps {
  message: ToastContent
  onDone: () => void
  duration?: number
  placement?: 'top' | 'bottom'
}

/* One toast at a time. A success hides itself after `duration` ms. Hovering it, or
 * focusing it from the keyboard, pauses the countdown; leaving resumes it with at
 * most `resumeAfter` ms left, so a pointer resting near it never pins it on screen.
 * An error stays until dismissed (WCAG 2.2.1). Shown as a
 * manual popover so it sits in the top layer, above an open <dialog> instead of
 * dimmed and inert behind its backdrop. */
const resumeAfter = 1500

export function Toast({ message, onDone, duration = 4000, placement = 'top' }: ToastProps) {
  const { t } = useTranslation('common')
  const error = typeof message !== 'string' && message.tone === 'error'
  const text = typeof message === 'string' ? message : message.text
  const popover = useRef<HTMLDivElement>(null)
  const motion = useMotion({ preset: 'reveal', replayKey: text })
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const paused = hovered || focused
  // Set once the user has paused this message and moved on: the rest is shortened.
  const [resumedText, setResumedText] = useState<string | null>(null)
  const remaining = resumedText === text ? Math.min(duration, resumeAfter) : duration

  useEffect(() => {
    const el = popover.current
    if (!el || typeof el.showPopover !== 'function') return
    if (!el.matches(':popover-open')) el.showPopover()
    return () => {
      if (el.matches(':popover-open')) el.hidePopover()
    }
  }, [])

  useEffect(() => {
    if (error || paused) return
    const timer = setTimeout(onDone, remaining)
    return () => clearTimeout(timer)
  }, [text, error, paused, onDone, remaining])

  const resume = () => setResumedText(text)

  return (
    <div
      ref={popover}
      popover="manual"
      // Top centre, inside the app header's empty middle band, so it never covers page content
      className={`inset-x-0 mx-auto my-0 w-fit overflow-visible border-0 bg-transparent p-0 ${placement === 'bottom' ? 'top-auto bottom-4' : 'top-3.5 bottom-auto'}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false)
        resume()
      }}
      // Only keyboard focus pauses; a mouse click on the toast must not pin it.
      onFocus={(e) => setFocused(e.target.matches(':focus-visible'))}
      onBlur={() => {
        setFocused(false)
        resume()
      }}
    >
      <div
        ref={motion}
        role={error ? 'alert' : 'status'}
        className={`rounded-overlay bg-paper text-ink flex max-w-[min(32rem,calc(100vw-2rem))] items-center gap-2.5 border py-1.5 pr-1.5 pl-3.5 text-sm font-medium shadow-[0_8px_24px_-12px_rgb(0_0_0/0.25)] ${error ? 'border-danger' : 'border-border'}`}
      >
        {error ? (
          <AlertTriangle size={16} aria-hidden="true" className="text-danger shrink-0" />
        ) : typeof message !== 'string' ? (
          <Info size={18} aria-hidden="true" className="text-accent-text shrink-0" />
        ) : (
          <span className="bg-success-soft text-success inline-flex size-5 shrink-0 items-center justify-center rounded-full">
            <Check size={13} strokeWidth={3} aria-hidden="true" />
          </span>
        )}
        <span className="min-w-0 flex-1 py-1">{text}</span>
        <button
          type="button"
          onClick={onDone}
          aria-label={t('actions.close')}
          className="text-ink-2 hover:bg-ink/5 hover:text-ink focus-visible:outline-ink inline-flex size-8 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
