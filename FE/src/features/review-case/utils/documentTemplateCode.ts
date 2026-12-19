import type { DocxBlock } from '@/lib/docxBlocks'

const FORM_CODE = /(?:^|\n| {2,})[ \t(]*m[ẫa]u[ \t]+s[ốo][ \t]*:?[ \t\n]*([\p{L}\d]+(?:[ \t]*[-/][ \t]*[\p{L}\d]+)*)/iu

const normalizeCode = (code: string) =>
  code.normalize('NFKC').replace(/[‐‑–—]/g, '-').replace(/\s+/g, '').toUpperCase()

function headerLines(blocks: DocxBlock[]) {
  return blocks.slice(0, 24)
    .flatMap((block) => typeof block === 'string' ? [block] : block.flat(2))
    .flatMap((line) => line.split(/\n| {2,}/))
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 24)
}

const normalizeTitle = (title: string) =>
  title.normalize('NFD').toUpperCase().replace(/Đ/g, 'D').replace(/[^A-Z0-9]/g, '')

const GENERIC_HEADER = /^(CONGHOA|DOCLAP|MAUSO|BANHANH|BOTAICHINH|PHULUC(?:SO)?[0-9]*$|MACHITIEU$|NGUOINOPTHUE$)/

function documentTitle(blocks: DocxBlock[]) {
  return headerLines(blocks).find((line) => {
    const title = normalizeTitle(line)
    return title.length >= 8 &&
      line === line.toUpperCase() &&
      line !== line.toLowerCase() &&
      /^\p{L}/u.test(line) &&
      !GENERIC_HEADER.test(title)
  })
}

export function checkDocumentTemplateTitle(blocks: DocxBlock[], templateBlocks: DocxBlock[]) {
  const found = documentTitle(blocks)
  const expected = documentTitle(templateBlocks)
  if (!found || !expected) return { kind: 'unknown' } as const
  return { kind: normalizeTitle(found) === normalizeTitle(expected) ? 'matched' : 'mismatch', found, expected } as const
}

export function checkDocumentTemplate(blocks: DocxBlock[], selectedCode: string) {
  // Read the form's own header, without treating references to other forms as its code.
  const header = blocks.slice(0, 24)
    .flatMap((block) => typeof block === 'string' ? [block] : block.flat(2))
    .slice(0, 24)
    .join('\n')
    .normalize('NFKC')
    .replace(/[‐‑–—]/g, '-')
  const declaredCode = FORM_CODE.exec(header)?.[1]
  if (!declaredCode || !/\p{L}/u.test(declaredCode) || !/\d/.test(declaredCode))
    return { kind: 'unknown' } as const

  const code = normalizeCode(declaredCode)
  return { kind: code === normalizeCode(selectedCode) ? 'matched' : 'mismatch', code } as const
}
