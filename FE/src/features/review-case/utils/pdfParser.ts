import type { DocxBlock } from '@/lib/docxBlocks'
import { extractDraftFromBlocks } from './extractDraft'

interface PositionedText {
  x: number
  y: number
  width: number
  str: string
}

const LINE_Y_TOLERANCE = 3
const WORD_GAP_THRESHOLD = 1.5
const COLUMN_GAP_THRESHOLD = 18

/**
 * Extracts text blocks and simple tables from a digital PDF in the browser.
 * Scanned PDFs (no text layer) return an empty array.
 */
export async function parsePdfToDocxBlocks(file: File): Promise<DocxBlock[]> {
  const [pdfjs, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default

  const data = new Uint8Array(await file.arrayBuffer())
  const doc = await pdfjs.getDocument({ data }).promise
  const blocks: DocxBlock[] = []

  try {
    for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
      const page = await doc.getPage(pageNo)
      const content = await page.getTextContent()
      const items: PositionedText[] = []

      for (const raw of content.items) {
        if (!('str' in raw)) continue
        const cleanStr = raw.str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g, '')
        if (!cleanStr.trim()) continue
        const transform = raw.transform as number[]
        items.push({
          x: transform[4] ?? 0,
          y: transform[5] ?? 0,
          width: typeof raw.width === 'number' ? raw.width : 0,
          str: cleanStr.trim(),
        })
      }

      if (items.length === 0) continue

      // Group items into visual lines (PDF y-axis grows upward, so sort descending)
      items.sort((a, b) => b.y - a.y || a.x - b.x)
      const lines: PositionedText[][] = []
      for (const item of items) {
        const lastLine = lines[lines.length - 1]
        if (lastLine && Math.abs(lastLine[0].y - item.y) <= LINE_Y_TOLERANCE) {
          lastLine.push(item)
        } else {
          lines.push([item])
        }
      }

      // Split each line into columns using actual horizontal gap (subtracting previous item's width)
      const rowCells: string[][] = lines.map((line) => {
        line.sort((a, b) => a.x - b.x)
        const cells: string[] = []
        let current = line[0].str
        for (let i = 1; i < line.length; i++) {
          const prev = line[i - 1]
          const gap = line[i].x - (prev.x + prev.width)
          if (gap > COLUMN_GAP_THRESHOLD && prev.str.length > 0) {
            cells.push(current.trim())
            current = line[i].str
          } else if (gap > WORD_GAP_THRESHOLD) {
            current += ` ${line[i].str}`
          } else {
            // Adjacent fragments (e.g. Vietnamese diacritics split by PDF fonts) belong to the same word
            current += line[i].str
          }
        }
        cells.push(current.trim())
        return cells.filter(Boolean)
      })

      let tableRows: string[][][] = []
      const flushTable = () => {
        if (tableRows.length >= 2) {
          blocks.push(tableRows)
        } else {
          for (const r of tableRows) {
            blocks.push(r.map((c) => c.join(' ')).join('  '))
          }
        }
        tableRows = []
      }

      for (const cells of rowCells) {
        if (cells.length >= 2) {
          tableRows.push(cells.map((c) => [c]))
        } else {
          if (tableRows.length > 0) flushTable()
          if (cells[0]) blocks.push(cells[0])
        }
      }
      if (tableRows.length > 0) flushTable()
    }
  } finally {
    await doc.cleanup()
  }

  return blocks
}

/**
 * Reads a PDF file, detects scanned PDFs, and extracts structured draft fields when possible.
 */
export async function extractPdfDraft(file: File): Promise<{
  draftContent: Record<string, unknown> | null
  isScanned: boolean
  extractedText: string
}> {
  const blocks = await parsePdfToDocxBlocks(file)
  if (blocks.length === 0) {
    return { draftContent: null, isScanned: true, extractedText: '' }
  }
  const text = blocks
    .map((b) => (typeof b === 'string' ? b : (b as string[][][]).flat(3).join(' ')))
    .join('\n')
  return {
    draftContent: extractDraftFromBlocks(blocks),
    isScanned: false,
    extractedText: text,
  }
}
