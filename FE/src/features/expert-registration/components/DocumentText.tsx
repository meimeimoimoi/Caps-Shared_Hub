import { Printer } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export function DocumentText({ text }: { text: string }) {
  return (
    <article
      lang="vi"
      className="text-fg-strong space-y-3 text-[15px] leading-7 break-words"
    >
      {text.split('\n').map((line, i) =>
        /^(Điều \d+|Xác nhận các bên|Thông tin các bên|HỢP ĐỒNG|THỎA THUẬN)/.test(
          line
        ) ? (
          <h3 key={i} className="pt-2 font-semibold">
            {line}
          </h3>
        ) : (
          <p key={i}>{line}</p>
        )
      )}
    </article>
  )
}

export function PrintDocument({
  compact = false,
  title,
  text,
}: {
  compact?: boolean
  title: string
  text: string
}) {
  const { t } = useTranslation('expertRegistration')
  function print() {
    const frame = document.createElement('iframe')
    frame.title = title
    frame.style.cssText =
      'position:fixed;left:-9999px;top:0;width:1px;height:1px;border:0;'
    document.body.append(frame)
    const page = frame.contentWindow
    if (!page) {
      frame.remove()
      return
    }
    const doc = page.document
    doc.title = title
    const style = doc.createElement('style')
    style.textContent =
      '@page{size:A4;margin:22mm}body{font:12pt/1.5 Georgia,serif;overflow-wrap:anywhere}header{font: bold 12pt Arial;color:#b5450b;border-bottom:1px solid;padding-bottom:10pt}h1{font-size:16pt}h2{font-size:13pt;break-after:avoid}p{margin:6pt 0;orphans:3;widows:3}'
    doc.head.append(style)
    for (const [index, line] of [
      'SHARED HUB',
      title,
      ...text.split('\n'),
    ].entries()) {
      const el = doc.createElement(
        index === 0
          ? 'header'
          : index === 1
            ? 'h1'
            : /^Điều \d+/.test(line)
              ? 'h2'
              : 'p'
      )
      el.textContent = line
      doc.body.append(el)
    }
    page.addEventListener('afterprint', () => frame.remove(), { once: true })
    page.focus()
    page.print()
    window.setTimeout(() => frame.remove(), 60000)
  }
  return (
    <button
      type="button"
      className={
        compact
          ? 'btn btn-secondary !min-h-11 !px-3 max-sm:!px-2 !text-sm ring-1 ring-(--ui-border) ring-inset hover:bg-(--ui-surface-muted)'
          : 'btn btn-secondary'
      }
      title={t('signing.print')}
      onClick={print}
    >
      <Printer size={16} />
      <span className={compact ? 'max-sm:sr-only' : undefined}>
        {t('signing.print')}
      </span>
    </button>
  )
}
