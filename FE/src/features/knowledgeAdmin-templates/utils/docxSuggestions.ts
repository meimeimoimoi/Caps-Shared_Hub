import type { DocxBlock, FoundField } from './docxFields.ts'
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

/** Suggest only legible two-field formulas whose three indicators are unique in the document. */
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
  return result
}
