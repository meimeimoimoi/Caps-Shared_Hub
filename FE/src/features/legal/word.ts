import { applyWordLayout, layoutTag } from './wordLayout'
import DOMPurify from 'dompurify'
import type { LegalText } from './api/legal'

export function cleanMarkup(html: string) {
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'a',
      'ol',
      'ul',
      'li',
      'table',
      'colgroup',
      'col',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'span',
      'blockquote',
      'hr',
    ],
    ALLOWED_ATTR: ['href', 'style', 'rowspan', 'colspan', 'colwidth', 'start'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  })
  const root = document.createElement('div')
  if (!fragment) return ''
  root.append(fragment)
  root.querySelectorAll<HTMLElement>('[style]').forEach((el) => {
    const original = el.style
    const {
      textAlign,
      fontFamily,
      fontSize,
      width,
      color,
      lineHeight,
      breakBefore,
      breakAfter,
    } = original
    const spaces = [
      'marginTop',
      'marginBottom',
      'marginLeft',
      'marginRight',
      'textIndent',
    ] as const
    const values = spaces.map((k) => original[k])
    el.removeAttribute('style')
    if (el.tagName === 'COL' && /^[1-9]\d{0,3}px$/.test(width))
      el.style.width = width
    if (['left', 'center', 'right', 'justify'].includes(textAlign))
      el.style.textAlign = textAlign
    if (
      /^(Times New Roman|Arial|Georgia|Courier New)$/i.test(
        fontFamily.replace(/['"]/g, '')
      )
    )
      el.style.fontFamily = fontFamily
    if (/^rgb\(\d+, \d+, \d+\)$/.test(color)) el.style.color = color
    if (/^(?:[1-3](?:\.\d+)?|[1-6]\dpt)$/.test(lineHeight))
      el.style.lineHeight = lineHeight
    if (breakBefore === 'page') el.style.breakBefore = 'page'
    if (breakAfter === 'avoid') el.style.breakAfter = 'avoid'
    spaces.forEach((k, i) => {
      if (
        /^-?\d{1,3}(\.\d+)?pt$/.test(values[i]) &&
        (k === 'textIndent' || parseFloat(values[i]) >= 0) &&
        Math.abs(parseFloat(values[i])) <= 180
      )
        el.style[k] = values[i]
    })
    if (/^(?:[6-9]|[1-6]\d|7[0-2])(?:\.5)?pt$/.test(fontSize))
      el.style.fontSize = fontSize
  })
  root.querySelectorAll('a').forEach((a) => {
    if (!/^https?:\/\//i.test(a.getAttribute('href') ?? ''))
      a.removeAttribute('href')
    else {
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
    }
  })
  // Word often exports signature blocks as a single header row without borders.
  // Derive the marker after sanitizing, including for previously imported files.
  for (const table of root.querySelectorAll('table')) {
    const row = table.rows[0]
    if (table.rows.length !== 1 || row.cells.length !== 2) continue
    const signatures = Array.from(row.cells).every((cell) => {
      const text = cell.textContent?.trim() ?? ''
      return /^(?:bên|party)\s+[ab12]\b/iu.test(text) &&
        /_{5,}|họ\s*(?:và\s*)?tên|ngày ký|signature/iu.test(text)
    })
    if (!signatures) continue
    row.className = 'legal-signatures'
    for (const cell of Array.from(row.cells)) {
      const heading = cell.querySelector(':scope > p:first-child')
      const line = heading?.querySelector('br')
      if (!heading || !line) continue
      const range = document.createRange()
      range.selectNodeContents(heading)
      range.setStartAfter(line)
      if (!range.toString().trim()) continue
      const details = heading.cloneNode(false) as HTMLElement
      details.append(range.extractContents())
      line.remove()
      heading.after(details)
    }
  }
  return root.innerHTML
}
export function toMarkup(text: LegalText) {
  if (text.markup) return layoutTag(text.markup) + cleanMarkup(text.markup)
  const root = document.createElement('div')
  const append = (tag: string, value: string) => {
    const el = document.createElement(tag)
    el.textContent = value
    root.append(el)
  }
  append('h1', text.title)
  append('p', text.intro)
  text.sections.forEach((s) => {
    append('h2', s.title)
    s.body.split('\n').forEach((line) => append('p', line))
  })
  return root.innerHTML
}
export function fromMarkup(html: string): LegalText {
  const markup = cleanMarkup(html)
  const root = document.createElement('div')
  root.innerHTML = markup
  const blocks = Array.from(root.children)
  const title = blocks.shift()?.textContent?.trim() ?? ''
  const intro: string[] = []
  const sections: LegalText['sections'] = []
  for (const el of blocks) {
    const body =
      el.tagName === 'TABLE'
        ? Array.from(el.querySelectorAll('tr'), (r) =>
            Array.from(r.cells, (c) => c.textContent).join(' | ')
          ).join('\n')
        : el.tagName === 'OL' || el.tagName === 'UL'
          ? Array.from(
              el.children,
              (li, i) =>
                (el.tagName === 'OL' ? i + 1 + '. ' : '• ') + li.textContent
            ).join('\n')
          : (el.textContent?.trim() ?? '')
    if (!body) continue
    if (/^H[1-6]$/.test(el.tagName)) sections.push({ title: body, body: '' })
    else if (!sections.length) intro.push(body)
    else {
      const section = sections[sections.length - 1]
      section.body += (section.body ? '\n' : '') + body
    }
  }
  return { title, intro: intro.join('\n'), sections, markup }
}
export async function importWord(file: File) {
  const mammoth = await import('mammoth')
  const bytes = await file.arrayBuffer()
  const result = await mammoth.convertToHtml(
    { arrayBuffer: bytes },
    {
      externalFileAccess: false,
      includeEmbeddedStyleMap: false,
      styleMap: [
        "p[style-name='Title'] => h1:fresh",
        "p[style-name='Heading 1'] => h2:fresh",
        "p[style-name='Heading 2'] => h3:fresh",
        'u => u',
      ],
      convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
    }
  )
  const root = document.createElement('div')
  root.innerHTML = cleanMarkup(result.value)
  const first = Array.from(root.children).find((el) => el.textContent?.trim())
  if (!first) throw new Error('Không đọc được nội dung văn bản.')
  while (root.firstElementChild !== first) root.firstElementChild?.remove()
  const title = document.createElement('h1')
  title.textContent = first.textContent
  first.replaceWith(title)
  root.querySelectorAll('p,h1').forEach((el) => {
    if (el === title) return
    if (
      el.tagName === 'H1' ||
      /^(Điều|Article)\s+\d+[.:\s]/i.test(el.textContent?.trim() ?? '')
    ) {
      const h = document.createElement('h2')
      h.textContent = el.textContent
      el.replaceWith(h)
    }
  })
  const tag = await applyWordLayout(bytes, root)
  const resultText = fromMarkup(root.innerHTML)
  resultText.markup = tag + resultText.markup
  return resultText
}
