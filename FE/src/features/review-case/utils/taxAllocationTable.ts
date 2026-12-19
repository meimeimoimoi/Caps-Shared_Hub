export interface PositionedText {
  x: number
  y: number
  width: number
  str: string
}

export const isTaxAllocation = (fields: readonly { label: string }[]) =>
  fields.some((field) => /tổng số thuế TNDN phải nộp được phân bổ/i.test(field.label))

const COLUMN_NUMBER = /^\((\d{1,2})\)(?:\s*=|$)/
const BODY_ROWS = ['1.', '2.', 'Nhà máy', '3.', 'Nhà máy', 'Tổng cộng']
const COLUMN_VALUE = /^\s*(?:\[(?:06|07)\]\s*)?(-?\d+(?:[.,]\d+)*)(?:\s*%)?\s*$/

export function readTaxAllocationCells(lines: PositionedText[][]) {
  const centers = new Map<number, number>()
  const cells = new Map<string, string>()
  const firstColumnLine = lines.findIndex((line) =>
    line.some((item) => COLUMN_NUMBER.exec(item.str)?.[1] === '1')
  )
  if (firstColumnLine < 0) return cells

  let lastHeaderLine = -1
  const midpoint = (text: PositionedText) => text.x + text.width / 2

  // Formula columns can put their marker on a line above the single-number columns.
  const headingStart = Math.max(0, firstColumnLine - 3)
  const heading = lines.slice(headingStart, firstColumnLine + 4)
    .map((line, offset) => ({ line, index: headingStart + offset }))
    .sort((a, b) => Math.abs(a.index - firstColumnLine) - Math.abs(b.index - firstColumnLine))
  for (const { line, index } of heading) {
    for (const item of line) {
      const marker = COLUMN_NUMBER.exec(item.str)
      if (!marker) continue
      const column = Number(marker[1])
      if (column <= 13 && !centers.has(column)) {
        lastHeaderLine = Math.max(lastHeaderLine, index)
        centers.set(column, midpoint(item))
      }
    }
  }

  if (centers.size !== 13) return cells
  const columns = Array.from({ length: 13 }, (_, index) => centers.get(index + 1)!)
  if (columns.some((x, index) => index > 0 && x <= columns[index - 1])) return cells

  const body = lines.slice(lastHeaderLine + 1)
  const rows: number[] = []
  const labelRight = (columns[1] + columns[2]) / 2
  let bodyEnd = body.length
  for (const [index, line] of body.entries()) {
    const label = line
      .filter((item) => item.x < labelRight)
      .map((item) => item.str)
      .join(' ')
      .trim()
      .replace(/^(\d)\s+\./, '$1.')
    if (/^tôi cam đoan/i.test(label)) {
      bodyEnd = index
      break
    }
    const marker = BODY_ROWS[rows.length]
    if (marker && (label === marker || label.startsWith(marker + ' ') ||
      (marker === 'Nhà máy' && /^nhà máy[.…]/i.test(label))))
      rows.push(line[0].y)
  }
  if (rows.length !== BODY_ROWS.length) return cells

  const rightEdge = columns[12] + (columns[12] - columns[11]) / 2
  for (const line of body.slice(0, bodyEnd)) {
    for (const item of line) {
      const x = midpoint(item)
      if (x < labelRight || x >= rightEdge || item.y > rows[0] + 6 ||
          item.y < rows[5] - (rows[4] - rows[5]) / 2) continue
      const value = COLUMN_VALUE.exec(item.str)?.[1]
      if (!value) continue
      const column = columns.findIndex((center, index) =>
        index === columns.length - 1 || x < (center + columns[index + 1]) / 2
      )
      const row = rows.findIndex((y, index) =>
        index === rows.length - 1 || item.y >= (y + rows[index + 1]) / 2
      )
      // The Word schema indices include two heading rows and one numbering row.
      const key = `${row + 3}:${column}`
      if (!cells.has(key)) cells.set(key, value)
    }
  }
  return cells
}
