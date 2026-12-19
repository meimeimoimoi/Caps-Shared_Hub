import { docxBlocks, renderDocx, type DocxBlock } from '../../../lib/docxBlocks.ts'
import type { SchemaField } from '@/features/drafting/types'
import { isTaxAllocation } from './taxAllocationTable.ts'
import {
  BOXES,
  CHECKED,
  CODE,
  DOTS,
  NEXT_CODE,
} from '../../knowledgeAdmin-templates/utils/docxFields.ts'

const MAX_DRAFT_JSON_CHARS = 55_000
const PLACEHOLDER_ONLY = /^[.…\s_-]+$/
const HEADER_SKIP = /^(cộng hòa xã hội|độc lập\s*-\s*tự do)/i
const NOISE_KEY = /^(stt|mã\s*chỉ\s*tiêu|chỉ\s*tiêu|số\s*tiền|localhost|https?|\(\d+\))$/i
const PRINT_FOOTER = /^(https?:\/\/|localhost[:/]|about:blank|\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}\s*(AM|PM)?)/i
const LABEL_VALUE_LINE = /(?:^|;\s*)([^:;[\]…]{2,60}?)\s*:\s*([^;]+)$/
const NUMBERING = /^\(\d+\)$/
const CODED_LABEL_ROW = /^\[\d+[a-z]?\]\s*[^:[\]]+[:：]/i

// Keys hidden by ExpertLiveCase (HIDDEN_FIELDS) must not be emitted as draft fields
const RESERVED_KEYS = new Set(['title', 'sections'])

function isBlankValue(text: string): boolean {
  const trimmed = text.trim()
  return !trimmed || PLACEHOLDER_ONLY.test(trimmed)
}

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g

function makeAdder(target: Record<string, unknown>) {
  const used = new Map<string, number>()
  return (rawLabel: string, rawValue: string) => {
    const label = rawLabel
      .replace(CONTROL_CHARS, '')
      .replace(/[:：\s]+$/, '')
      .trim()
    const value = rawValue.replace(CONTROL_CHARS, '').trim()
    if (!label || isBlankValue(value)) return
    if (RESERVED_KEYS.has(label.toLowerCase())) return
    if (NOISE_KEY.test(label) || PRINT_FOOTER.test(label) || PRINT_FOOTER.test(value)) return

    const count = (used.get(label) ?? 0) + 1
    used.set(label, count)
    const key = count === 1 ? label : `${label} (${count})`
    target[key] = value
  }
}

function extractFromLine(
  line: string,
  add: (label: string, value: string) => void
): boolean {
  const trimmed = line.trim()
  if (!trimmed || isBlankValue(trimmed) || HEADER_SKIP.test(trimmed)) {
    return false
  }

  let matched = false
  // Reset stateful global regex before matchAll
  const codeMatches = [...trimmed.matchAll(new RegExp(CODE.source, 'gi'))]
  if (codeMatches.length > 0) {
    for (let i = 0; i < codeMatches.length; i++) {
      const m = codeMatches[i]
      const start = (m.index ?? 0) + m[0].length
      const nextStart = codeMatches[i + 1]?.index ?? trimmed.length
      const segment = trimmed.slice(start, nextStart).trim()
      const code = m[1]
      const rawName = m[2].replace(BOXES, '').trim()
      const label = `[${code}] ${rawName}`.trim()

      if (m[0].includes(CHECKED) || segment.includes(CHECKED)) {
        add(label, 'Có')
        matched = true
        continue
      }
      const cleaned = segment.replace(/^[:：\s]+/, '').trim()
      if (/^kỳ tính thuế(?:\s|$)/i.test(rawName)) {
        const [year, period] = cleaned.split(/\btừ\s+/i, 2)
        add(label, year.replace(/^năm(?:\s+|$)/i, '').trim())
        if (period) {
          const [from, to] = period.split(/\s+đến\s+/i, 2)
          if (from && SHORT_DATE.test(from.trim())) add('Từ ngày', from.trim())
          if (to && SHORT_DATE.test(to.trim())) add('Đến ngày', to.trim())
        }
        matched = true
      } else if (/^hợp đồng\b/i.test(rawName) && /^số\s+/i.test(cleaned)) {
        const contract = cleaned.replace(/^số\s+/i, '')
        const date = CONTRACT_DATE.exec(contract)
        add(label, date ? contract.slice(0, date.index).trim() : contract)
        if (date?.[1]) add(`[${code}] Ngày hợp đồng`, date[1])
        matched = true
      } else if (!isBlankValue(cleaned) && !new RegExp(BOXES.source).test(cleaned)) {
        add(label, cleaned)
        matched = true
      }
    }
    return matched
  }

  // Signing location/date line, e.g. "Hồ Chí Minh, ngày 01 tháng 02 năm 2026"
  const signingPlace = /^([^,.…\d]{2,40}),\s*ngày\b/i.exec(trimmed)
  if (signingPlace) {
    add('Địa danh', signingPlace[1].trim())
    const signingDate =
      /ngày\s*(\d{1,2})\s*tháng\s*(\d{1,2})\s*năm\s*(\d{4})/i.exec(trimmed)
    if (signingDate) {
      add(
        'Ngày ký',
        `${signingDate[3]}-${signingDate[2].padStart(2, '0')}-${signingDate[1].padStart(2, '0')}`
      )
    }
    return true
  }

  // Handle simple "Label: Value" lines while avoiding URLs, print timestamps, or header fragments
  if (PRINT_FOOTER.test(trimmed)) return false
  const colonAt = trimmed.indexOf(':')
  if (colonAt > 1 && colonAt < 80) {
    const before = trimmed.slice(0, colonAt).trim()
    const after = trimmed.slice(colonAt + 1).trim()
    if (
      before &&
      !before.includes('http') &&
      !/^\d+$/.test(before) &&
      !/^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(before) &&
      !isBlankValue(after) &&
      !DOTS.test(after)
    ) {
      const kv = trimmed.match(LABEL_VALUE_LINE)
      add(kv?.[1] ?? before, kv?.[2] ?? after)
      return true
    }
  }

  return false
}

