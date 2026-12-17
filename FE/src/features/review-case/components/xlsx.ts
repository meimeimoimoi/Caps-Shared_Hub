/** One sheet as text: only rows and columns that hold something, with their Excel row number and column letter. */
export interface XlsxSheet {
  name: string
  columns: string[]
  rows: { number: number; cells: XlsxCell[] }[]
}
export interface XlsxCell {
  text: string
  numeric: boolean
  colSpan: number
  rowSpan: number
}

// The file comes from the other party: a part that unpacks past this is refused, not left to freeze the tab
const MAX_PART_BYTES = 64 * 1024 * 1024

/** Reads a part of the zip by name, or null when it is not there. */
async function openZip(blob: Blob) {
  const buffer = await blob.arrayBuffer()
  const view = new DataView(buffer)
  const u16 = (at: number) => view.getUint16(at, true)
  const u32 = (at: number) => view.getUint32(at, true)
  // The end record sits last, behind a comment of unknown length
  let end = buffer.byteLength - 22
  while (end >= 0 && u32(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('Not a zip file')

  const parts = new Map<string, { at: number; size: number; method: number }>()
  let at = u32(end + 16)
  for (let i = u16(end + 10); i > 0; i--) {
    const nameLength = u16(at + 28)
    const name = new TextDecoder().decode(
      new Uint8Array(buffer, at + 46, nameLength)
    )
    parts.set(name, {
      at: u32(at + 42),
      size: u32(at + 20),
      method: u16(at + 10),
    })
    at += 46 + nameLength + u16(at + 30) + u16(at + 32)
  }

  return async (name: string): Promise<Document | null> => {
    const part = parts.get(name)
    if (!part) return null
    const start = part.at + 30 + u16(part.at + 26) + u16(part.at + 28)
    const raw = blob.slice(start, start + part.size)
    let read = 0
    const limit = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        read += chunk.length
        if (read > MAX_PART_BYTES) controller.error(new Error('Too large'))
        else controller.enqueue(chunk)
      },
    })
    const bytes =
      part.method === 0
        ? raw.stream()
        : raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))
    const xml = await new Response(bytes.pipeThrough(limit)).text()
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    if (doc.querySelector('parsererror')) throw new Error(`Broken ${name}`)
    return doc
  }
}

// Some writers prefix every tag (x:row), so match on the local name
const all = (node: Document | Element, tag: string) =>
  Array.from(node.getElementsByTagNameNS('*', tag))
// Skips the phonetic hints Japanese files carry next to the text
const textOf = (node: Element) =>
  all(node, 't')
    .filter((t) => t.parentElement?.localName !== 'rPh')
    .map((t) => t.textContent)
    .join('')

const columnIndex = (ref: string) =>
  [...ref.replace(/[^A-Z]/g, '')].reduce(
    (n, letter) => n * 26 + letter.charCodeAt(0) - 64,
    0
  )
const columnName = (n: number): string =>
  n === 0
    ? ''
    : columnName(Math.floor((n - 1) / 26)) +
      String.fromCharCode(65 + ((n - 1) % 26))

// Built-in number formats the file refers to by id only (ECMA-376 18.8.30)
const BUILT_IN: Record<number, string> = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  14: 'd/m/y',
  15: 'd/m/y',
  16: 'd/m/y',
  17: 'd/m/y',
  18: 'h:mm',
  19: 'h:mm',
  20: 'h:mm',
  21: 'h:mm',
  22: 'd/m/y h:mm',
  37: '#,##0',
  38: '#,##0',
  39: '#,##0.00',
  40: '#,##0.00',
  41: '#,##0',
  42: '#,##0',
  43: '#,##0.00',
  44: '#,##0.00',
  45: '[h]:mm',
  46: '[h]:mm',
  47: '[h]:mm',
}

