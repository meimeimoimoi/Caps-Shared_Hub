import { DOTS, type DocxBlock, type FoundField } from './docxFields.ts'
import { toFieldId } from './validation.ts'

export const templateFieldId = (label: string) => {
  const id = toFieldId(label)
  return /^\d/.test(id) ? `f_${id}` : id
}

type Suggestion =
  | { kind: 'formula'; formula: string; printed: string; sample: number; sourceLabels: string[] }
  | { kind: 'review' | 'narrative' }

const fieldCode = /^\[([a-z]*\d+[a-z]?)\]/i
const printedFormula = /\[([a-z]*\d+[a-z]?)\]\s*=\s*(\[[a-z]*\d+[a-z]?\]\s*[-−+*×/÷]\s*\[[a-z]*\d+[a-z]?\])(?!\s*[-−+*×/÷^%=])/gi
export const SAMPLE_VALUE = 1_000_000
export const SAMPLE_PERCENT = 10

/** Reads the equation printed next to a row's indicator or inside its code cell. */
function indicatorEquation(text: string, target: string, byId: Map<string, FoundField[]>): Suggestion | undefined {
  const start = new RegExp('(?:^|\\()\\s*' + target + '\\s*=\\s*', 'i').exec(text)
  if (!start) return
  let expression = text.slice(start.index + start[0].length).trim()
  if (start[0].includes('(') && expression.endsWith(')')) expression = expression.slice(0, -1).trim()
  // A chained equality prints equivalent ways to compute the same indicator.
  const parts = expression.split('=').map(part => part.trim())
  const arithmetic = /^[a-z]+\d*[a-z]?(?:\s*[-+−]\s*[a-z]+\d*[a-z]?)*$/i
  const productSum = /^\([a-z]+\d+[a-z]?\s*[x×*]\s*[a-z]+\d+[a-z]?\)(?:\s*\+\s*\([a-z]+\d+[a-z]?\s*[x×*]\s*[a-z]+\d+[a-z]?\))*$/i
  if (!parts.every(part => arithmetic.test(part) || productSum.test(part))) return { kind: 'review' }
  const printed = parts[0]
  const tokens = printed.replace(/(\([a-z]+\d+[a-z]?)\s*[x×]\s*/gi, '$1 * ').match(/[a-z]+\d*[a-z]?|[-−+*()]/gi) ?? []
  const sourceLabels: string[] = []
  const formula: string[] = []
  let sample = 0
  let term = SAMPLE_VALUE
  let sign = 1
  let multiply = false
  for (const token of tokens) {
    if (/^[a-z]/i.test(token)) {
      const matches = byId.get(token.toLowerCase())
      if (matches?.length !== 1 || token.toLowerCase() === target) return { kind: 'review' }
      const source = matches[0]
      const percentage = /%/.test(source.label)
      if (percentage && !productSum.test(printed)) return { kind: 'review' }
      sourceLabels.push(source.label)
      formula.push(percentage ? '(' + token.toLowerCase() + ' / 100)' : token.toLowerCase())
      const value = percentage ? SAMPLE_PERCENT / 100 : SAMPLE_VALUE
      term = multiply ? term * value : value
      multiply = false
    } else {
      formula.push(token === '−' ? '-' : token)
      if (token === '*') multiply = true
      if (['+', '-', '−'].includes(token)) {
        sample += sign * term
        sign = token === '+' ? 1 : -1
      }
    }
  }
  return { kind: 'formula', formula: formula.join(' '), printed, sample: sample + sign * term, sourceLabels }
}
/** Derives formulas from explicit indicators and the known loss carryforward table. */
export function docxSuggestions(blocks: DocxBlock[], fields: FoundField[]) {
  const byCode = new Map<string, string[]>()
  for (const field of fields) {
    const code = field.label.match(fieldCode)?.[1].toLowerCase()
    if (code) byCode.set(code, [...(byCode.get(code) ?? []), field.label])
  }
  const result = new Map<string, Suggestion>()
  for (const field of fields) {
    if (/tổng cộng/i.test(field.label)) result.set(field.label, { kind: 'review' })
    if (/giải trình|thuyết minh/i.test(field.label)) result.set(field.label, { kind: 'narrative' })
  }
  const candidates = new Map<string, Array<Extract<Suggestion, { kind: 'formula' }>>>()
  for (const text of blocks.flatMap((block) => typeof block === 'string' ? [block] : block.flat(2))) {
    for (const [, target, printed] of text.matchAll(printedFormula)) {
      const [, left, operator, right] = printed.match(/\[([\w]+)\]\s*([-−+*×/÷])\s*\[([\w]+)\]/) ?? []
      if (!left || !right || [target, left, right].some((id) => byCode.get(id.toLowerCase())?.length !== 1)) continue
      if ([left, right].some((id) => id.toLowerCase() === target.toLowerCase())) continue
      const label = byCode.get(target.toLowerCase())![0]
      const sourceLabels = [byCode.get(left.toLowerCase())![0], byCode.get(right.toLowerCase())![0]]
      const sign = ({ '−': '-', '×': '*', '÷': '/' } as Record<string, string>)[operator] ?? operator
      const sample = sign === '+' ? SAMPLE_VALUE + SAMPLE_VALUE
        : sign === '-' ? 0 : sign === '*' ? SAMPLE_VALUE * SAMPLE_VALUE : 1
      const formula = sourceLabels.map(templateFieldId).join(` ${sign} `)
      const options = candidates.get(label) ?? []
      if (!options.some((option) => option.formula === formula)) {
        candidates.set(label, [...options, { kind: 'formula', formula, printed, sample, sourceLabels }])
      }
    }
  }
  for (const [label, options] of candidates) {
    result.set(label, options.length === 1 ? options[0] : { kind: 'review' })
  }
  blocks.forEach((block, blockIndex) => {
    if (typeof block === 'string') return
    const rows = block.map((row) => row.map((cell) => cell.join(' ').trim()))
    // A full-width total uses the same column as each detail row, including under split headers.
    const tableFields = fields.filter((field) => field.anchor.block === blockIndex && field.anchor.cell)
    const codeColumn = rows[0]?.findIndex(cell => /^mã chỉ tiêu/i.test(cell)) ?? -1
    if (codeColumn > 0) {
      const byId = new Map<string, FoundField[]>()
      for (const field of fields) {
        const id = templateFieldId(field.label)
        byId.set(id, [...(byId.get(id) ?? []), field])
      }
      for (const field of tableFields) {
        const row = rows[field.anchor.cell![0]]
        const target = templateFieldId(field.label)
        if (!/^[a-z]+\d*[a-z]?$/.test(target) || byId.get(target)?.length !== 1) continue
        const suggestion = indicatorEquation(row[codeColumn], target, byId)
          ?? indicatorEquation(row[codeColumn - 1], target, byId)
        if (suggestion) result.set(field.label, suggestion)
      }
    }
    const amountAt = new Map(tableFields.filter((field) => field.type === 'money')
      .map((field) => [field.anchor.cell!.join(','), field]))
    const detailRows = new Set(tableFields.filter((field) =>
      /\((?:[^()]*, )?(?:dòng|năm) \d+\)$/i.test(field.label)).map((field) => field.anchor.cell![0]))
    for (const target of tableFields) {
      if (!/tổng cộng/i.test(target.label) || candidates.has(target.label)) continue
      const [totalRow, column] = target.anchor.cell!
      const row = rows[totalRow]
      if (!row.some((value) => /^tổng cộng$/i.test(value))) continue

      const labelsInDirection = (step: number) => {
        const labels: string[] = []
        for (let i = totalRow + step; i > 0 && i < rows.length; i += step) {
          const entry = rows[i]
          if (entry.every((value) => !value || /^(?:…|\.{3,})$/.test(value))) continue
          if (entry.some((value) => /^tổng cộng$/i.test(value)) || entry.length !== row.length
              || entry.some((value) => /^\(\d+\)$/.test(value))) break
          if (/^(?:[xX×]|[-–—])$/.test(entry[column])) continue
          if (!detailRows.has(i)) return []
          const source = amountAt.get([i, column].join(','))
          if (!source) return []
          labels.push(source.label)
        }
        return step < 0 ? labels.reverse() : labels
      }
      const above = labelsInDirection(-1)
      const below = labelsInDirection(1)
      if (!!above.length === !!below.length) continue
      const sourceLabels = above.length ? above : below
      const ids = sourceLabels.map(templateFieldId)
      if (new Set(ids).size !== ids.length) continue
      result.set(target.label, { kind: 'formula', formula: ids.join(' + '),
        printed: 'Tổng các dòng cùng cột', sample: sourceLabels.length * SAMPLE_VALUE, sourceLabels })
    }
    const header = rows[0]
    const column = header?.indexOf('Số lỗ được chuyển trong kỳ tính thuế này')
    if (header?.length !== 6 || column !== 4 || header[1] !== 'Năm phát sinh lỗ') return

    for (const target of fields) {
      const cell = target.anchor.cell
      if (target.anchor.block !== blockIndex || !cell || cell[1] !== 2) continue
      const [rowIndex] = cell
      const row = rows[rowIndex]
      const code = /^\[(04|05)\] Tổng cộng$/i.exec(target.label)?.[1]
      if (!code || row?.length !== 4 || row[1] !== 'Tổng cộng' || row[2] !== `[${code}]`
          || candidates.has(target.label)) continue
      const section = code === '04' ? 'I' : 'II'
      const sectionRow = rows.slice(0, rowIndex).findLastIndex((entry) =>
        /^[IVX]+\.?$/.test(entry[0]) && entry.length === 2
      )
      if (sectionRow < 0 || rows[sectionRow][0].replace(/\.$/, '') !== section) continue
      const sourceRows = rows.slice(sectionRow + 1, rowIndex)
        .map((entry, index) => ({ entry, index: sectionRow + index + 1 }))
        .filter(({ entry }) => entry.some((value) => value && !/^(?:…|\.{3,})$/.test(value)))
      if (!sourceRows.length || sourceRows.some(({ entry }) =>
        entry.length !== header.length || !/^năm\s*(?:…|\.{3,})$/i.test(entry[1])
        || (entry[column] && !DOTS.test(entry[column]))
      )) continue
      const sources = sourceRows.map(({ index }) => fields.find((field) =>
        field.anchor.block === blockIndex && field.anchor.cell?.[0] === index
        && field.anchor.cell[1] === column && field.type === 'money'
      ))
      if (sources.some((source) => !source)) continue
      const sourceLabels = sources.flatMap((source) => source ? [source.label] : [])
      const ids = sourceLabels.map(templateFieldId)
      if (new Set(ids).size !== ids.length) continue
      result.set(target.label, {
        kind: 'formula',
        formula: ids.join(' + '),
        printed: 'Tổng số lỗ chuyển trong kỳ',
        sample: sourceLabels.length * SAMPLE_VALUE,
        sourceLabels,
      })
    }
  })
  return result
}