const ROMAN_SECTION = /^([IVX]+)\.?$/
const YEAR_ROW = /^năm\s+(\d{4})\b/i
const YEAR_PLACEHOLDER = /^năm\s*[.…]*$/i
const LOSS_TABLE_COLS = [
  'Số lỗ phát sinh',
  'Số lỗ đã chuyển trong các kỳ tính thuế trước',
  'Số lỗ được chuyển trong kỳ tính thuế này',
  'Số lỗ còn được chuyển sang các kỳ tính thuế sau',
]

interface TableState {
  section: string
  yearIndex: number
  indicatorTable: boolean
}

const INDICATOR_CODE = /^(?:\[([a-z\d]+)\]|([a-z]+\d*|\d+))$/i
const INDICATOR_AMOUNT = /^-?\d+(?:[.,\s]\d+)*$/

function extractIndicatorAmount(
  row: string[],
  add: (label: string, value: string) => void,
  codeColumn?: number
): boolean {
  const index = codeColumn ?? row.length - 2
  const rawCode = (row[index] ?? '').split('=')[0].trim()
  const code = INDICATOR_CODE.exec(rawCode)
  const amount = row.slice(index + 1).find((cell) => INDICATOR_AMOUNT.test(cell))
  if (!code || !amount || (codeColumn === undefined && !code[1] && (index < 1 || /^\d+$/.test(rawCode)))) return false
  add(`[${code[1] ?? code[2]}] ${row[index - 1] ?? ''}`.trim(), amount)
  return true
}

