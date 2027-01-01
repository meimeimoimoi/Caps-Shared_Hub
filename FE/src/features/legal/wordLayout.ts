import type JSZip from 'jszip'

type Picture = { src: string; width: number; angle: number }
type Layout = {
  left: number
  right: number
  top: number
  bottom: number
  header: number
  footer: number
  label: string
  foot: string
  logo?: Picture
  watermark?: Picture
}

const bound = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value)
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback
}
const prefix = /^<!--word-layout:([A-Za-z0-9+/=]+)-->/
export const layoutTag = (s?: string | null) => s?.match(prefix)?.[0] ?? ''
export function readLayout(s?: string | null): Layout | undefined {
  const raw = s?.match(prefix)?.[1]
  if (!raw) return
  try {
    const data = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))
      )
    )
    function picture(p: Picture | undefined) {
      if (
        !p ||
        typeof p.src !== 'string' ||
        !/^data:image\/(webp|png);base64,[a-z0-9+/=]+$/i.test(p.src)
      )
        return
      return {
        src: p.src,
        width: bound(p.width, 5, 780, 160),
        angle: bound(p.angle, -360, 360, 0),
      }
    }
    return {
      left: bound(data.left, 0, 180, 95),
      right: bound(data.right, 0, 180, 95),
      top: bound(data.top, 0, 260, 96),
      bottom: bound(data.bottom, 0, 260, 96),
      header: bound(data.header, 0, 200, 32),
      footer: bound(data.footer, 0, 200, 32),
      label: String(data.label ?? '').slice(0, 160),
      foot: String(data.foot ?? '').slice(0, 120),
      logo: picture(data.logo),
      watermark: picture(data.watermark),
    }
  } catch {
    return
  }
}

type Xml = Document | Element | null
function all(el: Xml, name: string) {
  return el ? Array.from(el.getElementsByTagNameNS('*', name)) : []
}
function one(el: Xml, name: string) {
  return el?.getElementsByTagNameNS('*', name)[0] ?? null
}
function attr(el: Xml, name: string) {
  return el instanceof Element
    ? Array.from(el.attributes).find((a) => a.localName === name)?.value
    : undefined
}
const value = (el: Xml, name: string) => attr(one(el, name), 'val')
const text = (el: Xml) =>
  all(el, 't')
    .map((t) => t.textContent)
    .join('')
async function xml(zip: JSZip, path: string) {
  const data = await zip.file(path)?.async('string')
  if (!data || /<!DOCTYPE/i.test(data)) return null
  return new DOMParser().parseFromString(data, 'application/xml')
}
function target(rels: Xml, id?: string) {
  const path =
    all(rels, 'Relationship')
      .find((r) => id && attr(r, 'Id') === id)
      ?.getAttribute('Target') ?? ''
  return path.replace(/^\/word\//, '')
}

async function image(
  zip: JSZip,
  drawing: Element,
  rels: Xml
): Promise<Picture | undefined> {
  const path = target(rels, attr(one(drawing, 'blip'), 'embed'))
  if (!/^media\/[\w.-]+\.(png|jpe?g)$/i.test(path)) return
  const blob = await zip.file('word/' + path)?.async('blob')
  if (!blob) return
  const width = Number(attr(one(drawing, 'extent'), 'cx')) / 9525
  const angle = Number(attr(one(drawing, 'xfrm'), 'rot') ?? 0) / 60000
  const rect = one(drawing, 'srcRect')
  const crop = (k: string) => bound(attr(rect, k), 0, 99999, 0) / 100000
  const bitmap = await createImageBitmap(blob, {
    resizeWidth: Math.round(bound(width * 2.5, 64, 1500, 480)),
  })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(
      1,
      Math.round(bitmap.width * (1 - crop('l') - crop('r')))
    )
    canvas.height = Math.max(
      1,
      Math.round(bitmap.height * (1 - crop('t') - crop('b')))
    )
    if (canvas.height > 2400) return
    canvas
      .getContext('2d')
      ?.drawImage(bitmap, -bitmap.width * crop('l'), -bitmap.height * crop('t'))
    return { src: canvas.toDataURL('image/webp', 0.95), width, angle }
  } finally {
    bitmap.close()
  }
}

