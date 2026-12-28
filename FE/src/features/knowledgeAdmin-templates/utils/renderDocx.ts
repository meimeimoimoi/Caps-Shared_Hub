import { docxBlocks, renderDocx } from '../../../lib/docxBlocks'
import { boxRange, fillRanges, type Anchor } from './docxFields'

export { docxBlocks, renderDocx }

const blockEls = (root: Element) => [
  ...root.querySelectorAll('article > p, article > table'),
]
const rowsOf = (table: Element) => [
  ...table.querySelectorAll(':scope > tbody > tr, :scope > tr'),
]
const cellsOf = (row: Element) => [...row.querySelectorAll(':scope > td')]

/** A value to show at a field's place in the file; several parts fill successive blanks (day, month, year) */
export type Fill = {
  anchor: Anchor
  label: string
  text: string | string[]
  /** The field the value belongs to, for blanks the user types into */
  id?: string
  /** A tick box: `text` (☐ or ☒) takes the place of the file's box, and is never an input */
  box?: boolean
  /** Highlights fields modified by the expert */
  changed?: boolean
}

/** The text of each blank a fill found: one part per blank, or all parts in one when the file has fewer blanks */
export const blankTexts = (f: Fill, blanks: number) => {
  const parts = Array.isArray(f.text) ? f.text : [f.text]
  return blanks < parts.length ? [parts.filter(Boolean).join('/')] : parts
}

const locate = (root: Element, a: Anchor) => {
  let el: Element | undefined = blockEls(root)[a.block]
  if (el && a.cell) {
    const row = rowsOf(el)[a.cell[0]]
    el = row && cellsOf(row)[a.cell[1]]
    // A cell's own text sits in its paragraph; writing there keeps the cell's font and alignment
    if (el) el = el.querySelectorAll('p')[a.p ?? 0] ?? el
  }
  return el
}

// Swaps the characters [start, end) of an element's text for a node, across the spans Word splits text into
function put(el: Element, [start, end]: [number, number], node: Element) {
  const full = el.textContent ?? ''
  const nodes: Node[] =
    start > 0 && !/\s/.test(full[start - 1])
      ? [document.createTextNode(' '), node]
      : [node]
  if (end > start && /[.…]$/.test(full.slice(start, end)) && /^\p{L}/u.test(full.slice(end)))
    nodes.push(document.createTextNode(' '))
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const list: Text[] = []
  for (let t = walker.nextNode(); t; t = walker.nextNode()) list.push(t as Text)
  let pos = 0
  let placed = false
  for (const t of list) {
    const len = t.data.length
    const s = start - pos
    const e = end - pos
    pos += len
    // A range that starts right at the end of this node belongs to the next one (Word keeps a symbol such as
    // a tick box, or dots in another font, in a run of its own); only an empty range may sit at the very end
    if (!placed && s >= 0 && (s < len || (s === len && e <= len))) {
      const rest = t.splitText(s)
      rest.data = rest.data.slice(Math.min(e, len) - s)
      rest.before(...nodes)
      placed = true
    } else if (placed && s < 0 && e > 0) {
      t.data = t.data.slice(Math.min(e, len))
    }
  }
  if (!placed) {
    // An empty blank (often a table's value cell) has no Word run to sit in, so it would fall back to the app's
    // font; borrow the family and size of the nearest text in the same row, or else the enclosing block
    const near = [el.closest('tr'), el.parentElement].find((box) =>
      box?.textContent?.trim()
    )
    const walk = near && document.createTreeWalker(near, NodeFilter.SHOW_TEXT)
    let text = walk?.nextNode()
    while (text && !text.textContent?.trim()) text = walk?.nextNode()
    const run = text?.parentElement
    // A fill brings its own font; only other nodes borrow the row's
    if (run && node instanceof HTMLElement && !node.dataset.fill) {
      const style = getComputedStyle(run)
      node.style.fontFamily = style.fontFamily
      node.style.fontSize = style.fontSize
    }
    el.append(...nodes)
  }
}

// Every value written into the file looks the same, whatever run it lands in (bold, italic, a bigger
// heading cell or an empty cell with no run at all): the form's body font, upright, regular weight
const fillFont = (el: HTMLElement) => {
  el.style.fontFamily = '"Times New Roman", Times, serif'
  el.style.fontSize = '16px'
  el.style.fontStyle = 'normal'
  el.style.fontWeight = '400'
}

const mark = (
  text: string,
  label: string,
  fill: number,
  box = false,
  changed = false
) => {
  const m = document.createElement('mark')
  m.dataset.fill = String(fill)
  m.textContent = text
  m.title = label
  m.className = changed
    ? 'bg-amber-100 text-fg-strong ring-amber-500/70 rounded-sm px-0.5 ring-2'
    : 'bg-accent-soft text-fg-strong rounded-sm px-0.5'
  fillFont(m)
  // The file's box may be a Wingdings symbol; the ticked one needs a font that has ☐ and ☒
  if (box) m.style.fontFamily = '"Segoe UI Symbol", "DejaVu Sans", sans-serif'
  return m
}

// An input in place of the blank [start, end); `el` must be on the page so the dots it replaces can be measured
function putInput(
  el: Element,
  range: [number, number],
  fill: number,
  label: string
) {
  const dots = document.createElement('span')
  dots.textContent = (el.textContent ?? '').slice(...range)
  put(el, range, dots)
  const input = document.createElement('input')
  input.dataset.fill = String(fill)
  input.title = label
  input.setAttribute('aria-label', label)
  // As wide as its dots so the page keeps the file's layout; it grows with a longer value where browsers can
  input.size = 1
  fillFont(input)
  input.style.minWidth = `${Math.max(dots.getBoundingClientRect().width, 32)}px`
  input.className =
    'bg-accent-soft text-fg-strong focus:outline-accent field-sizing-content max-w-full rounded-sm border-b border-dotted border-current px-0.5 focus:outline-2 disabled:opacity-70 print:bg-transparent'
  dots.replaceWith(input)
  // max-w-full does not hold in a table cell: the cell widens to the value instead, and a long one pushes the
  // next column off the page. Cap it at the width its block has in the file, but leave a narrow amount cell
  // room for a whole amount (2.620.000.000); anything longer scrolls inside the input
  if (el.clientWidth)
    input.style.maxWidth = `${Math.max(el.clientWidth, 160)}px`
}

/**
 * Writes each value into its blank in a rendered copy of the file, highlighted, with the field name on hover.
 * Each blank carries `data-fill` = the fill's index. With `editable`, it gets an empty input instead; the caller sets values.
 */
export function fillDocx(root: HTMLElement, fills: Fill[], editable = false) {
  fills.forEach((f, i) => {
    const el = locate(root, f.anchor)
    if (!el) return
    if (f.box) {
      const text = Array.isArray(f.text) ? f.text.join('') : f.text
      put(
        el,
        boxRange(el.textContent ?? '', f.anchor.find),
        mark(text, f.label, i, true, f.changed)
      )
      return
    }
    const parts = Array.isArray(f.text) ? f.text : [f.text]
    let ranges = fillRanges(el.textContent ?? '', f.anchor.find, parts.length)
    if (ranges.length < parts.length) ranges = ranges.slice(0, 1)
    const values = blankTexts(f, ranges.length)
    // Last blank first, so the earlier offsets stay valid
    for (let j = ranges.length - 1; j >= 0; j--)
      if (editable) putInput(el, ranges[j], i, f.label)
      else put(el, ranges[j], mark(values[j], f.label, i, false, f.changed))
  })
}