function extractFromTable(
  table: string[][][],
  add: (label: string, value: string) => void,
  fallbackParagraphs: string[],
  state: TableState
) {
  const remaining = table.filter((row) => {
    const line = row.map((cell) => cell.join(' ').trim()).join('  ').trim()
    if (!CODED_LABEL_ROW.test(line)) return true
    // A PDF can split a label and its value into two columns above the main table.
    extractFromLine(line, add)
    return false
  })
  if (remaining.length === 0) return
  const rows = remaining.map((r) => r.map((c) => c.join(' ').trim()))
  const header = rows[0] ?? []
  const codeCol = header.findIndex((c) => /^mã chỉ tiêu/i.test(c))
  if (codeCol > 0) {
    state.indicatorTable = true
    for (const row of rows.slice(1)) {
      if (!extractIndicatorAmount(row, add, codeCol))
        extractIndicatorAmount(row, add)
    }
    return
  }
  // PDF rows can arrive in a new block after a full-width section or a wrapped label.
  if (state.indicatorTable) {
    let extracted = false
    for (const row of rows) {
      if (extractIndicatorAmount(row, add)) extracted = true
    }
    if (extracted) return
  }

  if (header.length < 2) {
    for (const row of remaining) {
      for (const cell of row) {
        for (const p of cell) {
          if (!extractFromLine(p, add) && !isBlankValue(p)) {
            fallbackParagraphs.push(p.trim())
          }
        }
      }
    }
    return
  }

  // Handle sectioned tables (e.g. 03-2/TNDN loss carryforward: I / II sections with "Năm YYYY" rows)
  let handledSectionedRows = false
  for (const r of rows) {
    const first = r[0] ?? ''
    const secMatch = ROMAN_SECTION.exec(first)
    if (secMatch && r.length >= 2 && /lỗ|hoạt động|mục/i.test(r[1] ?? '')) {
      state.section = secMatch[1]
      state.yearIndex = 0
      continue
    }
    if (state.section) {
      if (YEAR_PLACEHOLDER.test(first)) continue
      const yearMatch = YEAR_ROW.exec(first)
      if (yearMatch) {
        handledSectionedRows = true
        state.yearIndex++
        const tag = `${state.section}, năm ${state.yearIndex}`
        add(`Năm phát sinh lỗ (${tag})`, yearMatch[1])
        for (let ci = 1; ci < r.length && ci <= LOSS_TABLE_COLS.length; ci++) {
          const val = r[ci] ?? ''
          if (!isBlankValue(val)) {
            add(`${LOSS_TABLE_COLS[ci - 1]} (${tag})`, val)
          }
        }
        continue
      }
    }
  }
  if (handledSectionedRows) return

  // Two-column key/value table
  if (header.length === 2) {
    for (const r of rows) {
      const k = r[0] ?? ''
      const v = r[1] ?? ''
      if (k && !isBlankValue(v) && !NEXT_CODE.test(v)) {
        add(k, v)
      }
    }
    return
  }

  // Multi-column table with header row
  for (let ri = 1; ri < rows.length; ri++) {
    const r = rows[ri]
    if (r.some((c) => NUMBERING.test(c))) continue
    const rowTag = r[0] && !/^\d+$/.test(r[0]) ? r[0] : `dòng ${ri}`
    for (let ci = 0; ci < r.length; ci++) {
      if (ci === 0 && /^stt$/i.test(header[0] ?? '')) continue
      const val = r[ci] ?? ''
      const colName = header[ci] ?? `Cột ${ci + 1}`
      if (!isBlankValue(val) && val !== rowTag) {
        add(`${colName} (${rowTag})`, val)
      }
    }
  }
}

/**
 * Extracts filled field values from document blocks into a flat Vietnamese-labeled dictionary
 * suitable for ExpertLiveCase. Returns null when no meaningful content is found.
 */
export function extractDraftFromBlocks(
  blocks: DocxBlock[]
): Record<string, unknown> | null {
  const structured: Record<string, unknown> = {}
  const add = makeAdder(structured)
  const fallbackParagraphs: string[] = []
  const tableState: TableState = { section: '', yearIndex: 0, indicatorTable: false }

  for (const block of blocks) {
    if (typeof block === 'string') {
      const trimmed = block.trim()
      if (/^(tôi cam đoan|ghi chú:|cộng h[òo]a xã hội)/i.test(trimmed))
        tableState.indicatorTable = false
      if (tableState.indicatorTable && extractIndicatorAmount(trimmed.split(/\s{2,}/), add))
        continue
      const secMatch = /^([IVX]+)\s+(.*(?:lỗ|hoạt động|mục).*)$/i.exec(trimmed)
      if (secMatch) {
        tableState.section = secMatch[1]
        tableState.yearIndex = 0
        continue
      }
      if (tableState.section && YEAR_PLACEHOLDER.test(trimmed)) continue
      if (tableState.section && YEAR_ROW.test(trimmed)) {
        const cols = trimmed.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean)
        const yearMatch = YEAR_ROW.exec(cols[0] ?? '')
        if (yearMatch && cols.length >= 2) {
          tableState.yearIndex++
          const tag = `${tableState.section}, năm ${tableState.yearIndex}`
          add(`Năm phát sinh lỗ (${tag})`, yearMatch[1])
          for (let ci = 1; ci < cols.length && ci <= LOSS_TABLE_COLS.length; ci++) {
            if (!isBlankValue(cols[ci])) {
              add(`${LOSS_TABLE_COLS[ci - 1]} (${tag})`, cols[ci])
            }
          }
          continue
        }
      }
      if (!extractFromLine(block, add) && !isBlankValue(block) && !HEADER_SKIP.test(block)) {
        fallbackParagraphs.push(trimmed)
      }
    } else {
      extractFromTable(block, add, fallbackParagraphs, tableState)
    }
  }

  const result: Record<string, unknown> =
    Object.keys(structured).length > 0 ? structured : {}

  if (Object.keys(result).length === 0) {
    if (fallbackParagraphs.length === 0) return null
    fallbackParagraphs.forEach((p, idx) => {
      result[`Đoạn ${idx + 1}`] = p
    })
  }

  return trimToLimit(result)
}