function format(block: HTMLElement, p: Element, styles: Map<string, Element>) {
  const props = one(p, 'pPr')
  const firstText = all(p, 'r').find((r) => text(r).trim())
  const runs = [one(firstText ?? null, 'rPr'), one(props, 'rPr')]
  const seen = new Set<string>()
  for (let id = value(props, 'pStyle'); id && !seen.has(id);) {
    seen.add(id)
    const entry = styles.get(id)
    if (!entry) break
    runs.push(one(entry, 'rPr'))
    id = value(entry, 'basedOn')
  }
  const spacing = one(props, 'spacing'),
    ind = one(props, 'ind')
  const style = block.style
  const align = value(props, 'jc')
  if (align) style.textAlign = align === 'both' ? 'justify' : align
  const size = Number(runs.map((run) => value(run, 'sz')).find(Boolean)) / 2
  if (size) style.fontSize = size + 'pt'
  const font = runs.map((run) => {
    const fonts = one(run, 'rFonts')
    return attr(fonts, 'ascii') ?? attr(fonts, 'hAnsi')
  }).find(Boolean)
  if (font) style.fontFamily = font
  const color = value(one(props, 'rPr') ?? one(p, 'rPr'), 'color')
  if (color && /^[0-9a-f]{6}$/i.test(color)) style.color = '#' + color
  if (spacing) {
    style.marginTop = Number(attr(spacing, 'before') ?? 0) / 20 + 'pt'
    style.marginBottom = Number(attr(spacing, 'after') ?? 0) / 20 + 'pt'
    const line = Number(attr(spacing, 'line'))
    style.lineHeight = line
      ? attr(spacing, 'lineRule') === 'exact'
        ? line / 20 + 'pt'
        : String((line / 240) * 1.15)
      : '1.2'
  }
  if (ind) {
    style.marginLeft = Number(attr(ind, 'left') ?? 0) / 20 + 'pt'
    style.marginRight = Number(attr(ind, 'right') ?? 0) / 20 + 'pt'
    style.textIndent =
      (Number(attr(ind, 'firstLine') ?? 0) -
        Number(attr(ind, 'hanging') ?? 0)) /
        20 +
      'pt'
  }
  if (one(props, 'pageBreakBefore') || attr(one(p, 'br'), 'type') === 'page')
    style.breakBefore = 'page'
  if (one(props, 'keepNext')) style.breakAfter = 'avoid'
}

export async function applyWordLayout(bytes: ArrayBuffer, root: HTMLElement) {
  const { default: Zip } = await import('jszip')
  const zip = await Zip.loadAsync(bytes)
  const doc = await xml(zip, 'word/document.xml')
  const styles = new Map<string, Element>()
  for (const entry of all(await xml(zip, 'word/styles.xml'), 'style')) {
    const id = attr(entry, 'styleId')
    if (id) styles.set(id, entry)
  }
  const section = one(doc, 'sectPr')
  const paragraphs = new Map<string, Element[]>()
  const key = (s: string) => s.replace(/\s+/g, '')
  for (const p of all(doc, 'p')) {
    const k = key(text(p))
    if (!k) continue
    if (!paragraphs.has(k)) paragraphs.set(k, [])
    paragraphs.get(k)!.push(p)
  }
  for (const el of root.querySelectorAll<HTMLElement>(
    'h1,h2,h3,h4,h5,h6,p,li'
  )) {
    if (el.querySelector('p,li')) continue
    const p = paragraphs.get(key(el.textContent ?? ''))?.shift()
    if (p) format(el, p, styles)
  }
  if (!section) return ''
  const rels = await xml(zip, 'word/_rels/document.xml.rels')
  const path = (name: string) =>
    target(rels, attr(one(section, name + 'Reference'), 'id'))
  const head = path('header'),
    foot = path('footer')
  const header = await xml(zip, 'word/' + head)
  const footer = await xml(zip, 'word/' + foot)
  const media = await xml(zip, 'word/_rels/' + head + '.rels')
  const margin = (k: string, def: number) =>
    Number(attr(one(section, 'pgMar'), k) ?? def) / 15
  const layout: Layout = {
    left: margin('left', 1440),
    right: margin('right', 1440),
    top: margin('top', 1440),
    bottom: margin('bottom', 1440),
    header: margin('header', 480),
    footer: margin('footer', 480),
    label: text(header).trim(),
    foot: text(footer)
      .split(/Trang\s|Page\s/)[0]
      .trim(),
  }
  for (const drawing of all(header, 'drawing')) {
    const slot =
      attr(one(drawing, 'anchor'), 'behindDoc') === '1' ? 'watermark' : 'logo'
    if (!layout[slot])
      layout[slot] = await image(zip, drawing, media).catch(() => undefined)
  }
  const data = new TextEncoder().encode(JSON.stringify(layout))
  return (
    '<!--word-layout:' +
    btoa(Array.from(data, (c) => String.fromCharCode(c)).join('')) +
    '-->'
  )
}
