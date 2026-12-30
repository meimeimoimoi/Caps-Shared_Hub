import { BrandLogo } from '@/components/ui/display/brand-logo'
import { cleanMarkup } from './word'
import './legal.css'
import {
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  type ReactNode,
  type CSSProperties,
} from 'react'
import { layoutTag, readLayout } from './wordLayout'
export function LegalPaper({
  html,
  children,
  source,
  label,
}: {
  html?: string
  source?: string
  children?: ReactNode
  label: string
}) {
  const tag = layoutTag(source ?? html)
  const layout = useMemo(() => readLayout(tag), [tag])
  const container = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState<string[]>([])
  const clean = useMemo(
    () => (html === undefined ? '' : cleanMarkup(html)),
    [html]
  )
  useLayoutEffect(() => {
    const host = container.current
    if (!host || !layout || html === undefined) return
    let previousWidth = -1
    function measure() {
      if (!host || !layout) return
      const sheet = host.querySelector<HTMLElement>('.legal-sheet')
      if (!sheet || !sheet.clientWidth || previousWidth === sheet.clientWidth)
        return
      previousWidth = sheet.clientWidth
      const probe = document.createElement('article')
      probe.className = 'legal-typeset'
      probe.style.cssText =
        'height:0;min-height:0;overflow:hidden;visibility:hidden'
      probe.innerHTML = clean
      sheet.append(probe)
      const blocks = Array.from(probe.children) as HTMLElement[]
      const max = (297 * 96) / 25.4 - layout.top - layout.bottom - 6
      const groups: string[] = []
      let start = 0
      let top = probe.getBoundingClientRect().top
      const rects = blocks.map((b) => b.getBoundingClientRect())
      blocks.forEach((block, i) => {
        const next = rects[i + 1]
        const keep =
          /^H[1-6]$/.test(block.tagName) || block.style.breakAfter === 'avoid'
        const bottom =
          keep && next && next.bottom - rects[i].top <= max
            ? next.bottom
            : rects[i].bottom
        if (
          i > start &&
          (block.style.breakBefore === 'page' || bottom - top > max)
        ) {
          groups.push(
            blocks
              .slice(start, i)
              .map((b) => b.outerHTML)
              .join('')
          )
          start = i
          top = rects[i].top
        }
      })
      groups.push(
        blocks
          .slice(start)
          .map((b) => b.outerHTML)
          .join('')
      )
      probe.remove()
      setPages(groups)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    return () => observer.disconnect()
  }, [clean, layout, html])
  const body =
    html !== undefined ? (
      <article
        className="legal-typeset"
        dangerouslySetInnerHTML={{ __html: clean }}
      />
    ) : (
      children
    )
  if (layout) {
    const { logo, watermark } = layout
    const parts =
      html === undefined ? [undefined] : pages.length ? pages : [clean]
    return (
      <div ref={container} className="legal-pages">
        {parts.map((page, index) => (
          <div
            key={index}
            className="legal-sheet legal-word"
            style={
              {
                '--word-left': layout.left + 'px',
                '--word-right': layout.right + 'px',
                '--word-top': layout.top + 'px',
                '--word-bottom': layout.bottom + 'px',
                '--word-header': layout.header + 'px',
                '--word-footer': layout.footer + 'px',
              } as CSSProperties
            }
          >
            {watermark && (
              <img
                alt=""
                draggable={false}
                className="word-watermark"
                src={watermark.src}
                style={{
                  width: watermark.width,
                  transform:
                    'translate(-50%, -50%) rotate(' + watermark.angle + 'deg)',
                }}
              />
            )}
            {(logo || layout.label) && (
              <div className="word-header">
                {logo && (
                  <img
                    alt=""
                    draggable={false}
                    src={logo.src}
                    style={{ width: logo.width }}
                  />
                )}
                <span>{layout.label}</span>
              </div>
            )}
            {page === undefined ? (
              children
            ) : (
              <article
                className="legal-typeset"
                dangerouslySetInnerHTML={{ __html: page }}
              />
            )}
            {layout.foot && (
              <footer className="word-footer">
                {layout.foot}
                {page !== undefined && (
                  <span className="ml-auto">
                    Trang {index + 1} / {parts.length}
                  </span>
                )}
              </footer>
            )}
          </div>
        ))}
      </div>
    )
  }
  return (
    <div className="legal-sheet">
      <div className="border-accent mb-7 flex items-center justify-between gap-4 border-b pb-4">
        <BrandLogo className="h-8 w-32" />
        <span className="text-[#626262] truncate text-xs font-medium tracking-wide uppercase">
          {label}
        </span>
      </div>
      {body}
      <footer className="border-[#dfded9] text-[#626262] mt-10 flex justify-between border-t pt-3 text-xs">
        <span>SHARED HUB</span>
        <span>{label}</span>
      </footer>
    </div>
  )
}