function trimToLimit(
  draft: Record<string, unknown>
): Record<string, unknown> | null {
  if (JSON.stringify(draft).length <= MAX_DRAFT_JSON_CHARS) return draft
  const trimmed: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(draft)) {
    const candidate = { ...trimmed, [k]: v }
    if (JSON.stringify(candidate).length > MAX_DRAFT_JSON_CHARS) break
    trimmed[k] = v
  }
  return Object.keys(trimmed).length > 0 ? trimmed : null
}

export async function readDocxDraftBlocks(file: File): Promise<DocxBlock[]> {
  return docxBlocks(await renderDocx(file))
}

const ITEM_CODE_RE = /\[([A-Za-z0-9]+)\]/
const SHORT_DATE = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/
const CONTRACT_DATE = /ngày\s*(?:(\d{1,2}[/-]\d{1,2}[/-]\d{4})|[.…/\s]*)$/i

function normalizeLabel(text: string): string {
  return text
    .replace(ITEM_CODE_RE, ' ')
    .replace(/sỗ/gi, 'số')
    .replace(/[:：()[\].,;–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function formatForField(field: SchemaField, raw: unknown): string {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  if (field.type === 'checkbox') {
    return /^(có|true|1|x|☒)$/i.test(text) ? 'true' : 'false'
  }
  if (field.type === 'money' || /tổng (?:số thuế|chi phí)/i.test(field.label)) {
    if (/^\[[a-z\d]+\]$/i.test(text)) return ''
    const amount = text.replace(/(?:\s*(?:đồng|₫))+\s*$/i, '')
    const digits = amount.replace(/[.,\s]/g, '')
    return /^\d+$/.test(digits) ? digits : amount
  }
  if (/^mã (?:số thuế|địa điểm kinh doanh)/i.test(normalizeLabel(field.label)) &&
      !/^\d+(?:\s*-\s*\d+)?$/.test(text)) return ''
  if (field.type === 'date') {
    const dmy = SHORT_DATE.exec(text)
    if (dmy) {
      return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
    }
    const vnDate = /ngày\s*(\d{1,2})\s*tháng\s*(\d{1,2})\s*năm\s*(\d{4})/i.exec(text)
    if (vnDate) {
      return `${vnDate[3]}-${vnDate[2].padStart(2, '0')}-${vnDate[1].padStart(2, '0')}`
    }
  }
  return field.label.includes('%') ? text.replace(/\s*%\s*$/, '') : text
}

/**
 * Maps client-extracted key/value pairs to a published template's field IDs
 * so ExpertLiveCase can open the document directly in TemplateLayout.
 */
export function mapDraftToTemplateFields(
  extracted: Record<string, unknown> | null,
  fields: SchemaField[],
  allocationCells?: ReadonlyMap<string, string>
): Record<string, string> {
  const entries = Object.entries(extracted ?? {}).map(([k, v]) => ({
    code: ITEM_CODE_RE.exec(k)?.[1]?.toLowerCase() ?? null,
    norm: normalizeLabel(k),
    value: v,
  }))
  const taxAllocation = isTaxAllocation(fields)

  const mapped: Record<string, string> = {}
  for (const field of fields) {
    const fieldCode = ITEM_CODE_RE.exec(field.label)?.[1]?.toLowerCase() ?? null
    const fieldNorm = normalizeLabel(field.label)
    const contractField = /hợp đồng/i.test(fieldNorm)
    const matchesCode = (entry: typeof entries[number]) =>
      entry.code === fieldCode &&
      (!contractField || entry.norm.startsWith('ngày hợp đồng') === (field.type === 'date'))
    const exact = entries.find((entry) => matchesCode(entry) && entry.norm && entry.norm === fieldNorm)
    const allocationRow = taxAllocation && (field.anchor?.cell || /\(dòng\s*\d+\)$/i.test(field.label))
    const cell = taxAllocation && field.anchor?.cell
    if (cell && allocationCells?.size) {
      const value = formatForField(field, allocationCells.get(cell.join(':')))
      if (value) mapped[field.id] = value
      continue
    }

    // Coded fields (e.g. "[01] Kỳ tính thuế") must only match the exact same code to prevent
    // bleeding into uncoded table columns that mention similar phrases.
    const match = exact ?? (fieldCode
      ? entries.find(matchesCode)
      : allocationRow || /\([ivx]+,\s*năm\s*\d+\)/i.test(field.label)
        ? undefined
        : entries.find(
          (e) =>
            !e.code &&
            e.norm.length >= 6 &&
            fieldNorm.length >= 6 &&
            (e.norm.includes(fieldNorm) || fieldNorm.includes(e.norm))
        ))

    if (match) {
      const formatted = formatForField(field, match.value)
      if (formatted) mapped[field.id] = formatted
    }
  }
  return mapped
}
