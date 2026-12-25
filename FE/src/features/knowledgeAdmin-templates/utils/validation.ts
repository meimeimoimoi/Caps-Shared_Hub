import type { NewTemplateInput } from '../types'

/**
 * Field id from its label: no accents, lower case, joined by "_" ("Mã số thuế" → "ma_so_thue").
 * An indicator coded with a letter keeps only its code ("[A1] Tổng lợi nhuận" → "a1"), so formulas read like the form;
 * "[01] ..." codes start with a digit, which a formula would read as a number, so they keep the label.
 */
export const toFieldId = (label: string) =>
  (/^\s*\[([A-Za-z]\w*)\]/.exec(label)?.[1] ?? label)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')

/** A problem that blocks saving: `target` is the control to fix, `field` the index of the field it is about */
export type TemplateIssue = {
  message: string
  target:
    | 'code'
    | 'taxYear'
    | 'title'
    | 'category'
    | 'fields'
    | 'label'
    | 'group'
    | 'anchor'
    | 'formula'
    | 'options'
    | 'triggers'
  trigger?: number
  field?: number
}

/** The problems that block saving, in the order they appear on the form; empty = valid */
export function templateIssues(input: NewTemplateInput): TemplateIssue[] {
  const issues: TemplateIssue[] = []
  if (!input.code.trim())
    issues.push({ message: 'Nhập mã mẫu.', target: 'code' })
  if (
    !Number.isInteger(input.taxYear) ||
    input.taxYear < 2000 ||
    input.taxYear > 2100
  )
    issues.push({ message: 'Nhập năm tính thuế của mẫu.', target: 'taxYear' })
  if (!input.title.trim())
    issues.push({ message: 'Nhập tên mẫu.', target: 'title' })
  if (!input.category)
    issues.push({ message: 'Chọn nhóm mẫu.', target: 'category' })
  if (input.fields.length === 0)
    issues.push({
      message: 'Thêm ít nhất một trường người dùng cần nhập.',
      target: 'fields',
    })
  input.fields.forEach((f, i) => {
    if (!f.label.trim())
      issues.push({
        message: `Trường ${i + 1}: nhập tên trường.`,
        target: 'label',
        field: i,
      })
  })
  // One group name serves all its fields, so the ungrouped ones are named together
  const ungrouped = input.fields.flatMap((f, i) => (f.group.trim() ? [] : [i]))
  if (ungrouped.length)
    issues.push({
      message: `Đặt tên nhóm cho trường ${ungrouped.map((i) => i + 1).join(', ')}.`,
      target: 'group',
      field: ungrouped[0],
    })
  // Two fields with one id would overwrite each other's input
  const ids = new Set<string>()
  input.fields.forEach((f, i) => {
    if (f.id && ids.has(f.id))
      issues.push({
        message: `Tên trường "${f.label}" bị trùng.`,
        target: 'label',
        field: i,
      })
    ids.add(f.id)
  })
  // The rest of each rule (formula ids, loops, one field per role) is checked by workflow on save
  input.fields.forEach((f, i) => {
    if (f.fillMode === 'computed' && !f.formula?.trim())
      issues.push({
        message: `Trường ${i + 1}: nhập công thức (mở Chi tiết trường).`,
        target: 'formula',
        field: i,
      })
    if (f.type === 'select' && !f.options?.length)
      issues.push({
        message: `Trường ${i + 1}: nhập các lựa chọn (mở Chi tiết trường).`,
        target: 'options',
        field: i,
      })
  })
  input.legalMetadata?.expertReviewTriggers?.forEach((t, i) => {
    if (!t.when || !t.message)
      issues.push({
        message: `Điều kiện cần chuyên gia ${i + 1}: chọn trường, nhập giá trị và thông báo (giá trị chữ chỉ dùng “bằng” hoặc “khác”).`,
        target: 'triggers',
        trigger: i,
      })
  })
  // Two fields on one blank would write over each other in the file
  const places = new Map<string, number>()
  input.fields.forEach((f, i) => {
    if (!f.anchor) return
    const place = JSON.stringify(f.anchor)
    const first = places.get(place)
    if (first === undefined) places.set(place, i)
    else
      issues.push({
        message: `Trường ${i + 1} trùng vị trí trên file với trường ${first + 1}.`,
        target: 'anchor',
        field: i,
      })
  })
  return issues
}

/** One row of the expert-review conditions on the create page */
export type Trigger = {
  key: number
  field: string
  op: string
  value: string
  message: string
}

const NUMBER = /^-?\d+(\.\d+)?$/

/**
 * The server's condition text for one trigger row ("c3a > 0", "lien_ket == 'Có'"), or '' while the row is
 * unfinished. A value that is not a number is compared as text, which the server only allows with == and !=.
 */
export function toCondition(t: Trigger, ids: ReadonlySet<string>) {
  const value = t.value.trim()
  if (!ids.has(t.field) || !value) return ''
  if (NUMBER.test(value)) return `${t.field} ${t.op} ${value}`
  if (t.op !== '==' && t.op !== '!=') return ''
  return `${t.field} ${t.op} '${value.replace(/'/g, '')}'`
}