// ponytail: grouping, decimals, percent, dates and leading zeros only; currency signs and colours are dropped
function formatNumber(n: number, format: string, locale: string) {
  const code = format
    .split(';')[0]
    .replace(/"[^"]*"|\\.|_.|\[(?![hms]+\])[^\]]*\]/gi, '')
  if (/\[[hms]+\]/i.test(code)) {
    const minutes = Math.round(n * 1440)
    return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
  }
  if (/[dyhs]|mm/i.test(code)) {
    // Excel counts days from 30/12/1899
    const date = new Date(Math.round((n - 25569) * 86400) * 1000)
    return date.toLocaleString(locale, {
      timeZone: 'UTC',
      ...(/[dy]|mmm/i.test(code) && {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }),
      ...(/[hs]/i.test(code) && { hour: '2-digit', minute: '2-digit' }),
    })
  }
  // A tax code or phone number kept as a number
  if (/^0{2,}$/.test(code))
    return String(Math.round(n)).padStart(code.length, '0')
  const decimals = /\.([0#?]+)/.exec(code)?.[1]
  return n.toLocaleString(locale, {
    style: code.includes('%') ? 'percent' : 'decimal',
    // Without a thousands sign in the format a year stays 2026
    useGrouping: code.includes(','),
    minimumFractionDigits: decimals?.replace(/[^0]/g, '').length ?? 0,
    maximumFractionDigits: /[0#]/.test(code) ? (decimals?.length ?? 0) : 10,
  })
}

/** Reads an .xlsx into plain text tables in the browser: no markup of the file reaches the page. */
export async function readXlsx(
  blob: Blob,
  locale: string
): Promise<XlsxSheet[]> {
  const open = await openZip(blob)
  const [workbook, links, strings, styles] = await Promise.all([
    open('xl/workbook.xml'),
    open('xl/_rels/workbook.xml.rels'),
    open('xl/sharedStrings.xml'),
    open('xl/styles.xml'),
  ])
  if (!workbook || !links) throw new Error('Not a workbook')

  const shared = strings ? all(strings, 'si').map(textOf) : []
  const custom = new Map(
    (styles ? all(styles, 'numFmt') : []).map((x) => [
      Number(x.getAttribute('numFmtId')),
      x.getAttribute('formatCode') ?? '',
    ])
  )
  const cellStyles = styles ? all(styles, 'cellXfs')[0] : undefined
  const formats = (cellStyles ? all(cellStyles, 'xf') : []).map((x) => {
    const id = Number(x.getAttribute('numFmtId'))
    return custom.get(id) ?? BUILT_IN[id] ?? ''
  })
  // Old Mac workbooks count days from 1904
  const is1904 = /^(1|true)$/.test(
    all(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? ''
  )
  const isDate = (format: string) =>
    /[dy]/i.test(format.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''))

  const valueOf = (cell: Element): { text: string; numeric: boolean } => {
    const type = cell.getAttribute('t') ?? 'n'
    if (type === 'inlineStr') return { text: textOf(cell), numeric: false }
    const value = all(cell, 'v')[0]?.textContent ?? ''
    if (!value) {
      // A formula the writing program never calculated
      const formula = all(cell, 'f')[0]?.textContent
      return { text: formula ? `=${formula}` : '', numeric: false }
    }
    if (type === 's')
      return { text: shared[Number(value)] ?? '', numeric: false }
    if (type === 'b')
      return { text: value === '1' ? 'TRUE' : 'FALSE', numeric: false }
    if (type !== 'n' || Number.isNaN(Number(value)))
      return { text: value, numeric: false }
    const format = formats[Number(cell.getAttribute('s') ?? 0)] ?? ''
    const offset = is1904 && isDate(format) ? 1462 : 0
    return {
      text: formatNumber(Number(value) + offset, format, locale),
      numeric: true,
    }
  }

  const targets = new Map(
    all(links, 'Relationship').map((x) => [
      x.getAttribute('Id'),
      x.getAttribute('Target') ?? '',
    ])
  )
  const sheets: XlsxSheet[] = []
  for (const sheet of all(workbook, 'sheet')) {
    const id = Array.from(sheet.attributes).find((x) => x.localName === 'id')
    const target = targets.get(id?.value ?? '') ?? ''
    const doc = await open(
      target.startsWith('/') ? target.slice(1) : `xl/${target}`
    )
    // A chart sheet has no cells
    if (!doc) continue

    let lastRow = 0
    const used = new Set<number>()
    const rows = all(doc, 'row').flatMap((row) => {
      lastRow = Number(row.getAttribute('r') ?? lastRow + 1)
      let lastColumn = 0
      const values = new Map<number, { text: string; numeric: boolean }>()
      for (const cell of all(row, 'c')) {
        const ref = cell.getAttribute('r')
        lastColumn = ref ? columnIndex(ref) : lastColumn + 1
        const value = valueOf(cell)
        if (!value.text) continue
        used.add(lastColumn)
        values.set(lastColumn, value)
      }
      return values.size ? [{ number: lastRow, values }] : []
    })
    const columns = [...used].sort((a, b) => a - b)

    // Merged cells: the first one spans the kept rows and columns of its range, the others are left out
    const spans = new Map<string, { colSpan: number; rowSpan: number }>()
    const covered = new Set<string>()
    for (const merge of all(doc, 'mergeCell')) {
      const [from, to = from] = (merge.getAttribute('ref') ?? '').split(':')
      const inRange = (n: number, a: number, b: number) => n >= a && n <= b
      const cs = columns.filter((c) =>
        inRange(c, columnIndex(from), columnIndex(to))
      )
      const rs = rows
        .map((r) => r.number)
        .filter((r) =>
          inRange(r, Number(/\d+/.exec(from)), Number(/\d+/.exec(to)))
        )
      for (const r of rs) for (const c of cs) covered.add(`${r}:${c}`)
      const first = `${rs[0]}:${cs[0]}`
      covered.delete(first)
      spans.set(first, { colSpan: cs.length, rowSpan: rs.length })
    }

    sheets.push({
      name: sheet.getAttribute('name') ?? '',
      columns: columns.map(columnName),
      rows: rows.map(({ number, values }) => ({
        number,
        cells: columns
          .filter((c) => !covered.has(`${number}:${c}`))
          .map((c) => ({
            ...(values.get(c) ?? { text: '', numeric: false }),
            ...(spans.get(`${number}:${c}`) ?? { colSpan: 1, rowSpan: 1 }),
          })),
      })),
    })
  }
  return sheets
}
