import type { DocxBlock } from '../../../lib/docxBlocks.ts'
import type { SchemaField } from '../../drafting/types/index.ts'
import type { QuickField } from './quickFields.ts'

/** A .docx body in reading order: a paragraph's text, or a table as rows of cells of paragraph texts */
export type { DocxBlock }

export type Anchor = NonNullable<SchemaField['anchor']>

export type FoundField = QuickField & { anchor: Anchor }

export const DOTS = /\.{3,}|…/
// A coded item opens a line or stands apart; "chỉ tiêu [04] được..." inside a sentence is a note, not a blank
export const CODE =
  /(?:^|\s{2,})\[(\d+[a-z]?)\]\s*([^:[\]…]*?)\s*(?=:|\.{2,}|…|\s{2,}\[|$)/gi
const PLACEHOLDER = /\{\{\s*([^{}]+?)\s*\}\}/g
export const LABEL_DOTS = /(?:^|[,;]\s*)([^:[\]…,;.]{2,60}?)\s*:\s*(?:\.{3,}|…)/g
const DATE_LINE = /ngày\s*(?:\.{2,}|…)+\s*tháng/i
// "..., ngày ... tháng": the dots before the date are the place the form is signed
const PLACE = /^\s*(?:\.{2,}|…)+\s*,\s*ngày/i
// "Từ ..../..../.... đến ..../..../....": a period, each end a date filling its own day/month/year dots
const PERIOD = /từ\s*(?:\.{2,}|…)+\s*\/.*?đến\s*(?:\.{2,}|…)/i
// A Word tab leader after "ngày" renders as whitespace, so the date may have no literal dots.
const CONTRACT_BLANKS = /^:\s*số\s*(?:\.{2,}|…)+\s*ngày\s*(?:(?:\.{2,}|…)+(?:\s*\/\s*(?:\.{2,}|…)+){0,2})?\s*$/i
const CONTRACT_DATE = /ngày\s*(?:\.{2,}|…)+(?!\s*tháng)/i
const ROMAN = /^[IVX]+\.?$/
const CELL_CODE = /^\[\d+[a-z]?\]$/i
const NUMBERING = /^\(\d+\)$/
const additiveColumn = (label: string) => typeOf(label) === 'money' && !/tỷ lệ|tỉ lệ|%|đơn giá|bình quân/i.test(label)
const TOTAL_CODE = /^(\[\d+[a-z]?\])\s*(?:\.{2,}|…)*$/i
// An unticked box as Word stores it: the Unicode one, or a Wingdings symbol in the private-use area
export const BOXES = /[☐□❏❐❑❒\uF06F-\uF072\uF0A8]/g
const BOX = new RegExp(BOXES.source)
export const UNCHECKED = '☐'
export const CHECKED = '☒'
// A coded item in a line; its blanks end where the next one starts
export const NEXT_CODE = /\[\d+[a-z]?\]/i

/** Guesses the input type from a Vietnamese tax-form label */
export const typeOf = (label: string): SchemaField['type'] =>
  // Names a business line, not an amount, though it mentions "doanh thu"
  /ngành nghề|mã số thuế/i.test(label)
    ? 'text'
    : /ngày/i.test(label)
      ? 'date'
      : /^(\[\w+\]\s*)?(năm|kỳ tính thuế)/i.test(label)
        ? 'year'
        : /số tiền|s[ốỗ] lỗ|doanh thu|thu nhập|chi phí|chênh lệch|số thuế|tiền thuế|thuế phải nộp|tổng cộng/i.test(
              label
            )
          ? 'money'
          : 'text'

const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase()
const isCaps = (s: string) => s === s.toUpperCase() && s !== s.toLowerCase()

/**
 * Finds the blanks of a form: `{{label}}` placeholders, coded items such as "[01] Kỳ tính thuế:....",
 * "Label: ......" lines, a "ngày ... tháng" signing date, and in a table with a header row the empty
 * input rows (one field per column and row), the coded total cells and the I/II section rows as groups.
 * Fields come out not required; the admin reviews them before adding.
 */
export function fieldsFromDocx(blocks: DocxBlock[]): FoundField[] {
  const out: FoundField[] = []
  const seen = new Set<string>()
  const add = (
    group: string,
    label: string,
    anchor: Anchor,
    type = typeOf(label)
  ) => {
    const key = label.toLowerCase()
    if (!label || seen.has(key)) return
    seen.add(key)
    out.push({ group, label, type, required: false, anchor })
  }
  const fromText = (group: string, text: string, at: Anchor) => {
    for (const [find, label] of text.matchAll(PLACEHOLDER))
      add(group, label, { ...at, find })
    for (const match of text.matchAll(CODE)) {
      const [item, code, label] = match
      const afterLabel = text.slice(match.index + item.length).split(NEXT_CODE, 1)[0]
      const contract = /^hợp đồng\b/i.test(label) && CONTRACT_BLANKS.test(afterLabel)
      // "[02] Lần đầu ☒" is a tick box, not a blank to type into
      add(
        group,
        `[${code}] ${label.replace(BOXES, '')}`.trim(),
        { ...at, find: `[${code}]` },
        contract ? 'text' : BOX.test(label) ? 'checkbox' : undefined
      )
      if (contract)
        add(group, `[${code}] Ngày hợp đồng`, { ...at, find: 'ngày' }, 'date')
    }
    for (const [, label] of text.replace(CODE, '').matchAll(LABEL_DOTS))
      add(group, label.trim(), { ...at, find: label.trim() })
    // No find: the value takes the first dot run, which is the place
    if (PLACE.test(text)) add(group, 'Địa danh', at)
    if (DATE_LINE.test(text)) add(group, 'Ngày ký', { ...at, find: 'ngày' })
    if (PERIOD.test(text)) {
      add(group, 'Từ ngày', { ...at, find: 'Từ' }, 'date')
      add(group, 'Đến ngày', { ...at, find: 'đến' }, 'date')
    }
    if (!NEXT_CODE.test(text) && CONTRACT_DATE.test(text) && !DATE_LINE.test(text)) {
      add(group, 'Ngày hợp đồng', { ...at, find: 'ngày' }, 'date')
    }
  }
  const base = 'Thông tin chung'

  blocks.forEach((block, b) => {
    if (typeof block === 'string') return fromText(base, block, { block: b })
    const rows = block.map((r) => r.map((c) => c.join(' ').trim()))
    const header = rows[0] ?? []
    // A data table: a full header row over three or more columns; anything else (a signing box) is read cell by cell
    if (header.length < 3 || header.some((c) => !c)) {
      block.forEach((row, ri) =>
        row.forEach((cell, ci) => {
          let group = base
          cell.forEach((p, pi) => {
            if (isCaps(p) && !DOTS.test(p)) group = sentence(p)
            else fromText(group, p, { block: b, cell: [ri, ci], p: pi })
          })
        })
      )
      return
    }
    let group = base
    let section = ''
    let n = 0
    // An indicator table ("Chỉ tiêu | Mã chỉ tiêu | Số tiền"): each coded row is one field named by its code and indicator.
    // Only "Mã chỉ tiêu": a "Mã số thuế" column holds input, not row codes (03-8/TNDN)
    const codeCol = header.findIndex((c) => /^mã chỉ tiêu/i.test(c))
    // Two header rows when the (1) (2)… numbering row comes third (03-8/TNDN). A merged-across top cell is one
    // cell in the row, so columns are named from the sub-header row: its text where it has some, else the next
    // top cell. shortcut: two merged top cells side by side would shift later names; read real spans if one appears
    const twoRows =
      rows.findIndex((r) => r.some((c) => NUMBERING.test(c))) === 2
    let h = 0
    const cols = twoRows
      ? rows[1].map((c, i) =>
          c ? (i && rows[1][i - 1] ? c : (h++, c)) : (header[h++] ?? '')
        )
      : header
    rows.forEach((r, ri) => {
      if (ri === 0 || (twoRows && ri === 1)) return
      const filled = r.filter(Boolean)
      if (r.some((c) => NUMBERING.test(c))) return
      if (codeCol > 0) {
        // "I1=E1+E5-G1-G2": the code is before the formula; rows without a code are notes ("Trong đó:")
        const code = (r[codeCol] ?? '').split('=')[0].trim().replace(/^\[\s*([a-z0-9]+)\s*\]$/i, '$1')
        if (!code) return
        const name = r[codeCol - 1]
        if (/^[A-Z]$/.test(code)) group = `${code}. ${name}`
        const ci = r.findIndex((c, i) => i > codeCol && (!c || DOTS.test(c)))
        if (ci < 0) return
        const label = `[${code}] ${name}`
        // Most indicator names carry no money word; the column header ("Số tiền") says what goes in
        const type =
          typeOf(label) === 'text' ? typeOf(header[ci]) : typeOf(label)
        add(group, label, { block: b, cell: [ri, ci] }, type)
        return
      }
      if (ROMAN.test(r[0]) && filled.length === 2) {
        section = r[0].replace('.', '')
        group = `${section}. ${r[1]}`
        n = 0
        return
      }
      if (r.length === cols.length && r.some((cell) => /^tổng cộng$/i.test(cell))) {
        r.forEach((cell, ci) => {
          const column = cols[ci] ?? ''
          const code = TOTAL_CODE.exec(cell)?.[1]
          if (code) {
            add(group, `${code} Tổng cộng`, { block: b, cell: [ri, ci], find: code }, 'money')
          } else if (additiveColumn(column) && (!cell || DOTS.test(cell))) {
            add(group, `Tổng cộng - ${column}`, { block: b, cell: [ri, ci] }, 'money')
          }
        })
        return
      }
      // A total row may carry several codes ("Tổng cộng | … | [06] | [07]")
      const codes = r.filter((c) => CELL_CODE.test(c))
      if (codes.length) {
        for (const code of codes) {
          const ci = r.indexOf(code)
          const name = filled.find((c) => !CELL_CODE.test(c)) ?? cols[ci]
          add(group, `${code} ${name}`, {
            block: b,
            cell: [ri, ci],
            find: code,
          })
        }
        return
      }
      // "…" alone marks that more rows may follow
      if (!filled.length || filled.every((c) => /^(…|\.{3,})$/.test(c))) return
      if (filled.length === r.length) return
      n++
      const kind = /^năm/i.test(filled[0]) ? 'năm' : 'dòng'
      const tag = [section, `${kind} ${n}`].filter(Boolean).join(', ')
      r.forEach((c, i) => {
        if (i === 0 && /^stt$/i.test(cols[0])) return
        if (!c || DOTS.test(c))
          add(group, `${cols[i]} (${tag})`, { block: b, cell: [ri, i] })
      })
    })
  })
  return out
}

/**
 * The form's own name and scope from the top of the file: its first all-caps title ("TỜ KHAI QUYẾT TOÁN…"),
 * past the national motto, and the bracketed line saying what it applies to or goes with
 * ("(Áp dụng đối với…)", "(Kèm theo tờ khai… số 03/TNDN)"). The issuing circular's line is not a scope.
 */
export function formIntro(blocks: DocxBlock[]) {
  const texts = blocks.filter((b): b is string => typeof b === 'string')
  const heading = texts.find(
    (t) => t.length > 5 && isCaps(t) && !/^cộng ho/i.test(t)
  )
  const scope = texts
    .find((t) => /^\((áp dụng|kèm theo tờ khai)/i.test(t))
    ?.replace(/^\(|\)$/g, '')
    .trim()
  return { heading: heading && sentence(heading.trim()), scope }
}

/**
 * Where a field sits in the file: the blank the admin chose (`null`: chose none), or while unchosen the blank
 * found under the same name. The anchor is the blank's own object, so a chosen place survives a rename.
 */
export const fieldAnchor = (
  blanks: FoundField[],
  label: string,
  chosen?: Anchor | null
) =>
  chosen === undefined
    ? blanks.find((b) => b.label.toLowerCase() === label.trim().toLowerCase())
        ?.anchor
    : (chosen ?? undefined)

const RUN = /[.…]{2,}|…/g

/**
 * Where a value goes in a text: the `{{…}}` placeholder itself, else the dot runs after `find`
 * (one per part, e.g. day, month, year), else the end of the text. Ranges are [start, end).
 */
export function fillRanges(
  text: string,
  find = '',
  parts = 1
): [number, number][] {
  const at = find ? text.toLowerCase().indexOf(find.toLowerCase()) : 0
  if (at < 0) return [[text.length, text.length]]
  if (find.startsWith('{{')) return [[at, at + find.length]]
  const from = at + find.length
  const to = segmentEnd(text, find, from)
  const runs = [...text.slice(from, to).matchAll(RUN)]
    .slice(0, parts)
    .map((m): [number, number] => [
      from + m.index,
      from + m.index + m[0].length,
    ])
  const end = from + text.slice(from, to).trimEnd().length
  return runs.length ? runs : [[end, end]]
}

// Where a coded item's own text ends: before the next coded item on the line ("[02] Lần đầu ☐   [03] Bổ sung
// lần thứ: ....."), so one item never takes the next one's dots; else the end of the text
function segmentEnd(text: string, find: string, from: number) {
  if (!NEXT_CODE.test(find)) return text.length
  const next = text.slice(from).search(NEXT_CODE)
  return next < 0
    ? text.length
    : from + text.slice(from, from + next).trimEnd().length
}

/** Where a tick box's state goes: its box after `find` (within the item), else the end of the item */
export function boxRange(text: string, find = ''): [number, number] {
  const at = find ? text.toLowerCase().indexOf(find.toLowerCase()) : 0
  if (at < 0) return [text.length, text.length]
  const from = at + find.length
  const to = segmentEnd(text, find, from)
  const box = text.slice(from, to).search(BOX)
  return box < 0 ? [to, to] : [from + box, from + box + 1]
}
